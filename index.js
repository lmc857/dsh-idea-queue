/**
 * Idea queue — Host half.
 *
 * Owns one durable queue of ideas (next-step tasks, half-formed thoughts) per
 * Session, the per-Session auto-continue switch, and the continuation driver
 * that hands the next idea to an idle Agent.
 *
 * Three entry points share one operation set:
 *   - the `POST /idea-queue/api/<method>` route the Client half calls,
 *   - the `ideas` Agent tool,
 *   - the automatic driver wired to `agent/status` and `session/event`.
 *
 * State lives in `$DSH_HOME/idea-queue/state.json`; the Session log stays the
 * only source of truth for the conversation itself.
 */

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** Loader row name. */
export const name = 'dsh-idea-queue'

/** Hard dependency: the driver needs the live Agent registry. */
export const inject = ['agents']

/** Wire path of the Client-callable API. */
const API_PATH = '/idea-queue/api'

/**
 * Owner gate for this panel API.
 *
 * dsh 0.2.3-alpha resolves a request Peer (`principal.kind`) and enforces
 * `auth: 'required'`; dsh 0.2.2 dispatches `handler(request, response)` only,
 * so `peer` is undefined there. On that runtime accept a request that comes
 * from this machine's loopback interface and was not forwarded by a proxy.
 */
function isOwnerRequest(peer, request) {
  if (peer !== undefined) return peer?.principal?.kind === 'owner'
  const address = request?.socket?.remoteAddress
  if (address !== '127.0.0.1' && address !== '::1' && address !== '::ffff:127.0.0.1') return false
  const headers = request?.headers ?? {}
  return headers['x-forwarded-for'] === undefined && headers['forwarded'] === undefined
}

/** State document version. */
const STATE_VERSION = 1

/** Consecutive automatic continuations allowed before the chain stops. */
const DEFAULT_MAX_CHAIN = 5

/** One idea's display text is bounded so a pasted wall of text cannot wedge the panel. */
const MAX_IDEA_CHARS = 2000

/** One Session keeps a bounded number of ideas; the oldest done entries are pruned first. */
const MAX_IDEAS_PER_SESSION = 200

/** Largest accepted API body. */
const MAX_BODY_BYTES = 64 * 1024

/** Groups and ideas one project projection may carry. */
const PROJECT_MAX_GROUPS = 20
const PROJECT_MAX_IDEAS = 60

/** Chain stop reasons surfaced to the panel. */
const BLOCKED = {
  error: 'error',
  'chain-limit': 'chain-limit',
  stopped: 'stopped',
}

// ---------------------------------------------------------------------------
// Message construction
// ---------------------------------------------------------------------------

/** Freeze a JSON value in place. */
function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value
  for (const key of Object.keys(value)) deepFreeze(value[key])
  return Object.freeze(value)
}

/**
 * Build one user-role message exactly as `createUserMessage` does.
 * Kept inline so this bundle carries no runtime imports of DSH packages.
 * @param text - model-facing prompt text.
 * @param source - producer identity carried by the durable log.
 * @returns a frozen message with a fresh identity.
 */
function createUserMessage(text, source) {
  return deepFreeze(structuredClone({
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source,
  }))
}

/**
 * Render the model-facing prompt of one automatic continuation.
 * @param idea - the idea being started.
 * @param round - 1-based position in the current chain.
 * @param max - the chain budget.
 * @returns the prompt text.
 */
function continuationText(idea, round, max) {
  return [
    `[ideas 队列 · 自动接续 第 ${round}/${max} 条]`,
    '',
    idea.text,
    '',
    '说明：这条任务来自用户预先记录的 ideas 队列，当前任务已结束，因此自动开始。直接执行即可；'
      + '完成后简要汇报，并用 ideas 工具把新出现的后续想法记回队列。',
  ].join('\n')
}

// ---------------------------------------------------------------------------
// Durable state
// ---------------------------------------------------------------------------

/** Resolve the Harness home directory. */
function dshHome() {
  const configured = process.env.DSH_HOME?.trim()
  return configured !== undefined && configured !== '' ? configured : join(homedir(), '.dsh')
}

/** Absolute path of this plugin's state document. */
function statePath() {
  return join(dshHome(), 'idea-queue', 'state.json')
}

/** A fresh per-Session record. */
function blankRecord() {
  return {
    ideas: [],
    settings: { autoRun: false, maxChain: DEFAULT_MAX_CHAIN },
    chain: { count: 0, lastIdeaId: null, blocked: null },
    updatedAt: Date.now(),
  }
}

/** Clamp a positive integer setting. */
function clampInt(value, min, max, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(value)))
}

/** Normalize one stored idea, dropping records that cannot render. */
function normalizeIdea(raw) {
  if (raw === null || typeof raw !== 'object') return undefined
  const text = typeof raw.text === 'string' ? raw.text.trim() : ''
  if (text === '') return undefined
  const status = raw.status === 'active' || raw.status === 'done' ? raw.status : 'queued'
  return {
    id: typeof raw.id === 'string' && raw.id !== '' ? raw.id : randomUUID(),
    text: text.slice(0, MAX_IDEA_CHARS),
    status,
    pinned: raw.pinned === true,
    // Deferral gates: the idea stays visible but is skipped by the queue until
    // every gate that is set has been lifted.
    paused: raw.paused === true,
    notBefore: typeof raw.notBefore === 'number' && Number.isFinite(raw.notBefore) ? raw.notBefore : null,
    waitForGoal: raw.waitForGoal === true,
    source: raw.source === 'agent' ? 'agent' : 'user',
    // Provenance of a project claim: the Session the idea was moved from.
    claimedFrom: typeof raw.claimedFrom === 'string' && raw.claimedFrom !== '' ? raw.claimedFrom : null,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    startedAt: typeof raw.startedAt === 'number' ? raw.startedAt : null,
    doneAt: typeof raw.doneAt === 'number' ? raw.doneAt : null,
  }
}

