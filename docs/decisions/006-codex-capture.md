# 006 — Codex sessions are saved by a process that outlives the hook

**Status:** accepted
**Date:** 2026-12-24

## Context

Codex could search and store memories, but only when the assistant thought of it.
Its hooks resemble Claude Code's, with three differences that matter:

- `SessionEnd` is stopped after 3 seconds. Compression often takes longer.
- `async` hooks are cancelled when the session ends.
- The session file is documented as "not a stable interface", and it stores
  injected instructions under the user role.

## Decision

`SessionEnd` only writes a note to `~/.apsolut-cortex/pending/` and starts the
normal session-end work as a detached process. That process removes the note once
the session is saved. A note older than two minutes means it was cut off or had
no provider, and the next session start in that project tries again, for up
to 30 days. Waiting sessions are saved one after another, because several at once
lock the database, and the first failure stops the row.

Only `item_completed` events of a known type are read: user messages, Codex's
messages, and commands with the output of failed ones. Codex logs those without
the injected text. Anything unknown is skipped, so a format change means nothing
is saved, not that something wrong is.

`SessionStart` is the same hook Claude Code uses.

## Rejected

- **Compressing after every turn** with `Stop`. Many small model calls, and facts
  taken from half a conversation.
- **Reading `response_item` lines and filtering the injected ones by their first
  words.** A new kind of injected text would end up in memory.

## Consequences

- Users must approve the hooks once in Codex (`/hooks`), and again when they change.
- The compression key has to be in the environment of the process that runs the
  hooks. Interactive Codex uses a shared background server for that, which keeps
  the environment it was started with and ends sessions late. `apsolut-cortex codex`
  therefore passes `--no-daemon`.
- Corrections during a session, and saving before compaction, stay Claude Code only.
