# Changelog

## 0.1.0 — 2026-12-11

First public release.

- Per-session idea queue in a floating panel behind the session-header bulb: add, reorder, pin, edit, gates (pause / not before / wait for the current goal), done, reopen, delete.
- **Auto-continue** hands the next queued idea to an idle agent, for at most `maxChain` turns, only when the agent has no other pending input, and stops on a failed or interrupted turn.
- **Run in a new chat** (↗) moves one queued idea into a fresh conversation in the same workspace with the idea already in the composer, so a long task does not drain this conversation's context.
- **Hand off** opens a fresh conversation with a compact handoff document and moves every unfinished idea over.
- The `ideas` tool lets the model read and write the queue, including the project backlog.
- Queue state lives in `$DSH_HOME/idea-queue/state.json`; the panel API is `POST /idea-queue/api/*`.
- 0.2.2 compatibility: when the runtime passes no request Peer (dsh 0.2.2), the panel API accepts loopback requests that were not forwarded by a proxy; dsh 0.2.3-alpha keeps the owner check.