/** Normalize one stored Session record. */
function normalizeRecord(raw) {
  const record = blankRecord()
  if (raw === null || typeof raw !== 'object') return record
  if (Array.isArray(raw.ideas)) {
    for (const candidate of raw.ideas) {
      const idea = normalizeIdea(candidate)
      if (idea !== undefined) record.ideas.push(idea)
    }
  }
  const settings = raw.settings !== null && typeof raw.settings === 'object' ? raw.settings : {}
  record.settings.autoRun = settings.autoRun === true
  record.settings.maxChain = clampInt(settings.maxChain, 1, 20, DEFAULT_MAX_CHAIN)
  const chain = raw.chain !== null && typeof raw.chain === 'object' ? raw.chain : {}
  record.chain.count = clampInt(chain.count, 0, 1000, 0)
  record.chain.lastIdeaId = typeof chain.lastIdeaId === 'string' ? chain.lastIdeaId : null
  record.chain.blocked = typeof chain.blocked === 'string' && chain.blocked in BLOCKED ? chain.blocked : null
  if (typeof raw.updatedAt === 'number') record.updatedAt = raw.updatedAt
  return record
}

/**
 * Create the state holder: lazy load, in-memory cache, serialized atomic writes.
 * @param warn - logger used for recoverable failures.
 * @returns the store face.
 */
function createStore(warn) {
  let data = null
  let loading = null
  let writes = Promise.resolve()

  /** Read and normalize the document; a missing or broken file starts empty. */
  async function read() {
    const file = statePath()
    let text
    try {
      text = await readFile(file, 'utf8')
    } catch (error) {
      if (error?.code !== 'ENOENT') warn(`could not read ${file}; starting with an empty queue`, error)
      return { version: STATE_VERSION, sessions: {} }
    }
    try {
      const parsed = JSON.parse(text)
      const sessions = {}
      const stored = parsed?.sessions
      if (stored !== null && typeof stored === 'object') {
        for (const [sessionId, record] of Object.entries(stored)) sessions[sessionId] = normalizeRecord(record)
      }
      return { version: STATE_VERSION, sessions }
    } catch (error) {
      warn(`could not parse ${file}; starting with an empty queue`, error)
      return { version: STATE_VERSION, sessions: {} }
    }
  }

  /** Write the document atomically. */
  async function flush() {
    const file = statePath()
    const body = `${JSON.stringify({ version: STATE_VERSION, sessions: data.sessions }, null, 2)}\n`
    try {
      await mkdir(dirname(file), { recursive: true })
      const temporary = `${file}.${process.pid}.${Date.now()}.tmp`
      await writeFile(temporary, body, 'utf8')
      await rename(temporary, file)
    } catch (error) {
      warn(`could not persist ${file}`, error)
    }
  }

  return {
    /** Load once, then serve the cache. */
    async open() {
      if (data !== null) return data
      if (loading === null) loading = read().then((loaded) => { data = loaded; return loaded })
      return loading
    },
    /** Read-only lookup. */
    peek(sessionId) {
      if (data === null) return undefined
      const record = data.sessions[sessionId]
      return record === undefined ? undefined : normalizeRecord(record)
    },
    /**
     * Run one mutation over the whole document, then persist once.
     * @param mutate - receives `{ sessions }` to edit in place; its return value is forwarded.
     * @returns the mutation's value.
     */
    async transact(mutate) {
      const loaded = await this.open()
      const draft = { sessions: structuredClone(loaded.sessions) }
      const value = mutate(draft)
      loaded.sessions = draft.sessions
      writes = writes.then(() => flush()).catch(() => {})
      await writes
      return value
    },
    /**
     * Run one mutation against a Session record, then persist.
     * Operations are applied to a defensive copy so a throwing mutation cannot
     * leave a half-written record in memory.
     * @param sessionId - owning Session.
     * @param mutate - receives a writable copy, returns the caller's value.
     * @returns the mutation's value.
     */
    async update(sessionId, mutate) {
      const loaded = await this.open()
      const current = loaded.sessions[sessionId] ?? blankRecord()
      const draft = structuredClone(current)
      const value = mutate(draft)
      draft.updatedAt = Date.now()
      if (draft.ideas.length === 0 && draft.settings.autoRun === false && draft.chain.count === 0) {
        delete loaded.sessions[sessionId]
      } else {
        loaded.sessions[sessionId] = draft
      }
      writes = writes.then(() => flush()).catch(() => {})
      await writes
      return value
    },
  }
}

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

/**
 * Resolve one optional service without throwing when the Context is torn down.
 * @param context - plugin context.
 * @param name - service name.
 * @returns the service, or undefined.
 */
function serviceOf(context, name) {
  try {
    return context.get?.(name)
  } catch {
    return undefined
  }
}

/** Last path segment of a directory, for a fallback project title. */
function baseName(path) {
  const segments = String(path).split(/[\\/]+/).filter((segment) => segment !== '')
  return segments.length === 0 ? String(path) : segments[segments.length - 1]
}

/** Join the text blocks of one message body, ignoring every other block kind. */
function textOfContent(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text)
    }
  }
  return parts.join('\n').trim()
}

/** Effective directory of one live Agent, when the service exposes it. */
function cwdOf(context, agent) {
  const workingDirectory = serviceOf(context, 'workingDirectory')
  if (workingDirectory === undefined || typeof workingDirectory.get !== 'function') return undefined
  try {
    return workingDirectory.get(agent.session)
  } catch {
    return undefined
  }
}

