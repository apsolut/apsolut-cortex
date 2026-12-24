# 005 — Replaced facts are superseded, not deleted

**Status:** accepted
**Date:** 2026-12-22

## Context

When a fact changed, cortex kept both versions and nothing said which was
current. The eval showed the cost: asked about a changed fact, search ranked the
outdated version first in every case. `memory_contradict` could fix it, but only
by deleting the old memory, and only if Claude noticed.

## Decision

Two columns on `memories`: `valid_to` (NULL means current) and `superseded_by`.
A superseded memory leaves search, injection, dedup and the vault's compiled
pages, but stays in the database. Decay and pruning still apply to it.

Two routes set them:

1. **Claude, in the session.** `memory_store` takes `replaces`, and lists related
   memories after a store so an outdated one can be retired with
   `memory_contradict(id, replaced_by)`. Needs no compression provider.
2. **The compression model, after new memories are stored.** Similarity picks
   candidates, the model picks which are no longer true.

The second route is a guess, so it is boxed in: it can only name facts it was
offered, it cannot retire `proven` or `canonical` memories, any failure retires
nothing and is retried at the next session end, and `apsolut-cortex reinstate` lists what was retired and undoes it.

Wrong is not the same as outdated: a memory that was never true is still deleted,
and `memory_contradict(id, correction)` stores the right one in its place.
Deleting a replacement brings back what it replaced; a replacement that merely
ages out does not.

Since 0.17.0 the model is also asked which new memories only repeat an older one.
Those are superseded by the original, so the same undo applies. It is a separate
request: asked both questions at once, the model linked 119 of 130 replaced facts
correctly in the eval, against 129 with the replacement question alone. A repeat may point at a
`proven` or `canonical` memory, since that one is kept.

Since 0.17.2 a third request follows when something is about to be retired: is it
a task, and which parts are still open? A task with an open part is kept. In ten
runs over the eval, open tasks in three cases were retired 30 of 30 times before
and 0 of 30 after. Clearer wording in the first request was not enough, and asking
for the open parts there made the model miss outdated rules or report true ones.

## Rejected

- **A graph database** (Zep/Graphiti). Two columns give the behaviour we need.
- **Deciding by similarity alone.** "Redis for sessions" and "Redis for queues"
  are close and both true.
- **Ranking newer memories first.** It hides old facts that are still right.

## Consequences

- Two more model calls per compression that stores memories with close neighbours,
  and a third when one of those is about to be retired.
- `SessionEnd` now registers a 60 s timeout. Claude Code's default there is
  documented as 1.5 s, too short for a model call. Existing projects must re-run
  `init`. Timeouts on plugin-provided hooks do not raise that budget, so plugin
  installs need `CLAUDE_CODE_SESSIONEND_HOOKS_TIMEOUT_MS=60000`.
- How well a given model judges replacements is measured by hand with
  `evals/replacements.ts`, because it needs a provider.
