# Idea queue

A per-session queue of ideas, half-formed thoughts, and next-step tasks, kept
beside the conversation. When a turn finishes, the plugin can hand the next
queued idea to the agent as a new turn, so a thought you wrote down while
working is not lost to the next distraction.

## Install

```bash
dsh plugin add dsh-idea-queue
```

Requires dsh `^0.2.2-rc.5` (0.2.2 and 0.2.3-alpha both work). After installing,
refresh the window; the bulb appears in the session header.

## Where it appears

- **A bulb in the session header**, with the number of open ideas. Click it to
  open the panel; click again, or press Escape, to close it.
- **A floating panel** on the right edge: the queue, the input box, and the
  auto-continue switch. It floats above the page and does not change the
  session layout.
- **A project section** under the session queue: the unfinished ideas other
  sessions of the same workspace recorded, each claimable into this session.
- **An `ideas` tool** the model can call with `add`, `list`, `done`, `pin`,
  `start`, and `remove`, so the agent can record follow-up work it discovers.
  `list` also takes `scope: project` to read the workspace backlog.

## Using it

1. Write a task in the box and press Enter. Shift+Enter inserts a new line.
2. Drag a row by its ⠿ handle to reorder, or focus the handle and press ↑ / ↓.
   Dragging an idea to the bottom is the "do this last" move. Starring an idea
   also pulls it in front of the unpinned ones.
3. Press ✎ to edit a queued idea in place (Enter saves, Escape cancels). A
   running or finished idea keeps its text: it records what the agent was
   actually asked to do.
4. Press the triangle to start an idea now, or **Start next** in the footer.
5. Turn on **Auto-continue** when you want the agent to work through the queue
   on its own; the switch shows its state in words beside it.

## Running one idea in a new conversation

A single long-running idea is the usual reason a conversation runs out of
context. Press ↗ on a queued idea to continue it somewhere fresh:

1. A blank session opens in the same workspace.
2. The idea moves into that session's queue, so the old queue does not keep a
   copy that could run twice.
3. The new conversation's composer already holds the idea, plus a two-line note
   naming the previous session and the working directory. Nothing from the old
   conversation's running context is copied, which is the point.

Press Enter there to run it. If you would rather not, delete the idea from the
new queue; nothing is lost from this session except the queue entry you moved.

## Handing off to a new conversation

A long conversation gets expensive to carry. The **Hand off** button in the panel
footer starts a fresh session in the same workspace with a handoff document
already sitting in the composer, and moves this session's unfinished ideas over:

1. The Host assembles the brief: working directory, session title, current
   `goal`, up to four recent requests from you, the last assistant reply, the
   files the previous turn touched, and every queued idea with its gates.
2. The Client opens a blank session in the same workspace and claims the ideas
   into it (a move, so nothing is left behind or run twice).
3. The new session opens with that document as an editable draft — nothing is
   sent until you press Enter, so you can cut what the next conversation does
   not need.

Only human prompts are quoted: the plugin's own automatic continuations are
skipped, so the document stays short. If the session is not in a workspace, the
button says so instead of guessing.

## Deferring an idea that is too early

The ✎ editor carries three gates for a queued idea; none of them hides the
idea, they only make the queue skip it:

| Gate | Meaning |
|---|---|
| **Pause** | Park it. Nothing starts it, manually or automatically, until it is unpaused. |
| **Not before** | A local date and time. The queue ignores the idea until then. |
| **Wait until the current goal completes** | The idea unlocks once the session's `/goal` is completed (or when the session has no goal at all). |

A held idea shows its gates as chips and yields to the ideas after it, so
pausing one thing never stalls the queue. Pressing ▶ on a held idea answers
with the gate that still applies instead of starting it.

Every idea moves through `queued` → `running` → `done`. Each automatic start is
recorded in the transcript with the idea text, so a reloaded session still
shows where that turn came from.

## Rules the continuation follows

- It starts only when the session asked for it: the switch is per session and
  off by default.
- It starts only while the agent is idle and has no queued or steering input of
  its own, so it never jumps ahead of something you typed.
- It skips every idea whose gates are still holding, and spends no chain budget
  on them.
- It runs at most `maxChain` automatic continuations in a row (5 by default); a
  message from you resets that budget.
- It stops and says why when a turn ends in an error, an interruption, or the
  chain limit. Switching auto-continue off and on again, or adding an idea,
  clears the stop.
- If you type while an automatic idea is running, that idea goes back to the
  queue: the session belongs to you again.

## The project backlog

Below the session queue the panel shows **This project**: the queued ideas of
the other sessions in the same workspace, grouped by the session that recorded
them (the group title comes from the session list, falling back to the session
id). It collapses to a one-line header, and opens by itself while this session
still has nothing queued.

- **Claim** moves one idea here; **Claim all** moves the whole backlog.
- A claim is a move, not a copy: the idea leaves the other session, keeps its
  text, pin and gates, and is marked as coming from another session. One idea
  never has two owners, so two sessions can never start it at the same time.
- An idea that is already running in its own session cannot be claimed.
- Paused, timed, and goal-gated ideas are listed; their gates travel with them.
- Archiving a session keeps its ideas, so the backlog outlives the conversation.
- The project section never changes auto-continue, which stays per session: you
  claim what you want, then this session's queue runs it.

## Data

Queues live in `$DSH_HOME/idea-queue/state.json` (one record per session).
Nothing leaves the machine, and disabling the plugin keeps the file. Delete
that file to start over.

## Limitations

- Queues stay per session; the project section aggregates them, so the same
  text recorded in two sessions shows as two entries until one is claimed.
- The project bucket is the DSH workspace. A session whose directory belongs to
  no workspace falls back to the live sessions sharing that directory; a Git
  worktree counted as its own workspace gets its own bucket.
- The panel polls the Host every three seconds while a session header is
  mounted, so a change from another window can take that long to appear.
- Selection is deterministic (pinned first, then queue order); ideas are not
  ranked by relevance to the conversation.
- Gate times are compared against the Host clock; a browser in another time
  zone still shows local times, but the Host decides when a time has passed.
- The goal gate reads the built-in Goal service. In a deployment without it,
  the gate counts as satisfied.
- The continuation prompt is written by the plugin and identifies itself as an
  automatic continuation.
- The handoff document is assembled from the log, not summarized by a model: it
  is faithful and free, but it does not condense what you and the agent decided.
  Edit it in the composer before sending.
- Only queued ideas can be rewritten; re-open a finished one to change it.