/**
 * The Sessions that share one Session's project: its Workspace when the
 * registry owns it, otherwise the live Sessions in the same directory.
 * @param context - plugin context.
 * @param sessionId - the Session whose project is asked for.
 * @param agent - that Session's live Agent, when there is one.
 * @returns the scope, or undefined when the Session has no directory at all.
 */
function projectScopeOf(context, sessionId, agent) {
  const registry = serviceOf(context, 'workspaceRegistry')
  if (registry !== undefined && typeof registry.list === 'function') {
    try {
      const owner = registry.list().find((workspace) => Array.isArray(workspace.sessionIds)
        && workspace.sessionIds.some((id) => String(id) === sessionId))
      if (owner !== undefined) {
        return {
          kind: 'workspace',
          id: String(owner.id),
          title: owner.title,
          path: owner.path,
          sessions: [...owner.sessionIds].map(String),
        }
      }
    } catch {
      // A registry read failure falls through to the directory scope.
    }
  }
  const cwd = agent === undefined ? undefined : cwdOf(context, agent)
  if (cwd === undefined) return undefined
  const sessions = []
  const live = typeof context.agents?.list === 'function' ? context.agents.list() : []
  for (const other of live) {
    const id = String(other.session.id)
    if (id === sessionId || sessions.includes(id)) continue
    if (cwdOf(context, other) === cwd) sessions.push(id)
  }
  return { kind: 'cwd', title: baseName(cwd), path: cwd, sessions }
}

/**
 * Why one idea may not start yet, or null when it is free to run.
 * @param idea - the candidate.
 * @param now - current epoch milliseconds.
 * @param goalReady - whether the Session has no unfinished goal.
 * @returns the first gate that still holds.
 */
function holdReason(idea, now, goalReady) {
  if (idea.paused === true) return 'paused'
  if (idea.notBefore !== null && now < idea.notBefore) return 'notBefore'
  if (idea.waitForGoal === true && goalReady !== true) return 'goal'
  return null
}

/**
 * The next idea the queue may start: earliest queued idea whose gates are clear,
 * with a pinned idea jumping ahead of the rest.
 * @param record - Session record.
 * @param now - current epoch milliseconds.
 * @param goalReady - whether the Session has no unfinished goal.
 * @returns the idea, or undefined when every queued idea is held.
 */
function nextEligible(record, now, goalReady) {
  const free = record.ideas.filter((idea) => idea.status === 'queued' && holdReason(idea, now, goalReady) === null)
  return free.find((idea) => idea.pinned) ?? free[0]
}

/** Trim the list to its cap, dropping the oldest finished entries first. */
function pruneIdeas(record) {
  if (record.ideas.length <= MAX_IDEAS_PER_SESSION) return
  const excess = record.ideas.length - MAX_IDEAS_PER_SESSION
  const finished = record.ideas
    .map((idea, index) => ({ idea, index }))
    .filter((entry) => entry.idea.status === 'done')
    .sort((left, right) => (left.idea.doneAt ?? left.idea.updatedAt) - (right.idea.doneAt ?? right.idea.updatedAt))
    .slice(0, excess)
    .map((entry) => entry.index)
  const dropped = new Set(finished)
  record.ideas = record.ideas.filter((_, index) => !dropped.has(index))
}

/** Public projection handed to the Client and the tool. */
function viewOf(sessionId, record) {
  return {
    sessionId,
    ideas: record.ideas,
    settings: record.settings,
    chain: record.chain,
    limits: { maxChain: 20, maxIdeaChars: MAX_IDEA_CHARS, maxIdeas: MAX_IDEAS_PER_SESSION },
  }
}

/** Normalize an identity read from the wire. */
function sessionIdOf(payload) {
  const value = payload?.sessionId
  if (typeof value !== 'string' || value.trim() === '') throw new HttpError(400, 'bad-session', 'sessionId is required')
  return value
}

/** Normalize idea text read from the wire or a tool call. */
function textOf(payload) {
  const value = payload?.text
  if (typeof value !== 'string' || value.trim() === '') throw new HttpError(400, 'bad-text', 'text is required')
  return value.trim().slice(0, MAX_IDEA_CHARS)
}

/** A typed failure carried to the wire as `{ ok: false, error }`. */
class HttpError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

/**
 * Whether a `waitForGoal` gate is satisfied: no goal feature, no goal, or a
 * completed goal all count as ready.
 * @param context - plugin context used to reach the optional goals service.
 * @param agent - the live Agent whose Session owns the idea.
 * @returns whether the Session has no unfinished goal.
 */
function goalReadyFor(context, agent) {
  let goals
  try {
    goals = context.get?.('goals')
  } catch {
    return true
  }
  if (goals === undefined || goals === null || typeof goals.get !== 'function') return true
  try {
    const goal = goals.get(agent)
    if (goal === undefined || goal === null) return true
    return goal.phase === 'complete'
  } catch {
    // A goal read can refuse a disposed Agent; the queue must not stall on it.
    return true
  }
}

/**
 * Build the shared operation set.
 * @param context - plugin context supplying the live Agent registry.
 * @param store - the durable state holder.
 * @param warn - logger for recoverable failures.
 * @returns the operations, keyed by wire method name.
 */
