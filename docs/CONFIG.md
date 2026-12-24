# Configuration

> Most people never set any of these. A later release may trim the list.

Authoritative source: [`src/config.ts`](../src/config.ts). Grouped by concern:

**Duplicate detection**
- `APSOLUT_CORTEX_DUPLICATE_THRESHOLD` — `0.92` — cosine similarity floor for dedup at insert time. Similarity only nominates a candidate: the new text is merged only if it adds nothing — no new word, number, negation or opposite. Otherwise both are kept.
- `APSOLUT_CORTEX_RELATED_THRESHOLD` — `0.35` — similarity at which an older memory is considered for replacement by a new one.

**Decay & pruning**
- `APSOLUT_CORTEX_DECAY_DAYS` — `7` — days unused before decay starts, and the length of one decay window. A memory is decayed at most once per window (tracked per row in `memories.last_decay_at`), so decay rate does not depend on how many sessions you run.
- `APSOLUT_CORTEX_DECAY_OBSERVED` — `0.95` — per-window decay multiplier for `observed` trust.
- `APSOLUT_CORTEX_DECAY_VALIDATED` — `0.98` — per-window decay multiplier for `validated` trust.
- `APSOLUT_CORTEX_PRUNE_WEIGHT` — `0.1` — drop threshold (`proven`/`canonical` are never pruned).

**Search & ranking**
- `APSOLUT_CORTEX_RRF_K` — `60` — RRF fusion constant.
- `APSOLUT_CORTEX_MMR_LAMBDA` — `0.9` — relevance vs diversity (0–1). Lower values push down memories that resemble a higher-ranked one, which hides the current version of a fact behind its outdated one.
- `APSOLUT_CORTEX_SEARCH_LIMIT_MAX` — `10` — max results returned to caller.
- `APSOLUT_CORTEX_SEARCH_MULTIPLIER` — `2` — overfetch multiplier before MMR.
- `APSOLUT_CORTEX_RECALL_TOKEN_BUDGET` — `4000` — ceiling on a single `memory_recall` response. Longer source ranges are truncated with an `offset` to resume from.

**Weight updates**
- `APSOLUT_CORTEX_WEIGHT_ALPHA` — `0.3` — EMA alpha. Ratings pull the weight toward 0 (score 0), 0.33 (1), 1.2 (2) or 2.0 (3); scores 2 and 3 never lower it.
- `APSOLUT_CORTEX_PROMOTE_WEIGHT` — `1.4` — weight that triggers promotion to `validated`, from the second rating on.
- `APSOLUT_CORTEX_PROMOTE_USES` — `3` — use count that triggers promotion.
- `APSOLUT_CORTEX_BUMP_BOOST` — `0.1` — weight added on duplicate-detected.
- `APSOLUT_CORTEX_WEIGHT_CAP` — `3.0` — hard ceiling.

**Memory creation**
- `APSOLUT_CORTEX_CORRECTION_WEIGHT` — `1.5` — initial weight for `correction`-category memories.
- `APSOLUT_CORTEX_MANUAL_WEIGHT` — `1.2` — initial weight for explicit `memory_store` calls.

**Range-linked memories (M4)**
- `APSOLUT_CORTEX_RAW_RETENTION_DAYS` — `90` — days to keep `raw_messages` rows. Enforced on `SessionEnd` since 0.14.0: older rows are deleted, except those a `proven` or `canonical` memory was made from. For other memories, `memory_recall` then reports the window as pruned. `<private>…</private>` blocks are stripped before a raw message is stored at all.

**In-session compression (registered by `init`)**
- `APSOLUT_CORTEX_OBSERVE_THRESHOLD` — `30000` — conversation tokens that fire a background compression run from `PostToolUse`.
- `APSOLUT_CORTEX_OBSERVE_BLOCK_MULT` — `1.2` — synchronous compression kicks in at `THRESHOLD × this` (default 36000) as a last-resort safety net.
- `APSOLUT_CORTEX_REFLECT_THRESHOLD` — `40000` — when this session's memories collectively exceed this token count, the reflector layer condenses them into denser meta-memories on `SessionEnd`.

The first two apply to Claude Code only. Codex sessions are compressed when they end.

**Prompt-time injection**
- `APSOLUT_CORTEX_INJECT_MIN_WEIGHT` — `0.5` — weight a memory must exceed to be injected, at session start or per prompt. With default decay, an unrated memory that starts at 1.0 stays eligible for about 14 weeks.
- `CORTEX_PROMPT_INJECT` — `1` — set to `0` to stop `UserPromptSubmit` from adding matching high-weight correction/decision memories to a prompt's context (max 2 per prompt, deduped per session).

**Eval (M1)**
- `APSOLUT_CORTEX_SHADOW` — `false` — when truthy (`true`/`1`/`yes`), `memory_search` runs retrieval but returns nothing to the assistant. Would-be matches go to `~/.apsolut-cortex/logs/shadow.jsonl` instead. Useful for tuning retrieval against a real session without polluting context.

**Observation recovery**
- `APSOLUT_CORTEX_UNPROCESSED_BATCH` — `50` — how many stale observations one `SessionEnd` carries into compression. Bounded because the batch becomes a single provider prompt; raise it to drain a backlog accumulated while no provider was reachable (a project that ran for a while without one can hold hundreds, and at the default that is one session end per fifty).

**Provider keys / endpoints**
- `APSOLUT_CORTEX_ANTHROPIC_API_KEY` — primary compression provider. Without it *and* without a reachable Ollama, no memories are formed — observations accumulate and compress later. **Keep it in 1Password and start with `apsolut-cortex claude` or `apsolut-cortex codex`. For Claude Code you can also set it in `~/.claude/settings.json` under `env` (plain text, never commit it). Not in a shell profile:** hooks inherit the assistant's environment, so a key that works in your terminal can be invisible to them. `apsolut-cortex doctor` checks the shell you run it from.
- `ANTHROPIC_API_KEY` — fallback for the above. Claude Code reads it too, and once approved bills your sessions to it instead of your subscription.
- `APSOLUT_CORTEX_ANTHROPIC_MODEL` — `claude-haiku-4-5-20251001` — compression model for the Anthropic path. Overridable so a retired model id does not break compression with no escape short of a release.
- `APSOLUT_CORTEX_OLLAMA_MODEL` — `qwen2.5-coder:7b` — Ollama model.
- `OLLAMA_HOST` — `http://localhost:11434` — Ollama server URL.
- Full provider matrix lands with M7; see [PROVIDERS.md](PROVIDERS.md).
