/**
 * Idea queue — Client half.
 *
 * A Session header entry (a small bulb with the queued count) that opens a
 * floating panel pinned to the right edge of the window. The panel reads and
 * mutates the queue through the Host half's `/idea-queue/api` route, which is
 * the only bridge this bundle uses.
 *
 * The panel is portaled to `document.body` so no scrolling or clipping
 * ancestor in the header can cut it off.
 */
window.__ModuleLoader__.load({
  id: 'dsh-idea-queue',
  factory(require) {
    const React = require('react')
    const createPortal = require('react-dom').createPortal
    const h = React.createElement

    /** Dictionary namespace. */
    const NS = 'ideaQueue'
    /** Host route prefix. */
    const API = 'idea-queue/api'
    /** Poll period while any component reads the queue. */
    const POLL_MS = 3000

    // -----------------------------------------------------------------
    // Copy
    // -----------------------------------------------------------------

    const en = {
      'entry.label': 'Ideas',
      'entry.tooltip': 'Idea queue for this session',
      'panel.title': 'Ideas',
      'panel.count': '{n} queued',
      'panel.countNone': 'empty',
      'panel.close': 'Close',
      'panel.empty': 'No ideas yet. Write down the next step so it is not forgotten.',
      'panel.loading': 'Loading…',
      'panel.error': 'Could not load the queue: {message}',
      'panel.retry': 'Retry',
      'panel.placeholder': 'One idea, or the next step…  (Enter to add, Shift+Enter for a new line)',
      'panel.add': 'Add',
      'panel.autoRun': 'Auto-continue',
      'panel.autoRunHint': 'When a turn finishes, start the next idea automatically.',
      'panel.chain': 'chain {count}/{max}',
      'panel.startNext': 'Start next',
      'panel.clearDone': 'Clear done',
      'panel.active': 'running',
      'panel.done': 'done',
      'panel.queued': 'queued',
      'panel.pinOn': 'Unpin',
      'panel.pinOff': 'Pin to the front',
      'panel.start': 'Start now',
      'panel.edit': 'Edit idea',
      'panel.save': 'Save',
      'panel.cancel': 'Cancel',
      'panel.on': 'on',
      'panel.off': 'off',
      'panel.reorder': 'Reorder',
      'panel.reorderHint': 'Drag to reorder, or focus this handle and press the up and down arrows',
      'panel.gatePaused': 'Pause — keep it out of the queue',
      'panel.gateGoal': 'Wait until the current goal completes',
      'panel.gateTime': 'Not before',
      'panel.heldPaused': 'paused',
      'panel.heldUntil': 'from {time}',
      'panel.heldGoal': 'after the goal',
      'panel.project': 'This project',
      'panel.projectTotal': '{n} unfinished elsewhere',
      'panel.claim': 'Claim',
      'panel.claimAll': 'Claim all',
      'panel.claimed': 'Claimed {n}.',
      'panel.claimedSkipped': 'Claimed {moved}, skipped {skipped}.',
      'panel.claimNone': 'Nothing was claimed.',
      'panel.claimedFrom': 'from another session',
      'panel.projectMore': '{n} more not shown.',
      'panel.toggleProject': 'Show or hide this project’s ideas',
      'panel.handoff': 'Hand off',
      'panel.handoffHint': 'Open a new conversation with a handoff document in the composer, and move this queue over',
      'panel.handoffUnavailable': 'A new conversation needs a workspace: this session has none.',
      'panel.runNew': 'Run in a new chat',
      'panel.runNewHint': 'Open a new conversation in this workspace with this idea in the composer, and move the idea there',
      'panel.runNewOpened': 'Opened a new conversation for “{text}”. Press Enter there to run it.',
      'runNew.moved': 'This idea moved into this conversation’s queue.',
      'handoff.title': 'Handoff: continue from the previous session',
      'handoff.context': '## Context',
      'handoff.cwd': '- Working directory: {path}',
      'handoff.previous': '- Previous session: {title}',
      'handoff.goal': '- Goal: {objective} ({phase})',
      'handoff.asks': '## Recent requests',
      'handoff.files': '## Recently changed files',
      'handoff.lastReply': '## How the last turn ended',
      'handoff.ideas': '## Unfinished ideas (already moved into this session)',
      'handoff.noIdeas': '(none)',
      'handoff.next': '## Start here',
      'handoff.nextBody': 'Confirm you understand the state above, open the listed files when you need them, then continue with the first unfinished idea.',
      'panel.markDone': 'Mark done',
      'panel.reopen': 'Put back in the queue',
      'panel.remove': 'Delete',
      'panel.byAgent': 'added by the agent',
      'panel.started': 'Started “{text}”.',
      'panel.blocked.error': 'Auto-continue paused: the last turn failed. Send a message or toggle it off and on.',
      'panel.blocked.chain-limit': 'Auto-continue paused: the chain limit is reached.',
      'panel.blocked.stopped': 'Auto-continue stopped by an interruption.',
      'reason.offline': 'This session is not open in the Harness right now.',
      'reason.busy': 'The agent is busy. Wait for it to finish first.',
      'reason.empty': 'The queue has no queued idea.',
      'reason.done': 'That idea is already done. Put it back in the queue first.',
      'reason.queue-failed': 'The agent refused the follow-up turn.',
      'reason.held': 'This idea cannot run yet.',
      'reason.heldPaused': 'This idea is paused. Clear the pause in its editor first.',
      'reason.heldUntil': 'This idea cannot run before {time}.',
      'reason.heldGoal': 'This idea waits for the current goal to complete.',
      'reason.allHeld': 'Nothing runnable: {n} waiting idea(s) are paused, timed, or waiting for the goal.',
    }

    const zh = {
      'entry.label': '想法',
      'entry.tooltip': '当前会话的 ideas 队列',
      'panel.title': 'Ideas',
      'panel.count': '待办 {n}',
      'panel.countNone': '空',
      'panel.close': '关闭',
      'panel.empty': '还没有想法。把下一步写下来，就不用靠记忆。',
      'panel.loading': '加载中…',
      'panel.error': '读取队列失败：{message}',
      'panel.retry': '重试',
      'panel.placeholder': '写下一条想法或下一步…（Enter 添加，Shift+Enter 换行）',
      'panel.add': '添加',
      'panel.autoRun': '自动接续',
      'panel.autoRunHint': '当前任务结束后，自动开始下一条 idea。',
      'panel.chain': '连续 {count}/{max}',
      'panel.startNext': '开始下一条',
      'panel.clearDone': '清除已完成',
      'panel.active': '进行中',
      'panel.done': '已完成',
      'panel.queued': '排队中',
      'panel.pinOn': '取消置顶',
      'panel.pinOff': '置顶',
      'panel.start': '立即开始',
      'panel.edit': '编辑这条 idea',
      'panel.save': '保存',
      'panel.cancel': '取消',
      'panel.on': '开',
      'panel.off': '关',
      'panel.reorder': '调整顺序',
      'panel.reorderHint': '拖动排序；聚焦这个手柄后可用 ↑ ↓ 键移动',
      'panel.gatePaused': '暂停（不参与接续）',
      'panel.gateGoal': '等当前目标完成后',
      'panel.gateTime': '最早执行时间',
      'panel.heldPaused': '已暂停',
      'panel.heldUntil': '{time} 起',
      'panel.heldGoal': '等目标完成',
      'panel.project': '本项目',
      'panel.projectTotal': '其它会话 {n} 条未完成',
      'panel.claim': '认领',
      'panel.claimAll': '全部认领',
      'panel.claimed': '已认领 {n} 条。',
      'panel.claimedSkipped': '已认领 {moved} 条，跳过 {skipped} 条。',
      'panel.claimNone': '没有可认领的条目。',
      'panel.claimedFrom': '来自其它会话',
      'panel.projectMore': '还有 {n} 条未显示。',
      'panel.toggleProject': '展开或收起本项目的想法',
      'panel.handoff': '交接',
      'panel.handoffHint': '新开一个对话：交接文档会填进输入框，本会话未完成的 idea 一起带过去',
      'panel.handoffUnavailable': '新开对话需要一个工作区，这个会话没有。',
      'panel.runNew': '新对话执行',
      'panel.runNewHint': '在本工作区新开一个对话，把这条想法移过去并填进输入框，回车即执行',
      'panel.runNewOpened': '已为新对话准备好「{text}」，回车即执行。',
      'runNew.moved': '这条想法已移入本对话队列。',
      'handoff.title': '交接：从上一个会话继续',
      'handoff.context': '## 背景',
      'handoff.cwd': '- 工作目录：{path}',
      'handoff.previous': '- 上一会话：{title}',
      'handoff.goal': '- 当前目标：{objective}（{phase}）',
      'handoff.asks': '## 上一轮最近的诉求',
      'handoff.files': '## 最近改动的文件',
      'handoff.lastReply': '## 上一轮的收尾',
      'handoff.ideas': '## 未完成的想法（已带入本会话队列）',
      'handoff.noIdeas': '（暂无）',
      'handoff.next': '## 从这里开始',
      'handoff.nextBody': '先确认你理解上面的状态，需要时打开列出的文件，然后从第 1 条未完成想法继续。',
      'panel.markDone': '标记完成',
      'panel.reopen': '放回队列',
      'panel.remove': '删除',
      'panel.byAgent': 'agent 添加',
      'panel.started': '已开始「{text}」。',
      'panel.blocked.error': '自动接续已暂停：上一轮出错。发一条消息，或关掉再打开自动接续。',
      'panel.blocked.chain-limit': '自动接续已暂停：达到连续接续上限。',
      'panel.blocked.stopped': '自动接续被中断停止。',
      'reason.offline': '这个会话当前不在 Harness 里运行。',
      'reason.busy': 'agent 正忙，等这一轮结束再开始。',
      'reason.empty': '队列里没有排队的 idea。',
      'reason.done': '这条已经完成了，先放回队列。',
      'reason.queue-failed': 'agent 拒绝了这条后续消息。',
      'reason.held': '这条 idea 暂时不能执行。',
      'reason.heldPaused': '这条 idea 已暂停，先在编辑里取消暂停。',
      'reason.heldUntil': '这条 idea 要到 {time} 之后才能执行。',
      'reason.heldGoal': '这条 idea 要等当前目标完成后才能执行。',
      'reason.allHeld': '没有可执行的 idea：{n} 条被暂停、未到时间或等目标完成。',
    }

    /** Render `{name}` placeholders. */
    function format(template, values) {
      return String(template).replace(/\{(\w+)\}/g, (match, key) => {
        const value = values === undefined ? undefined : values[key]
        return value === undefined ? match : String(value)
      })
    }

    // -----------------------------------------------------------------
    // Transport
    // -----------------------------------------------------------------

    /**
     * Resolve one API method against the page's own directory, so a GUI served
     * under a reverse-proxy prefix reaches the Host instead of the origin root.
     * @param method - wire method name.
     * @returns the absolute request URL.
     */
    function routeUrl(method) {
      const base = typeof document === 'undefined' ? 'http://dsh.internal/' : document.baseURI
      let url
      try {
        url = new URL(base)
      } catch {
        url = new URL('http://dsh.internal/')
      }
      url.hash = ''
      url.search = ''
      if (!url.pathname.endsWith('/')) url.pathname = `${url.pathname.slice(0, url.pathname.lastIndexOf('/') + 1)}`
      return new URL(`${API}/${method}`, url).href
    }

    /** A failed API call carrying the wire code. */
    class ApiError extends Error {
      constructor(code, message) {
        super(message)
        this.code = code
      }
    }

    /**
     * Call one Host method.
     * @param method - wire method name.
     * @param payload - JSON object body.
     * @returns the unwrapped value.
     */
    async function call(method, payload) {
      let response
      try {
        response = await fetch(routeUrl(method), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload ?? {}),
          credentials: 'same-origin',
        })
      } catch (error) {
        throw new ApiError('network', error instanceof Error ? error.message : String(error))
      }
      const parsed = await response.json().catch(() => null)
      if (!response.ok || parsed === null || parsed.ok !== true) {
        throw new ApiError(parsed?.error?.code ?? 'http', parsed?.error?.message ?? `HTTP ${response.status}`)
      }
      return parsed.value
    }

    // -----------------------------------------------------------------
    // Per-Session store
    // -----------------------------------------------------------------

    /** @type {Map<string, ReturnType<typeof createSessionStore>>} */
    const stores = new Map()

    /**
     * Build the observable queue state of one Session.
     * @param sessionId - owning Session.
     * @returns the store face.
     */
    function createSessionStore(sessionId) {
      let snapshot = { status: 'loading', data: null, error: null, notice: null }
      const listeners = new Set()
      let timer = null
      let inflight = null

      /** Publish one new snapshot and wake React. */
      function publish(next) {
        snapshot = { ...snapshot, ...next }
        for (const listener of [...listeners]) listener()
      }

      /** Apply a full queue projection returned by a mutation. */
      function adopt(state) {
        if (state === null || typeof state !== 'object') return
        // Merge, so a response that omits an optional member cannot blank it.
        snapshot = { ...snapshot, status: 'ready', data: { ...(snapshot.data ?? {}), ...state }, error: null }
        for (const listener of [...listeners]) listener()
      }

      /** Read the current queue. */
      async function refresh() {
        if (inflight !== null) return inflight
        inflight = (async () => {
          try {
            const state = await call('state', { sessionId })
            publish({ status: 'ready', data: state, error: null })
          } catch (error) {
            publish({
              status: snapshot.data === null ? 'error' : 'ready',
              error: error instanceof Error ? error.message : String(error),
            })
          } finally {
            inflight = null
          }
        })()
        return inflight
      }

      return {
        get: () => snapshot,
        subscribe(listener) {
          listeners.add(listener)
          if (listeners.size === 1) {
            void refresh()
            timer = setInterval(() => { void refresh() }, POLL_MS)
          }
          return () => {
            listeners.delete(listener)
            if (listeners.size === 0 && timer !== null) {
              clearInterval(timer)
              timer = null
            }
          }
        },
        refresh,
        /** Call one Host method without adopting its state projection. */
        request(method, payload) {
          return call(method, { sessionId, ...payload })
        },
        /** Run one mutation and fold its returned projection back in. */
        async mutate(method, payload) {
          const value = await call(method, { sessionId, ...payload })
          if (value !== null && typeof value === 'object' && value.state !== undefined) adopt(value.state)
          return value
        },
        /** Show a transient inline message. */
        notice(message) {
          publish({ notice: message === null ? null : { text: message, at: Date.now() } })
        },
      }
    }

    /** The store of one Session, created on demand. */
    function storeFor(sessionId) {
      let store = stores.get(sessionId)
      if (store === undefined) {
        store = createSessionStore(sessionId)
        stores.set(sessionId, store)
      }
      return store
    }

    /** Subscribe a component to its Session store. */
    function useQueue(store) {
      return React.useSyncExternalStore(store.subscribe, store.get, store.get)
    }

    // -----------------------------------------------------------------
    // Styles
    // -----------------------------------------------------------------

    const STYLES = `
.dsq-entry{display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 6px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1;cursor:pointer;flex:none}
.dsq-entry:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsq-entry:active{background:var(--dsw-alias-interactive-bg-active)}
.dsq-entry:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsq-entry[data-open="true"]{background:var(--dsw-alias-interactive-bg-active);color:var(--dsw-alias-label-primary)}
.dsq-entry svg{display:block}
.dsq-badge{min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:10px;line-height:16px;text-align:center;font-variant-numeric:tabular-nums}
.dsq-panel{position:fixed;z-index:60;top:58px;right:12px;bottom:96px;width:min(348px,calc(100vw - 24px));display:flex;flex-direction:column;box-sizing:border-box;background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.16);font:inherit;font-size:13px;overflow:hidden}
.dsq-head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none}
.dsq-title{font-weight:600}
.dsq-sub{color:var(--dsw-alias-label-secondary);font-size:12px}
.dsq-grow{flex:1}
.dsq-icon{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit;font-size:13px;line-height:1}
.dsq-icon:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsq-icon:active{background:var(--dsw-alias-interactive-bg-active)}
.dsq-icon:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsq-icon:disabled{opacity:.4;cursor:not-allowed}
.dsq-switch{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none}
.dsq-switch-label{color:var(--dsw-alias-label-primary);cursor:pointer;user-select:none}
.dsq-state{font-size:11px;color:var(--dsw-alias-label-secondary);min-width:1.4em}
.dsq-toggle{box-sizing:border-box;position:relative;flex:0 0 auto;width:36px;height:20px;padding:2px;border:0;border-radius:999px;background:var(--dsw-alias-border-l3);cursor:pointer;transition:background 120ms ease}
.dsq-toggle[aria-checked="true"]{background:var(--dsw-alias-brand-primary)}
.dsq-toggle:disabled{opacity:.5;cursor:not-allowed}
.dsq-toggle:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsq-toggle span{display:block;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-switch-thumb);transition:transform 120ms ease}
.dsq-toggle[aria-checked="true"] span{background:var(--dsw-alias-label-primary-foreground);transform:translateX(16px)}
.dsq-hint{color:var(--dsw-alias-label-secondary);font-size:11px;font-variant-numeric:tabular-nums}
.dsq-banner{margin:8px 12px 0;padding:8px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);font-size:12px;line-height:1.45;cursor:pointer}
.dsq-banner[data-tone="warn"]{border-color:var(--dsw-alias-state-warn-primary)}
.dsq-banner[data-tone="error"]{border-color:var(--dsw-alias-state-error-primary)}
.dsq-add{display:flex;gap:6px;padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none;align-items:flex-end}
.dsq-input{flex:1;min-height:32px;max-height:120px;resize:vertical;padding:6px 8px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:1.4}
.dsq-input::placeholder{color:var(--dsw-alias-label-secondary)}
.dsq-input:focus{outline:none;border-color:var(--dsw-alias-brand-primary)}
.dsq-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:28px;padding:0 10px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:18px;cursor:pointer;flex:none;box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l3)}
.dsq-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dsq-btn:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active)}
.dsq-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsq-btn:disabled{opacity:.4;cursor:not-allowed}
.dsq-btn[data-variant="primary"]{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);box-shadow:none}
.dsq-btn[data-variant="primary"]:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}
.dsq-btn[data-size="sm"]{height:26px;padding:0 8px;font-size:11px}
.dsq-scroll{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column}
.dsq-list{list-style:none;margin:0;padding:6px;flex:none;display:flex;flex-direction:column;gap:4px}
.dsq-project{border-top:1px solid var(--dsw-alias-border-l1);padding:4px 0 8px;flex:none}
.dsq-project-head{display:flex;align-items:center;gap:6px;width:100%;box-sizing:border-box;padding:5px 10px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;cursor:pointer;text-align:left}
.dsq-project-head:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsq-project-head:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-1px}
.dsq-caret{font-size:10px}
.dsq-group{padding:2px 10px 4px}
.dsq-group-head{font-size:11px;color:var(--dsw-alias-label-secondary);padding:2px 0 3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsq-project-row{display:flex;gap:6px;align-items:flex-start;padding:3px 0}
.dsq-project-row .dsq-text{font-size:12px;line-height:1.4;padding-top:1px}
.dsq-project-row .dsq-chip{font-size:9px;line-height:14px}
.dsq-project-foot{display:flex;justify-content:flex-end;padding:6px 10px 0}
.dsq-item{display:flex;gap:6px;padding:6px 6px 6px 8px;border-radius:8px;border:1px solid transparent;align-items:flex-start}
.dsq-item:hover{background:var(--dsw-alias-bg-base);border-color:var(--dsw-alias-border-l1)}
.dsq-item[data-status="active"]{border-color:var(--dsw-alias-brand-primary)}
.dsq-item[data-editing="true"]{flex-direction:column;background:var(--dsw-alias-bg-base);border-color:var(--dsw-alias-border-l2)}
.dsq-item[data-status="done"] .dsq-text{color:var(--dsw-alias-label-secondary);text-decoration:line-through}
.dsq-row{display:flex;gap:6px;width:100%;align-items:flex-start}
.dsq-text{flex:1;min-width:0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.45;padding-top:2px}
.dsq-meta{display:flex;align-items:center;gap:6px;color:var(--dsw-alias-label-secondary);font-size:11px;margin-top:3px}
.dsq-chip{display:inline-block;padding:0 5px;border-radius:4px;border:1px solid var(--dsw-alias-border-l1);font-size:10px;line-height:15px}
.dsq-chip[data-status="active"]{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.dsq-chip[data-status="done"]{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary)}
.dsq-pin{width:20px;height:22px;padding:0;border:0;border-radius:4px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:1;cursor:pointer;flex:none}
.dsq-pin[data-on="true"]{color:var(--dsw-alias-state-warn-primary)}
.dsq-pin:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsq-pin:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsq-actions{display:flex;gap:2px;flex:none;opacity:0;transition:opacity .12s ease}
.dsq-item:hover .dsq-actions,.dsq-item:focus-within .dsq-actions{opacity:1}
.dsq-actions .dsq-icon{width:22px;height:22px;font-size:12px}
@media (hover:none){.dsq-actions{opacity:1}}
.dsq-handle{display:inline-flex;align-items:center;justify-content:center;width:14px;height:22px;padding:0;border:0;border-radius:4px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1;cursor:grab;flex:none;opacity:.55}
.dsq-handle:hover{opacity:1;color:var(--dsw-alias-label-primary)}
.dsq-handle:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;opacity:1}
.dsq-handle:active{cursor:grabbing}
.dsq-handle-space{display:inline-block;width:14px;flex:none}
.dsq-item[data-dragging="true"]{opacity:.45}
.dsq-item[data-drop="before"]{box-shadow:inset 0 2px 0 var(--dsw-alias-brand-primary)}
.dsq-item[data-drop="after"]{box-shadow:inset 0 -2px 0 var(--dsw-alias-brand-primary)}
.dsq-item[data-held="true"] .dsq-text{opacity:.72}
.dsq-chip[data-held="true"]{border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-state-warn-primary)}
.dsq-gates{display:flex;flex-direction:column;gap:5px}
.dsq-gate{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer;user-select:none}
.dsq-gate input[type="checkbox"]{accent-color:var(--dsw-alias-brand-primary);width:14px;height:14px;margin:0;flex:none;cursor:pointer}
.dsq-gate-time{justify-content:space-between;gap:8px;flex-wrap:wrap}
.dsq-time{height:26px;padding:0 6px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px}
.dsq-time:focus{outline:none;border-color:var(--dsw-alias-brand-primary)}
.dsq-editor{width:100%;display:flex;flex-direction:column;gap:6px}
.dsq-edit-input{width:100%;box-sizing:border-box;min-height:56px;max-height:160px;resize:vertical;padding:6px 8px;border-radius:8px;border:1px solid var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:1.4}
.dsq-edit-input:focus{outline:none}
.dsq-edit-actions{display:flex;gap:6px;justify-content:flex-end}
.dsq-foot{display:flex;align-items:center;gap:6px;padding:8px 12px;border-top:1px solid var(--dsw-alias-border-l1);flex:none;color:var(--dsw-alias-label-secondary);font-size:11px}
.dsq-empty{padding:24px 16px;text-align:center;color:var(--dsw-alias-label-secondary);line-height:1.6;font-size:12px}
.dsq-err{color:var(--dsw-alias-state-error-primary)}
@media (max-width:520px){.dsq-panel{top:auto;bottom:8px;right:8px;left:8px;width:auto;max-height:70vh}}
`

    // -----------------------------------------------------------------
    // Icons
    // -----------------------------------------------------------------

    /** A 16px bulb outline. */
    function BulbIcon() {
      return h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': 'true', focusable: 'false' },
        h('path', {
          d: 'M8 1.6a4.4 4.4 0 0 0-2.6 7.95c.36.27.6.66.66 1.1l.08.63h3.72l.08-.63c.06-.44.3-.83.66-1.1A4.4 4.4 0 0 0 8 1.6Z',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: '1.3',
          strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M6.3 13.1h3.4M6.8 14.6h2.4',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: '1.3',
          strokeLinecap: 'round',
        }))
    }

    // -----------------------------------------------------------------
    // Panel
    // -----------------------------------------------------------------

    /** Two-digit pad for a date-time input value. */
    const pad = (value) => String(value).padStart(2, '0')

    /**
     * Format one timestamp as a `datetime-local` value in local time.
     * @param ms - epoch milliseconds, or null.
     * @returns `YYYY-MM-DDTHH:mm`, or an empty string for no timestamp.
     */
    function toDateTimeInput(ms) {
      if (ms === null || ms === undefined) return ''
      const date = new Date(ms)
      if (Number.isNaN(date.getTime())) return ''
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    /**
     * Read a `datetime-local` value as a local-time timestamp.
     * @param value - the input's raw value.
     * @returns epoch milliseconds, or null when empty or unparseable.
     */
    function fromDateTimeInput(value) {
      if (typeof value !== 'string' || value.trim() === '') return null
      const ms = new Date(value).getTime()
      return Number.isFinite(ms) ? ms : null
    }

    /**
     * Short local label for one timestamp, such as `12/05 09:00`.
     * @param ms - epoch milliseconds.
     * @returns the label.
     */
    function shortTime(ms) {
      const date = new Date(ms)
      if (Number.isNaN(date.getTime())) return ''
      return `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    /**
     * One idea row: ordering handle, deferral badges, and an inline editor for
     * ideas that are queued but not started.
     * @param props - idea, locale face, drag state, and mutation callbacks.
     * @returns the row.
     */
    function IdeaRow(props) {
      const { idea, t, busy, dragging, drop, onPin, onStart, onRunNew, onDone, onReopen, onRemove, onSave } = props
      const status = idea.status
      const statusLabel = status === 'active' ? t('panel.active') : status === 'done' ? t('panel.done') : t('panel.queued')
      // Only work that is still waiting may be rewritten or deferred: a running
      // or finished idea is a record of what the agent was actually asked to do.
      const editable = status === 'queued'
      const held = idea.paused === true || idea.notBefore !== null || idea.waitForGoal === true
      const [editing, setEditing] = React.useState(false)
      const [draft, setDraft] = React.useState(idea.text)
      const [paused, setPaused] = React.useState(idea.paused === true)
      const [waitForGoal, setWaitForGoal] = React.useState(idea.waitForGoal === true)
      const [when, setWhen] = React.useState(toDateTimeInput(idea.notBefore))
      const [saving, setSaving] = React.useState(false)

      const beginEdit = () => {
        setDraft(idea.text)
        setPaused(idea.paused === true)
        setWaitForGoal(idea.waitForGoal === true)
        setWhen(toDateTimeInput(idea.notBefore))
        setEditing(true)
      }
      const cancelEdit = () => {
        setDraft(idea.text)
        setEditing(false)
      }
      const saveEdit = async () => {
        const text = draft.trim()
        if (text === '' || saving) return
        const patch = {}
        if (text !== idea.text) patch.text = text
        if (paused !== (idea.paused === true)) patch.paused = paused
        if (waitForGoal !== (idea.waitForGoal === true)) patch.waitForGoal = waitForGoal
        const notBefore = fromDateTimeInput(when)
        if (notBefore !== idea.notBefore) patch.notBefore = notBefore
        if (Object.keys(patch).length === 0) {
          setEditing(false)
          return
        }
        setSaving(true)
        const saved = await onSave(idea, patch)
        setSaving(false)
        if (saved) setEditing(false)
      }

      if (editing) {
        return h('li', {
          className: 'dsq-item',
          'data-status': status,
          'data-editing': 'true',
          'data-idea-id': idea.id,
        },
        h('div', { className: 'dsq-editor' },
          h('textarea', {
            className: 'dsq-edit-input',
            rows: 2,
            value: draft,
            autoFocus: true,
            'aria-label': t('panel.edit'),
            disabled: saving,
            onChange: (event) => { setDraft(event.target.value) },
            onKeyDown: (event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void saveEdit()
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                // Keep Escape inside the editor: it must not close the panel.
                event.stopPropagation()
                cancelEdit()
              }
            },
          }),
          h('div', { className: 'dsq-gates' },
            h('label', { className: 'dsq-gate' },
              h('input', {
                type: 'checkbox',
                checked: paused,
                disabled: saving,
                onChange: (event) => { setPaused(event.target.checked) },
              }),
              h('span', null, t('panel.gatePaused'))),
            h('label', { className: 'dsq-gate' },
              h('input', {
                type: 'checkbox',
                checked: waitForGoal,
                disabled: saving,
                onChange: (event) => { setWaitForGoal(event.target.checked) },
              }),
              h('span', null, t('panel.gateGoal'))),
            h('label', { className: 'dsq-gate dsq-gate-time' },
              h('span', { className: 'dsq-gate-label' }, t('panel.gateTime')),
              h('input', {
                type: 'datetime-local',
                className: 'dsq-time',
                value: when,
                disabled: saving,
                onChange: (event) => { setWhen(event.target.value) },
              }))),
          h('div', { className: 'dsq-edit-actions' },
            h('button', {
              type: 'button',
              className: 'dsq-btn',
              'data-size': 'sm',
              disabled: saving,
              onClick: cancelEdit,
            }, t('panel.cancel')),
            h('button', {
              type: 'button',
              className: 'dsq-btn',
              'data-size': 'sm',
              'data-variant': 'primary',
              disabled: saving || draft.trim() === '',
              onClick: () => { void saveEdit() },
            }, t('panel.save')))))
      }

      return h('li', {
        className: 'dsq-item',
        'data-status': status,
        'data-idea-id': idea.id,
        'data-held': held ? 'true' : 'false',
        'data-dragging': dragging ? 'true' : 'false',
        ...(drop === null || drop === undefined ? {} : { 'data-drop': drop }),
        draggable: editable,
        onDragStart: (event) => {
          if (event.dataTransfer !== undefined && event.dataTransfer !== null) {
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData('text/plain', idea.id)
          }
          props.onDragStart(idea)
        },
        onDragOver: (event) => {
          if (!editable) return
          event.preventDefault()
          const rect = event.currentTarget.getBoundingClientRect()
          props.onDragOver(idea, event.clientY > rect.top + rect.height / 2)
        },
        onDrop: (event) => {
          event.preventDefault()
          props.onDrop()
        },
        onDragEnd: () => { props.onDragEnd() },
      },
      h('div', { className: 'dsq-row' },
        editable
          ? h('button', {
            type: 'button',
            className: 'dsq-handle',
            title: t('panel.reorderHint'),
            'aria-label': t('panel.reorder'),
            onKeyDown: (event) => {
              if (event.key === 'ArrowUp') {
                event.preventDefault()
                props.onNudge(idea, 'up')
              }
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                props.onNudge(idea, 'down')
              }
            },
          }, '⠿')
          : h('span', { className: 'dsq-handle-space', 'aria-hidden': 'true' }),
        h('button', {
          type: 'button',
          className: 'dsq-pin',
          'data-on': idea.pinned ? 'true' : 'false',
          title: idea.pinned ? t('panel.pinOn') : t('panel.pinOff'),
          'aria-label': idea.pinned ? t('panel.pinOn') : t('panel.pinOff'),
          'aria-pressed': idea.pinned ? 'true' : 'false',
          onClick: () => { onPin(idea) },
        }, idea.pinned ? '★' : '☆'),
        h('div', { className: 'dsq-text' },
          idea.text,
          h('div', { className: 'dsq-meta' },
            h('span', { className: 'dsq-chip', 'data-status': status }, statusLabel),
            idea.source === 'agent' ? h('span', null, t('panel.byAgent')) : null,
            idea.claimedFrom !== null && idea.claimedFrom !== undefined
              ? h('span', { className: 'dsq-chip' }, t('panel.claimedFrom'))
              : null,
            idea.paused === true ? h('span', { className: 'dsq-chip', 'data-held': 'true' }, t('panel.heldPaused')) : null,
            idea.notBefore !== null
              ? h('span', { className: 'dsq-chip', 'data-held': 'true' }, format(t('panel.heldUntil'), { time: shortTime(idea.notBefore) }))
              : null,
            idea.waitForGoal === true ? h('span', { className: 'dsq-chip', 'data-held': 'true' }, t('panel.heldGoal')) : null)),
        h('div', { className: 'dsq-actions' },
          editable
            ? h('button', {
              type: 'button',
              className: 'dsq-icon',
              title: t('panel.edit'),
              'aria-label': t('panel.edit'),
              disabled: busy,
              onClick: beginEdit,
            }, '✎')
            : null,
          status !== 'done' && status !== 'active'
            ? h('button', {
              type: 'button',
              className: 'dsq-icon',
              title: t('panel.start'),
              'aria-label': t('panel.start'),
              disabled: busy,
              onClick: () => { onStart(idea) },
            }, '▶')
            : null,
          status !== 'done' && status !== 'active'
            ? h('button', {
              type: 'button',
              className: 'dsq-icon',
              'data-op': 'run-new',
              title: t('panel.runNewHint'),
              'aria-label': t('panel.runNew'),
              disabled: busy,
              onClick: () => { onRunNew(idea) },
            }, '↗')
            : null,
          status === 'done'
            ? h('button', {
              type: 'button',
              className: 'dsq-icon',
              title: t('panel.reopen'),
              'aria-label': t('panel.reopen'),
              disabled: busy,
              onClick: () => { onReopen(idea) },
            }, '↺')
            : h('button', {
              type: 'button',
              className: 'dsq-icon',
              title: t('panel.markDone'),
              'aria-label': t('panel.markDone'),
              disabled: busy,
              onClick: () => { onDone(idea) },
            }, '✓'),
          h('button', {
            type: 'button',
            className: 'dsq-icon',
            title: t('panel.remove'),
            'aria-label': t('panel.remove'),
            disabled: busy,
            onClick: () => { onRemove(idea) },
          }, '✕'))))
    }

    /**
     * Render the handoff brief as the document the new session starts from.
     * @param brief - the Host projection.
     * @param t - locale face.
     * @returns the markdown text.
     */
    function composeHandoff(brief, t) {
      const lines = [t('handoff.title'), '', t('handoff.context')]
      if (typeof brief?.cwd === 'string' && brief.cwd !== '') lines.push(format(t('handoff.cwd'), { path: brief.cwd }))
      if (typeof brief?.title === 'string' && brief.title !== '') lines.push(format(t('handoff.previous'), { title: brief.title }))
      if (brief?.goal !== null && brief?.goal !== undefined && typeof brief.goal.objective === 'string') {
        lines.push(format(t('handoff.goal'), { objective: brief.goal.objective, phase: brief.goal.phase }))
      }
      const prompts = Array.isArray(brief?.prompts) ? brief.prompts : []
      if (prompts.length > 0) {
        lines.push('', t('handoff.asks'))
        prompts.forEach((prompt, index) => { lines.push(`${index + 1}. ${String(prompt).replace(/\s+/g, ' ')}`) })
      }
      const files = Array.isArray(brief?.files) ? brief.files : []
      if (files.length > 0) {
        lines.push('', t('handoff.files'))
        for (const file of files) lines.push(`- ${file.path}`)
      }
      if (typeof brief?.lastReply === 'string' && brief.lastReply !== '') {
        lines.push('', t('handoff.lastReply'), brief.lastReply.trim())
      }
      lines.push('', t('handoff.ideas'))
      const ideas = Array.isArray(brief?.ideas) ? brief.ideas : []
      if (ideas.length === 0) {
        lines.push(t('handoff.noIdeas'))
      } else {
        ideas.forEach((idea, index) => {
          const gates = []
          if (idea.paused === true) gates.push(t('panel.heldPaused'))
          if (idea.notBefore !== null && idea.notBefore !== undefined) {
            gates.push(format(t('panel.heldUntil'), { time: shortTime(idea.notBefore) }))
          }
          if (idea.waitForGoal === true) gates.push(t('panel.heldGoal'))
          lines.push(`${index + 1}. [ ] ${idea.text}${gates.length === 0 ? '' : ` (${gates.join(', ')})`}`)
        })
      }
      lines.push('', t('handoff.next'), t('handoff.nextBody'))
      return lines.join('\n')
    }

    /**
     * Compose the draft a new conversation starts from when one idea is sent
     * there: the idea itself plus a short provenance note. The new chat gets
     * the idea, not the previous conversation's context, which is the point of
     * moving it out.
     * @param idea - the queued idea.
     * @param brief - the Host projection that names the workspace and session.
     * @param t - locale face.
     * @returns the draft text.
     */
    function composeNewChat(idea, brief, t) {
      const lines = [String(idea.text ?? '').trim()]
      const meta = []
      if (typeof brief?.title === 'string' && brief.title !== '') meta.push(format(t('handoff.previous'), { title: brief.title }))
      if (typeof brief?.cwd === 'string' && brief.cwd !== '') meta.push(format(t('handoff.cwd'), { path: brief.cwd }))
      if (meta.length > 0) lines.push('', ...meta)
      lines.push(t('runNew.moved'))
      return lines.join('\n')
    }

    /** Stable no-op stand-in when the owner passes no Session list hook. */
    function useNoSessions() { return undefined }

    /** Gate badges of one idea, shared by the session rows and the project rows. */
    function GateChips({ idea, t }) {
      return h(React.Fragment, null,
        idea.paused === true ? h('span', { className: 'dsq-chip', 'data-held': 'true' }, t('panel.heldPaused')) : null,
        idea.notBefore !== null && idea.notBefore !== undefined
          ? h('span', { className: 'dsq-chip', 'data-held': 'true' }, format(t('panel.heldUntil'), { time: shortTime(idea.notBefore) }))
          : null,
        idea.waitForGoal === true ? h('span', { className: 'dsq-chip', 'data-held': 'true' }, t('panel.heldGoal')) : null)
    }

    /**
     * One session's group inside the project section.
     * @param props - group, locale face, title hook, and claim callback.
     * @returns the group.
     */
    function ProjectGroup({ group, t, useSessions, busy, onClaim }) {
      const title = useSessions((state) => state?.byId?.[group.sessionId]?.displayTitle)
      return h('div', { className: 'dsq-group' },
        h('div', { className: 'dsq-group-head', title: group.sessionId },
          title === undefined || title === null || title === '' ? group.sessionId.slice(0, 12) : title),
        group.ideas.map((idea) => h('div', { key: idea.id, className: 'dsq-project-row', 'data-project-idea': idea.id },
          h('div', { className: 'dsq-text' },
            idea.text,
            h('div', { className: 'dsq-meta' }, h(GateChips, { idea, t }))),
          h('button', {
            type: 'button',
            className: 'dsq-btn',
            'data-size': 'sm',
            disabled: busy,
            onClick: () => { onClaim(idea) },
          }, t('panel.claim')))))
    }

    /**
     * Queued ideas of the other sessions in this project, with one-click claims.
     * @param props - project projection, locale face, title hook, and claim callbacks.
     * @returns the section, or nothing when the projection has no ideas.
     */
    function ProjectSection({ project, t, useSessions, busy, open, onToggle, onClaim, onClaimAll }) {
      if (project === null || project === undefined || project.available !== true) return null
      if ((project.total ?? 0) === 0) return null
      return h('div', { className: 'dsq-project' },
        h('button', {
          type: 'button',
          className: 'dsq-project-head',
          'aria-expanded': open ? 'true' : 'false',
          title: t('panel.toggleProject'),
          onClick: onToggle,
        },
        h('span', { className: 'dsq-caret' }, open ? '▾' : '▸'),
        h('span', null, t('panel.project')),
        h('span', { className: 'dsq-sub' }, format(t('panel.projectTotal'), { n: project.total }))),
        open
          ? h('div', { className: 'dsq-project-body' },
            project.groups.map((group) => h(ProjectGroup, {
              key: group.sessionId,
              group,
              t,
              useSessions,
              busy,
              onClaim: (idea) => { onClaim([idea.id]) },
            })),
            project.truncated === true
              ? h('div', { className: 'dsq-group-head' }, t('panel.projectMore').replace('{n}', ''))
              : null,
            h('div', { className: 'dsq-project-foot' },
              h('button', {
                type: 'button',
                className: 'dsq-btn',
                'data-size': 'sm',
                'data-variant': 'primary',
                disabled: busy,
                onClick: onClaimAll,
              }, t('panel.claimAll'))))
          : null)
    }

    /**
     * The floating queue panel.
     * @param props - session id, store, locale face, and close callback.
     * @returns the panel.
     */
    function IdeasPanel({ sessionId, store, t, onClose, useSessions }) {
      const snapshot = useQueue(store)
      const [draft, setDraft] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const busyRef = React.useRef(false)
      const closeRef = React.useRef(onClose)
      const [dragId, setDragId] = React.useState(null)
      const [dropTarget, setDropTarget] = React.useState(null)
      // null keeps the automatic rule: open while this session has nothing yet.
      const [projectOpen, setProjectOpen] = React.useState(null)
      closeRef.current = onClose
      const data = snapshot.data
      const ideas = data === null ? [] : data.ideas
      const settings = data === null ? null : data.settings
      const chain = data === null ? null : data.chain
      const project = data === null ? null : data.project
      const openCount = ideas.filter((idea) => idea.status !== 'done').length
      const queued = ideas.filter((idea) => idea.status === 'queued').length

      React.useEffect(() => {
        const onKey = (event) => { if (event.key === 'Escape') closeRef.current() }
        document.addEventListener('keydown', onKey)
        void store.refresh()
        return () => { document.removeEventListener('keydown', onKey) }
      }, [store])

      /** Run one mutation behind a synchronous single-flight fence. */
      const run = async (operation) => {
        if (busyRef.current) return undefined
        busyRef.current = true
        setBusy(true)
        try {
          return await operation()
        } catch (error) {
          store.notice(error instanceof Error ? error.message : String(error))
          return undefined
        } finally {
          busyRef.current = false
          setBusy(false)
        }
      }

      /** Turn a refused start into one sentence naming the gate that holds it. */
      const refusalText = (outcome) => {
        if (outcome === null || outcome === undefined) return t('reason.queue-failed')
        if (outcome.reason === 'held') {
          if (outcome.hold?.paused === true) return t('reason.heldPaused')
          if (typeof outcome.hold?.notBefore === 'number') {
            return format(t('reason.heldUntil'), { time: shortTime(outcome.hold.notBefore) })
          }
          if (outcome.hold?.waitForGoal === true) return t('reason.heldGoal')
          if (typeof outcome.heldCount === 'number') return format(t('reason.allHeld'), { n: outcome.heldCount })
          return t('reason.held')
        }
        return t(`reason.${outcome.reason}`)
      }

      /** Drop the dragged idea where the hovered row points. */
      const dropIdea = () => {
        const moving = dragId
        const target = dropTarget
        setDragId(null)
        setDropTarget(null)
        if (moving === null || target === null) return
        const list = ideas.slice()
        const from = list.findIndex((idea) => idea.id === moving)
        if (from === -1) return
        const [item] = list.splice(from, 1)
        let to = list.findIndex((idea) => idea.id === target.id)
        if (to === -1) to = list.length
        else if (target.after) to += 1
        list.splice(to, 0, item)
        const index = list.findIndex((idea) => idea.id === moving)
        if (index === from) return
        void run(() => store.mutate('move', { id: moving, index }))
      }

      /**
       * Open a fresh conversation with the handoff document prefilled and this
       * queue moved over. The new Session is created by the Workspace face, so
       * its identity is known before the handoff is claimed into it.
       */
      const handoff = () => { void run(async () => {
        const face = workspaceFace()
        if (face === null || typeof face.connectWorkspace !== 'function') {
          store.notice(t('panel.handoffUnavailable'))
          return
        }
        const brief = await store.request('handoff', {})
        const workspaceId = brief?.workspaceId
        if (typeof workspaceId !== 'string' || workspaceId === '') {
          store.notice(t('panel.handoffUnavailable'))
          return
        }
        const text = composeHandoff(brief, t)
        const target = await face.connectWorkspace(workspaceId)
        const moving = ideas.filter((idea) => idea.status === 'queued').map((idea) => idea.id)
        if (moving.length > 0) await store.request('claim', { sessionId: String(target), ids: moving })
        face.startSession(workspaceId, { prompt: text, whenDraftExists: 'replace' })
      }) }

      /**
       * Send one queued idea to a fresh conversation: a blank Session opens in
       * this workspace with the idea sitting in the composer, and the idea
       * moves into that Session's queue, so the old conversation keeps neither
       * the work nor the context it would have spent on it.
       */
      const runNew = (idea) => { void run(async () => {
        const face = workspaceFace()
        if (face === null || typeof face.connectWorkspace !== 'function') {
          store.notice(t('panel.handoffUnavailable'))
          return
        }
        const brief = await store.request('handoff', {})
        const workspaceId = brief?.workspaceId
        if (typeof workspaceId !== 'string' || workspaceId === '') {
          store.notice(t('panel.handoffUnavailable'))
          return
        }
        const text = composeNewChat(idea, brief, t)
        const target = await face.connectWorkspace(workspaceId)
        await store.request('claim', { sessionId: String(target), ids: [idea.id] })
        face.startSession(workspaceId, { prompt: text, whenDraftExists: 'replace' })
        store.notice(format(t('panel.runNewOpened'), { text: idea.text.slice(0, 40) }))
      }) }

      /** Move ideas from other sessions of this project into this queue. */
      const claim = (ids) => { void run(async () => {
        setProjectOpen(true)
        const result = await store.mutate('claim', ids.length === 1 ? { id: ids[0] } : { ids })
        const moved = Array.isArray(result?.claimed) ? result.claimed.length : 0
        const skipped = Array.isArray(result?.skipped) ? result.skipped.length : 0
        if (moved === 0) store.notice(t('panel.claimNone'))
        else if (skipped > 0) store.notice(format(t('panel.claimedSkipped'), { moved, skipped }))
        else store.notice(format(t('panel.claimed'), { n: moved }))
      }) }

      /** Move one idea by one slot, for the keyboard and touch paths. */
      const nudge = (idea, direction) => {
        void run(() => store.mutate('move', { id: idea.id, direction }))
      }

      const add = () => {
        const text = draft.trim()
        if (text === '' || busy) return
        void run(async () => {
          await store.mutate('add', { text })
          setDraft('')
        })
      }

      const start = (idea) => { void run(async () => {
        const result = await store.mutate('start', { id: idea.id })
        const outcome = result?.outcome
        if (outcome?.started === true) store.notice(format(t('panel.started'), { text: idea.text.slice(0, 40) }))
        else store.notice(refusalText(outcome))
      }) }

      const toggleAuto = () => {
        if (settings === null) return
        void run(() => store.mutate('settings', { autoRun: !settings.autoRun }))
      }

      const blocked = chain?.blocked
      const banner = snapshot.error !== null && snapshot.error !== undefined && data !== null
      return h('div', {
        className: 'dsq-panel',
        role: 'dialog',
        'aria-label': t('panel.title'),
        'data-idea-queue-panel': sessionId,
      },
      h('style', null, STYLES),
      h('div', { className: 'dsq-head' },
        h('span', { className: 'dsq-title' }, t('panel.title')),
        h('span', { className: 'dsq-sub' }, openCount === 0 ? t('panel.countNone') : format(t('panel.count'), { n: openCount })),
        h('span', { className: 'dsq-grow' }),
        h('button', {
          type: 'button', className: 'dsq-icon', 'aria-label': t('panel.close'), title: t('panel.close'),
          onClick: onClose,
        }, '✕')),
      h('div', { className: 'dsq-switch' },
        h('span', { className: 'dsq-switch-label', onClick: toggleAuto }, t('panel.autoRun')),
        h('button', {
          type: 'button',
          className: 'dsq-toggle',
          role: 'switch',
          'aria-checked': settings?.autoRun === true ? 'true' : 'false',
          'aria-label': t('panel.autoRun'),
          title: t('panel.autoRunHint'),
          disabled: settings === null || busy,
          onClick: toggleAuto,
        }, h('span', null)),
        h('span', { className: 'dsq-state' }, settings?.autoRun === true ? t('panel.on') : t('panel.off')),
        h('span', { className: 'dsq-grow' }),
        chain === null ? null : h('span', { className: 'dsq-hint' }, format(t('panel.chain'), { count: chain.count, max: settings.maxChain }))),
      data !== null && settings?.autoRun === true && blocked !== null && blocked !== undefined
        ? h('div', {
          className: 'dsq-banner',
          'data-tone': blocked === 'error' ? 'error' : 'warn',
          role: 'status',
        }, t(`panel.blocked.${blocked}`))
        : null,
      snapshot.notice !== null && snapshot.notice !== undefined
        ? h('div', {
          className: 'dsq-banner',
          role: 'status',
          onClick: () => { store.notice(null) },
        }, snapshot.notice.text)
        : null,
      h('div', { className: 'dsq-add' },
        h('textarea', {
          className: 'dsq-input',
          rows: 1,
          value: draft,
          placeholder: t('panel.placeholder'),
          'aria-label': t('panel.placeholder'),
          disabled: data === null,
          onChange: (event) => { setDraft(event.target.value) },
          onKeyDown: (event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              add()
            }
          },
        }),
        h('button', {
          type: 'button',
          className: 'dsq-btn',
          'data-variant': 'primary',
          disabled: draft.trim() === '' || busy || data === null,
          onClick: add,
        }, t('panel.add'))),
      h('div', { className: 'dsq-scroll' },
        snapshot.status === 'loading' && data === null
          ? h('div', { className: 'dsq-empty' }, t('panel.loading'))
          : snapshot.status === 'error' && data === null
            ? h('div', { className: 'dsq-empty' },
              h('div', { className: 'dsq-err' }, format(t('panel.error'), { message: snapshot.error ?? '' })),
              h('button', {
                type: 'button', className: 'dsq-btn', style: { marginTop: '8px' },
                onClick: () => { void store.refresh() },
              }, t('panel.retry')))
            : ideas.length === 0 && (project === null || (project.total ?? 0) === 0)
              ? h('div', { className: 'dsq-empty' }, t('panel.empty'))
              : h('ul', { className: 'dsq-list' },
              ideas.map((idea) => h(IdeaRow, {
                key: idea.id,
                idea,
                t,
                busy,
                dragging: dragId === idea.id,
                drop: dropTarget !== null && dropTarget.id === idea.id ? (dropTarget.after ? 'after' : 'before') : null,
                onDragStart: (target) => { setDragId(target.id); setDropTarget(null) },
                onDragOver: (target, after) => {
                  if (dragId === null || target.id === dragId) return
                  setDropTarget((current) => (current !== null && current.id === target.id && current.after === after
                    ? current
                    : { id: target.id, after }))
                },
                onDrop: dropIdea,
                onDragEnd: () => { setDragId(null); setDropTarget(null) },
                onNudge: nudge,
                onPin: (target) => { void run(() => store.mutate('update', { id: target.id, pinned: !target.pinned })) },
                onStart: start,
                onRunNew: runNew,
                onDone: (target) => { void run(() => store.mutate('update', { id: target.id, status: 'done' })) },
                onReopen: (target) => { void run(() => store.mutate('update', { id: target.id, status: 'queued' })) },
                onRemove: (target) => { void run(() => store.mutate('remove', { id: target.id })) },
                onSave: (target, patch) => run(() => store.mutate('update', { id: target.id, ...patch }))
                  .then((result) => result !== undefined),
              }))),
        h(ProjectSection, {
          project: project ?? null,
          t,
          useSessions,
          busy,
          open: projectOpen === null ? (ideas.length === 0 && (project?.total ?? 0) > 0) : projectOpen,
          onToggle: () => {
            setProjectOpen(!(projectOpen === null ? (ideas.length === 0 && (project?.total ?? 0) > 0) : projectOpen))
          },
          onClaim: claim,
          onClaimAll: () => {
            const ids = (project?.groups ?? []).flatMap((group) => group.ideas.map((idea) => idea.id))
            if (ids.length > 0) claim(ids)
          },
        })),
      h('div', { className: 'dsq-foot' },
        banner ? h('span', { className: 'dsq-err' }, snapshot.error) : null,
        h('button', {
          type: 'button',
          className: 'dsq-btn',
          'data-size': 'sm',
          title: t('panel.handoffHint'),
          disabled: busy || data === null,
          onClick: handoff,
        }, t('panel.handoff')),
        h('span', { className: 'dsq-grow' }),
        ideas.some((idea) => idea.status === 'done')
          ? h('button', {
            type: 'button', className: 'dsq-btn', disabled: busy,
            onClick: () => { void run(() => store.mutate('clearDone', {})) },
          }, t('panel.clearDone'))
          : null,
        h('button', {
          type: 'button',
          className: 'dsq-btn',
          disabled: busy || queued === 0 || data === null,
          onClick: () => { void run(async () => {
            const result = await store.mutate('start', {})
            const outcome = result?.outcome
            if (outcome?.started === true) {
              store.notice(format(t('panel.started'), { text: String(outcome.idea?.text ?? '').slice(0, 40) }))
            } else {
              store.notice(refusalText(outcome))
            }
          }) },
        }, t('panel.startNext'))))
    }

    // -----------------------------------------------------------------
    // Header entry
    // -----------------------------------------------------------------

    /**
     * The Session header entry: a bulb with the queued count, and the panel it opens.
     * @param props - Session id, locale face.
     * @returns the entry and, while open, the portaled panel.
     */
    function IdeasEntry(props) {
      const sessionId = props.sessionId
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const store = storeFor(sessionId)
      const snapshot = useQueue(store)
      const [open, setOpen] = React.useState(false)
      const data = snapshot.data
      const openCount = data === null ? 0 : data.ideas.filter((idea) => idea.status !== 'done').length
      const tooltip = openCount === 0 ? t('entry.tooltip') : `${t('entry.tooltip')} · ${format(t('panel.count'), { n: openCount })}`

      const button = h('button', {
        type: 'button',
        className: 'dsq-entry',
        'data-idea-queue-entry': sessionId,
        'data-open': open ? 'true' : 'false',
        'aria-pressed': open ? 'true' : 'false',
        'aria-expanded': open ? 'true' : 'false',
        'aria-label': tooltip,
        title: tooltip,
        onClick: () => setOpen((current) => !current),
      },
      h(BulbIcon),
      openCount === 0 ? null : h('span', { className: 'dsq-badge' }, openCount > 99 ? '99+' : String(openCount)))

      return h(React.Fragment, null,
        button,
        open && typeof document !== 'undefined'
          ? createPortal(h(IdeasPanel, {
            sessionId,
            store,
            t,
            useSessions: typeof props.useSessions === 'function' ? props.useSessions : useNoSessions,
            onClose: () => setOpen(false),
          }), document.body)
          : null)
    }

    /** Lazily resolved Workspace face, so a late service cannot strand the plugin. */
    let workspaceFace = () => null

    // -----------------------------------------------------------------
    // Plugin
    // -----------------------------------------------------------------

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        workspaceFace = () => {
          try {
            return ctx.get?.('uiWorkspace') ?? null
          } catch {
            return null
          }
        }
        ctx.effect(() => ctx.locale.register(NS, 'zh', zh), 'idea-queue: zh copy')
        ctx.effect(() => ctx.locale.register(NS, 'en', en), 'idea-queue: en copy')
        // Other shipped locales read English until a translation exists.
        for (const other of ['de', 'es', 'fr', 'ja', 'pt', 'ru']) {
          ctx.effect(() => ctx.locale.register(NS, other, en), `idea-queue: ${other} copy`)
        }

        const t = ctx.locale.bind(NS)
        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'idea-queue',
          order: 12,
          label: () => t('entry.label'),
          locale: NS,
        }, IdeasEntry))
      },
    }
  },
})