function createOperations(context, store, warn) {
  /** Resolve one exact live Agent, or undefined. */
  const liveAgent = (sessionId) => {
    try {
      return context.agents.get(sessionId)
    } catch {
      return undefined
    }
  }

  /**
   * Aggregate the queued ideas of the other Sessions in this Session's project.
   * The asking Session's own ideas are never included.
   * @param sessionId - the asking Session.
   * @returns the project projection.
   */
  const projectOf = (sessionId) => {
    const scope = projectScopeOf(context, sessionId, liveAgent(sessionId))
    if (scope === undefined) return { available: false, reason: 'no-scope' }
    const groups = []
    let total = 0
    let carried = 0
    let truncated = false
    for (const otherId of scope.sessions) {
      if (otherId === sessionId) continue
      const record = store.peek(otherId)
      if (record === undefined) continue
      const queued = record.ideas.filter((idea) => idea.status === 'queued')
      if (queued.length === 0) continue
      total += queued.length
      if (groups.length >= PROJECT_MAX_GROUPS || carried >= PROJECT_MAX_IDEAS) {
        truncated = true
        continue
      }
      const take = queued.slice(0, Math.max(1, PROJECT_MAX_IDEAS - carried))
      if (take.length < queued.length) truncated = true
      carried += take.length
      groups.push({ sessionId: otherId, updatedAt: record.updatedAt, ideas: take })
    }
    groups.sort((left, right) => right.updatedAt - left.updatedAt)
    return {
      available: true,
      kind: scope.kind,
      workspaceId: scope.id,
      scope: { title: scope.title, path: scope.path },
      sessions: scope.sessions.length,
      total,
      groups,
      truncated,
    }
  }

  /** Project one Session, treating an absent record as an empty queue. */
  const current = (sessionId) => ({
    ...viewOf(sessionId, store.peek(sessionId) ?? blankRecord()),
    project: projectOf(sessionId),
  })

  /**
   * Decide which idea a start request means, and whether its gates are clear.
   * @param record - Session record.
   * @param ideaId - named idea, or undefined for the queue's next choice.
   * @param now - current epoch milliseconds.
   * @param goalReady - whether the Session has no unfinished goal.
   * @returns a resolution the caller turns into an outcome.
   */
  const resolveStart = (record, ideaId, now, goalReady) => {
    if (ideaId === undefined) {
      const target = nextEligible(record, now, goalReady)
      if (target !== undefined) return { idea: target }
      const waiting = record.ideas.filter((idea) => idea.status === 'queued')
      if (waiting.length === 0) return { reason: 'empty' }
      return { reason: 'held', heldCount: waiting.length, hold: holdOf(waiting[0]) }
    }
    const target = record.ideas.find((idea) => idea.id === ideaId)
    if (target === undefined) return { reason: 'empty' }
    if (target.status === 'done') return { reason: 'done', idea: target }
    if (target.status === 'active') return { reason: 'busy', idea: target }
    const blocked = holdReason(target, now, goalReady)
    if (blocked !== null) return { reason: 'held', heldCount: 1, hold: holdOf(target) }
    return { idea: target }
  }

  /** Project one idea's gates for a refusal message. */
  const holdOf = (idea) => ({ paused: idea.paused, notBefore: idea.notBefore, waitForGoal: idea.waitForGoal })

  /**
   * Mark one idea active and hand it to the Agent as the next turn.
   * @param sessionId - owning Session.
   * @param ideaId - idea to start, or the selected next one when absent.
   * @param mode - `manual` for a user click, `auto` for the driver.
   * @returns `{ started, reason, idea }`.
   */
  async function startIdea(sessionId, ideaId, mode) {
    const agent = liveAgent(sessionId)
    if (agent === undefined) return { started: false, reason: 'offline' }
    if (agent.status !== 'idle') return { started: false, reason: 'busy' }
    if (agent.inbox.nextTurn.length > 0 || agent.inbox.nextStep.length > 0) return { started: false, reason: 'busy' }

    await store.open()
    const now = Date.now()
    const goalReady = goalReadyFor(context, agent)
    const decision = resolveStart(store.peek(sessionId) ?? blankRecord(), ideaId, now, goalReady)
    if (decision.idea === undefined) {
      return {
        started: false,
        reason: decision.reason,
        ...(decision.heldCount === undefined ? {} : { heldCount: decision.heldCount }),
        ...(decision.hold === undefined ? {} : { hold: decision.hold }),
      }
    }

    const target = await store.update(sessionId, (record) => {
      const idea = record.ideas.find((candidate) => candidate.id === decision.idea.id)
      if (idea === undefined) return undefined
      const at = Date.now()
      idea.status = 'active'
      idea.startedAt = at
      idea.updatedAt = at
      idea.doneAt = null
      record.chain.count = mode === 'manual' ? 1 : record.chain.count + 1
      record.chain.lastIdeaId = idea.id
      record.chain.blocked = null
      return { idea: structuredClone(idea), round: record.chain.count, max: record.settings.maxChain }
    })

    if (target === undefined) return { started: false, reason: 'empty' }

    const message = createUserMessage(
      continuationText(target.idea, target.round, target.max),
      { kind: 'idea-queue', ideaId: target.idea.id },
    )
    try {
      agent.followup(message)
    } catch (error) {
      warn('could not queue the idea continuation', error)
      await store.update(sessionId, (record) => {
        const idea = record.ideas.find((candidate) => candidate.id === target.idea.id)
        if (idea !== undefined && idea.status === 'active') {
          idea.status = 'queued'
          idea.startedAt = null
          idea.updatedAt = Date.now()
        }
        record.chain.blocked = BLOCKED.stopped
      })
      return { started: false, reason: 'queue-failed' }
    }
    return { started: true, idea: target.idea, round: target.round, max: target.max }
  }

  return {
    /** Full panel projection. */
    async state(payload) {
      const sessionId = sessionIdOf(payload)
      await store.open()
      return current(sessionId)
    },

    /** Append one idea at the end of the queue. */
    async add(payload) {
      const sessionId = sessionIdOf(payload)
      const text = textOf(payload)
      const pin = payload?.pinned === true
      const source = payload?.source === 'agent' ? 'agent' : 'user'
      const record = await store.update(sessionId, (draft) => {
        const now = Date.now()
        const idea = {
          id: randomUUID(),
          text,
          status: 'queued',
          pinned: pin,
          paused: payload?.paused === true,
          notBefore: null,
          waitForGoal: false,
          source,
          createdAt: now,
          updatedAt: now,
          startedAt: null,
          doneAt: null,
        }
        if (pin) {
          const firstUnpinned = draft.ideas.findIndex((candidate) => !candidate.pinned)
          draft.ideas.splice(firstUnpinned === -1 ? draft.ideas.length : firstUnpinned, 0, idea)
        } else {
          draft.ideas.push(idea)
        }
        // A fresh idea clears a chain stop: the user is telling us to go on.
        draft.chain.blocked = null
        pruneIdeas(draft)
        return structuredClone(idea)
      })
      return { idea: record, state: current(sessionId) }
    },

    /** Edit text, pin, or status of one idea. */
    async update(payload) {
      const sessionId = sessionIdOf(payload)
      const ideaId = typeof payload?.id === 'string' ? payload.id : ''
      if (ideaId === '') throw new HttpError(400, 'bad-id', 'id is required')
      const record = await store.update(sessionId, (draft) => {
        const idea = draft.ideas.find((candidate) => candidate.id === ideaId)
        if (idea === undefined) throw new HttpError(404, 'not-found', 'no such idea')
        const now = Date.now()
        if (typeof payload.text === 'string') {
          // Rewriting is allowed only before work starts: a started or finished
          // idea is the record of what the agent was actually asked to do.
          if (idea.status !== 'queued') {
            throw new HttpError(409, 'not-editable', 'only a queued idea can be rewritten')
          }
          const text = payload.text.trim()
          if (text === '') throw new HttpError(400, 'bad-text', 'text must not be empty')
          idea.text = text.slice(0, MAX_IDEA_CHARS)
        }
        if (typeof payload.pinned === 'boolean') idea.pinned = payload.pinned
        // Deferral gates are user decisions about pending work, like its text.
        const gateField = typeof payload.paused === 'boolean'
          || typeof payload.waitForGoal === 'boolean'
          || Object.hasOwn(payload, 'notBefore')
        if (gateField) {
          if (idea.status !== 'queued') {
            throw new HttpError(409, 'not-editable', 'only a queued idea can change its gates')
          }
          if (typeof payload.paused === 'boolean') idea.paused = payload.paused
          if (typeof payload.waitForGoal === 'boolean') idea.waitForGoal = payload.waitForGoal
          if (Object.hasOwn(payload, 'notBefore')) {
            if (payload.notBefore === null) {
              idea.notBefore = null
            } else if (typeof payload.notBefore === 'number' && Number.isFinite(payload.notBefore)) {
              idea.notBefore = Math.trunc(payload.notBefore)
            } else {
              throw new HttpError(400, 'bad-time', 'notBefore must be a timestamp or null')
            }
          }
        }
        if (payload.status === 'done') {
          idea.status = 'done'
          idea.doneAt = now
        } else if (payload.status === 'queued') {
          idea.status = 'queued'
          idea.startedAt = null
          idea.doneAt = null
        } else if (payload.status === 'active') {
          idea.status = 'active'
          idea.startedAt = now
          idea.doneAt = null
        }
        idea.updatedAt = now
        return structuredClone(idea)
      })
      return { idea: record, state: current(sessionId) }
    },

    /** Delete one idea. */
    async remove(payload) {
      const sessionId = sessionIdOf(payload)
      const ideaId = typeof payload?.id === 'string' ? payload.id : ''
      if (ideaId === '') throw new HttpError(400, 'bad-id', 'id is required')
      await store.update(sessionId, (draft) => {
        const index = draft.ideas.findIndex((candidate) => candidate.id === ideaId)
        if (index === -1) throw new HttpError(404, 'not-found', 'no such idea')
        draft.ideas.splice(index, 1)
        if (draft.chain.lastIdeaId === ideaId) draft.chain.lastIdeaId = null
      })
      return { state: current(sessionId) }
    },

    /** Reorder one idea by one step or to an absolute position. */
    async move(payload) {
      const sessionId = sessionIdOf(payload)
      const ideaId = typeof payload?.id === 'string' ? payload.id : ''
      if (ideaId === '') throw new HttpError(400, 'bad-id', 'id is required')
      await store.update(sessionId, (draft) => {
        const from = draft.ideas.findIndex((candidate) => candidate.id === ideaId)
        if (from === -1) throw new HttpError(404, 'not-found', 'no such idea')
        const [idea] = draft.ideas.splice(from, 1)
        let to = from
        if (typeof payload.index === 'number' && Number.isFinite(payload.index)) {
          to = Math.min(draft.ideas.length, Math.max(0, Math.trunc(payload.index)))
        } else if (payload.direction === 'up') {
          to = Math.max(0, from - 1)
        } else if (payload.direction === 'down') {
          to = Math.min(draft.ideas.length, from + 1)
        }
        draft.ideas.splice(to, 0, idea)
      })
      return { state: current(sessionId) }
    },

    /** Toggle auto-continue or change its budget. */
    async settings(payload) {
      const sessionId = sessionIdOf(payload)
      const record = await store.update(sessionId, (draft) => {
        if (typeof payload.autoRun === 'boolean') {
          draft.settings.autoRun = payload.autoRun
          if (payload.autoRun) {
            // Switching on is an explicit instruction: clear a stop and restart the budget.
            draft.chain.blocked = null
            draft.chain.count = 0
          }
        }
        if (typeof payload.maxChain === 'number') {
          draft.settings.maxChain = clampInt(payload.maxChain, 1, 20, DEFAULT_MAX_CHAIN)
        }
        return structuredClone(draft.settings)
      })
      return { settings: record, state: current(sessionId) }
    },

    /** Delete every finished idea. */
    async clearDone(payload) {
      const sessionId = sessionIdOf(payload)
      await store.update(sessionId, (draft) => {
        draft.ideas = draft.ideas.filter((idea) => idea.status !== 'done')
      })
      return { state: current(sessionId) }
    },

    /** Start one idea now, regardless of the auto-continue switch. */
    async start(payload) {
      const sessionId = sessionIdOf(payload)
      const ideaId = typeof payload?.id === 'string' && payload.id !== '' ? payload.id : undefined
      const mode = payload?.mode === 'auto' ? 'auto' : 'manual'
      const outcome = await startIdea(sessionId, ideaId, mode)
      return { outcome, state: current(sessionId) }
    },

    /**
     * Collect what the next Session needs to continue this one: identity,
     * goal, recent human asks, last touched files, and the unfinished queue.
     * The Client composes the localized document; nothing is sent here.
     * @param payload - the Session to hand off from.
     * @returns the brief.
     */
    async handoff(payload) {
      const sessionId = sessionIdOf(payload)
      await store.open()
      const agent = liveAgent(sessionId)
      const record = store.peek(sessionId) ?? blankRecord()
      const scope = projectScopeOf(context, sessionId, agent)
      const workspaceId = scope === undefined ? undefined : scope.id

      let title
      const titles = serviceOf(context, 'sessionTitle')
      if (agent !== undefined && titles !== undefined && typeof titles.get === 'function') {
        try {
          title = titles.get(agent.session)?.title
        } catch {
          title = undefined
        }
      }

      let goal
      const goals = serviceOf(context, 'goals')
      if (agent !== undefined && goals !== undefined && typeof goals.get === 'function') {
        try {
          const current = goals.get(agent)
          if (current !== null && current !== undefined) {
            goal = { objective: current.objective, phase: current.phase, roundsStarted: current.roundsStarted }
          }
        } catch {
          goal = undefined
        }
      }

      let prompts = []
      let lastReply
      let files = []
      if (agent !== undefined) {
        try {
          const events = agent.session.snapshotEvents()
          const from = Math.max(0, events.length - 4000)
          for (let index = events.length - 1; index >= from; index -= 1) {
            const event = events[index]
            if (event.type === 'user/message' && prompts.length < 4) {
              if (event.data?.source?.kind !== 'user') continue
              const text = textOfContent(event.data.content)
              if (text !== '') prompts.unshift(text.slice(0, 280))
              continue
            }
            if (event.type === 'assistant/message' && lastReply === undefined) {
              const text = textOfContent(event.data?.message?.content)
              if (text !== '') lastReply = text.slice(0, 700)
              continue
            }
            if (event.type === 'workspace/changes' && files.length === 0) {
              const changes = serviceOf(context, 'workspaceChanges')
              if (changes !== undefined && typeof changes.summary === 'function') {
                const summary = changes.summary(sessionId, event.seq)
                if (summary !== null && typeof summary === 'object' && Array.isArray(summary.files)) {
                  files = summary.files.slice(0, 12).map((file) => ({
                    path: typeof file.display === 'string' ? file.display : String(file.path),
                    added: typeof file.added === 'number' ? file.added : 0,
                    deleted: typeof file.deleted === 'number' ? file.deleted : 0,
                  }))
                }
              }
            }
          }
        } catch {
          // A log read failure leaves a smaller brief rather than failing the handoff.
        }
      }

      const queued = record.ideas.filter((idea) => idea.status === 'queued')
      return {
        sessionId,
        workspaceId,
        title: typeof title === 'string' && title !== '' ? title : undefined,
        cwd: (scope === undefined ? undefined : scope.path) ?? (agent === undefined ? undefined : cwdOf(context, agent)),
        goal,
        prompts,
        lastReply,
        files,
        ideas: queued,
      }
    },

    /**
     * Move queued ideas from other Sessions of this project into this queue.
     * A move, not a copy: the idea keeps one owner so two Sessions can never
     * run it at once.
     * @param payload - target `sessionId` plus `id` or `ids`.
     * @returns the moved and skipped ids with the new projection.
     */
    async claim(payload) {
      const sessionId = sessionIdOf(payload)
      const ids = Array.isArray(payload?.ids)
        ? payload.ids.filter((value) => typeof value === 'string' && value !== '')
        : typeof payload?.id === 'string' && payload.id !== '' ? [payload.id] : []
      if (ids.length === 0) throw new HttpError(400, 'bad-id', 'id or ids is required')
      await store.open()
      const scope = projectScopeOf(context, sessionId, liveAgent(sessionId))
      const allowed = new Set((scope === undefined ? [] : scope.sessions).filter((id) => id !== sessionId))
      const claimed = []
      const skipped = []
      await store.transact((doc) => {
        const target = doc.sessions[sessionId] ?? blankRecord()
        for (const ideaId of ids) {
          let moved
          for (const [otherId, record] of Object.entries(doc.sessions)) {
            if (otherId === sessionId || !allowed.has(otherId)) continue
            const index = record.ideas.findIndex((idea) => idea.id === ideaId)
            if (index === -1) continue
            const idea = record.ideas[index]
            if (idea.status !== 'queued') {
              skipped.push({ id: ideaId, reason: 'not-queued' })
              break
            }
            record.ideas.splice(index, 1)
            moved = {
              ...idea,
              status: 'queued',
              startedAt: null,
              doneAt: null,
              updatedAt: Date.now(),
              claimedFrom: otherId,
            }
            // An emptied source Session leaves the document; archived Sessions keep theirs.
            if (record.ideas.length === 0 && record.settings.autoRun === false && record.chain.count === 0) {
              delete doc.sessions[otherId]
            }
            break
          }
          if (moved === undefined) {
            if (!skipped.some((entry) => entry.id === ideaId)) skipped.push({ id: ideaId, reason: 'not-found' })
            continue
          }
          target.ideas.push(moved)
          claimed.push(ideaId)
        }
        if (claimed.length > 0) {
          target.chain.blocked = null
          pruneIdeas(target)
          doc.sessions[sessionId] = target
        }
      })
      return { claimed, skipped, state: current(sessionId) }
    },

    /** Stop automatic continuation for this Session. */
    async stop(payload) {
      const sessionId = sessionIdOf(payload)
      await store.update(sessionId, (draft) => {
        draft.settings.autoRun = false
        draft.chain.blocked = null
        draft.chain.count = 0
      })
      return { state: current(sessionId) }
    },
  }
}

// ---------------------------------------------------------------------------
// Wire helpers
// ---------------------------------------------------------------------------

/** Write one JSON response. */
function sendJson(response, status, value) {
  response.statusCode = status
  response.setHeader('content-type', 'application/json; charset=utf-8')
  response.setHeader('cache-control', 'no-store')
  response.end(JSON.stringify(value))
}

/** Read one JSON request body with a hard size cap. */
async function readJsonBody(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'too-large', 'request body is too large')
    chunks.push(chunk)
  }
  if (size === 0) return {}
  let parsed
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new HttpError(400, 'bad-json', 'request body must be JSON')
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'bad-json', 'request body must be a JSON object')
  }
  return parsed
}

// ---------------------------------------------------------------------------
// Plugin body
// ---------------------------------------------------------------------------

/**
 * Mount the API route, the `ideas` tool, and the continuation driver.
 * @param ctx - plugin context.
 */
export function apply(ctx) {
  const warn = (message, error) => {
    try {
      const detail = error instanceof Error ? `${error.message}` : error === undefined ? '' : String(error)
      ctx.logger?.warn?.(`idea-queue: ${message}${detail === '' ? '' : ` (${detail})`}`)
    } catch {
      // Logging must never break the queue.
    }
  }

  const store = createStore(warn)
  const operations = createOperations(ctx, store, warn)

  // ---- Client API ------------------------------------------------------
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'prefix',
      path: API_PATH,
      auth: 'required',
      handler: async (request, response, peer) => {
        if (!isOwnerRequest(peer, request)) {
          sendJson(response, 403, { ok: false, error: { code: 'forbidden', message: 'owner access required' } })
          return
        }
        if (request.method !== 'POST') {
          response.setHeader('allow', 'POST')
          sendJson(response, 405, { ok: false, error: { code: 'method-error', message: 'POST only' } })
          return
        }
        let method
        try {
          method = new URL(String(request.url), 'http://dsh.internal').pathname.slice(API_PATH.length).replace(/^\//, '')
        } catch {
          method = ''
        }
        const handler = method !== '' && !method.includes('/') && Object.hasOwn(operations, method)
          ? operations[method]
          : undefined
        if (typeof handler !== 'function') {
          sendJson(response, 404, { ok: false, error: { code: 'not-found', message: `unknown method "${method}"` } })
          return
        }
        try {
          const payload = await readJsonBody(request)
          const value = await handler(payload)
          sendJson(response, 200, { ok: true, value })
        } catch (error) {
          if (error instanceof HttpError) {
            sendJson(response, error.status, { ok: false, error: { code: error.code, message: error.message } })
            return
          }
          warn(`API method "${method}" failed`, error)
          sendJson(response, 500, {
            ok: false,
            error: { code: 'internal', message: error instanceof Error ? error.message : String(error) },
          })
        }
      },
    }), 'idea-queue: client API route')
  })

  // ---- Agent tool ------------------------------------------------------
  ctx.inject(['tools'], (toolCtx) => {
    const definition = {
      name: 'ideas',
      description: [
        'Manage the session idea queue: a list of next-step tasks the user recorded beside the conversation.',
        'Use action "add" to record follow-up work you or the user should not forget (one concrete task per call),',
        '"list" to read the queue, "done" to mark an idea finished, "pin" to prioritize one, and "start" to begin one now.',
        'Pass scope "project" with "list" to read the unfinished ideas other sessions of the same workspace recorded.',
        'The queue is per session and survives restarts.',
      ].join(' '),
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: {
            type: 'string',
            enum: ['add', 'list', 'done', 'pin', 'start', 'remove'],
            description: 'Operation to run.',
          },
          text: { type: 'string', description: 'The idea text. Required by "add".' },
          scope: {
            type: 'string',
            enum: ['session', 'project'],
            description: 'Reading scope for "list": this session (default) or every session of the same workspace.',
          },
          id: { type: 'string', description: 'Idea id, from "list" or the panel.' },
          pinned: { type: 'boolean', description: 'Whether the idea jumps the queue (action "pin").' },
        },
        required: ['action'],
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { summary: { type: 'string' } },
          required: ['summary'],
        },
        render: (_args, value) => [{ type: 'text', text: String(value?.summary ?? '') }],
      },
      execute: async (args, exec) => {
        const agent = exec.agent
        if (agent === undefined) throw new Error('the ideas tool needs a calling agent')
        const sessionId = String(agent.session.id)
        const action = typeof args?.action === 'string' ? args.action : ''
        /** Model-facing note about the gates that still hold one idea. */
        const heldTag = (idea) => {
          const tags = []
          if (idea.paused === true) tags.push('paused')
          if (idea.notBefore !== null && idea.notBefore !== undefined) {
            tags.push(`not before ${new Date(idea.notBefore).toISOString()}`)
          }
          if (idea.waitForGoal === true) tags.push('after the session goal completes')
          return tags.length === 0 ? '' : ` (held: ${tags.join('; ')})`
        }
        if (action === 'list' && args?.scope === 'project') {
          const project = (await operations.state({ sessionId })).project
          if (project.available !== true) {
            return { summary: 'This session has no workspace or directory to scope a project by.' }
          }
          if (project.total === 0) {
            return { summary: `No unfinished ideas in other sessions of "${project.scope.title}".` }
          }
          const lines = []
          for (const group of project.groups) {
            lines.push(`From ${group.sessionId}:`)
            for (const idea of group.ideas) lines.push(`  - ${idea.text}${heldTag(idea)} (id: ${idea.id})`)
          }
          return {
            summary: `${project.total} unfinished idea(s) in "${project.scope.title}":\n${lines.join('\n')}`,
          }
        }
        if (action === 'list') {
          const state = await operations.state({ sessionId })
          const lines = state.ideas.map((idea, index) => {
            const marker = idea.status === 'done' ? 'x' : idea.status === 'active' ? '~' : ' '
            return `${index + 1}. [${marker}]${idea.pinned ? ' ★' : ''} ${idea.text}${heldTag(idea)} (id: ${idea.id})`
          })
          const summary = lines.length === 0
            ? 'The idea queue is empty.'
            : `${state.ideas.length} idea(s), auto-continue ${state.settings.autoRun ? 'on' : 'off'}:\n${lines.join('\n')}`
          return { summary }
        }
        if (action === 'add') {
          const added = await operations.add({ sessionId, text: args?.text, source: 'agent' })
          return { summary: `Queued idea ${added.idea.id}: ${added.idea.text}` }
        }
        const ideaId = typeof args?.id === 'string' ? args.id : ''
        if (ideaId === '') throw new Error(`action "${action}" requires an id`)
        if (action === 'done') {
          await operations.update({ sessionId, id: ideaId, status: 'done' })
          return { summary: `Marked idea ${ideaId} done.` }
        }
        if (action === 'pin') {
          const pinned = args?.pinned !== false
          await operations.update({ sessionId, id: ideaId, pinned })
          return { summary: `${pinned ? 'Pinned' : 'Unpinned'} idea ${ideaId}.` }
        }
        if (action === 'start') {
          const started = await operations.start({ sessionId, id: ideaId })
          if (started.outcome.started) return { summary: `Started idea ${ideaId}.` }
          const idea = started.state.ideas.find((candidate) => candidate.id === ideaId)
          return { summary: `Could not start idea ${ideaId}: ${started.outcome.reason}${idea === undefined ? '' : heldTag(idea)}.` }
        }
        if (action === 'remove') {
          await operations.remove({ sessionId, id: ideaId })
          return { summary: `Removed idea ${ideaId}.` }
        }
        throw new Error(`unknown action "${action}"`)
      },
    }
    toolCtx.effect(() => toolCtx.tools.register(definition), 'idea-queue: ideas tool')
  })

  // ---- Continuation driver --------------------------------------------
  const driving = new Set()

  /** Hand the next idea to one idle Agent when the Session asked for it. */
  async function drive(agent) {
    const sessionId = String(agent.session.id)
    if (driving.has(sessionId)) return
    driving.add(sessionId)
    try {
      await store.open()
      const record = store.peek(sessionId)
      if (record === undefined) return
      if (!record.settings.autoRun || record.chain.blocked !== null) return
      if (agent.status !== 'idle') return
      if (agent.inbox.nextTurn.length > 0 || agent.inbox.nextStep.length > 0) return
      // Only an idea whose gates are already clear may spend the chain budget.
      if (nextEligible(record, Date.now(), goalReadyFor(ctx, agent)) === undefined) return
      if (record.chain.count >= record.settings.maxChain) {
        await store.update(sessionId, (draft) => { draft.chain.blocked = BLOCKED['chain-limit'] })
        return
      }
      const outcome = (await operations.start({ sessionId, mode: 'auto' })).outcome
      if (!outcome.started && outcome.reason === 'queue-failed') {
        await store.update(sessionId, (draft) => { draft.chain.blocked = BLOCKED.stopped })
      }
    } catch (error) {
      warn('automatic continuation failed', error)
    } finally {
      driving.delete(sessionId)
    }
  }

  /** Stop a chain for one Session, keeping the queue intact. */
  const block = async (sessionId, reason) => {
    try {
      await store.open()
      if (store.peek(sessionId) === undefined) return
      await store.update(sessionId, (draft) => {
        draft.chain.blocked = reason
        draft.chain.count = 0
      })
    } catch (error) {
      warn('could not record the chain stop', error)
    }
  }

  ctx.on('agent/status', ({ agent, status }) => {
    if (status !== 'idle') return
    void drive(agent)
  })

  ctx.on('agent/error', ({ agent }) => {
    void block(String(agent.session.id), BLOCKED.error)
  })

  ctx.on('session/event', (session, event) => {
    const sessionId = String(session.id)
    if (event.type === 'turn/end') {
      const kind = event.data?.reason?.kind
      if (kind === 'error' || kind === 'max-tokens') void block(sessionId, BLOCKED.error)
      else if (kind === 'aborted') void block(sessionId, BLOCKED.stopped)
      return
    }
    if (event.type !== 'user/message') return
    // A human prompt takes the Session back: restart the budget and release a
    // still-open automatic idea so the queue does not claim work the user moved on from.
    if (event.data?.source?.kind !== 'user') return
    void (async () => {
      try {
        await store.open()
        const record = store.peek(sessionId)
        if (record === undefined) return
        if (record.settings.autoRun === false && record.chain.count === 0 && record.chain.blocked === null) return
        await store.update(sessionId, (draft) => {
          draft.chain.count = 0
          draft.chain.blocked = null
          draft.chain.lastIdeaId = null
          const now = Date.now()
          for (const idea of draft.ideas) {
            if (idea.status !== 'active') continue
            idea.status = 'queued'
            idea.startedAt = null
            idea.updatedAt = now
          }
        })
      } catch (error) {
        warn('could not reset the chain after a human prompt', error)
      }
    })()
  })
}
