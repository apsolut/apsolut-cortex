/**
 * Centralized configuration for apsolut-cortex.
 * All thresholds are configurable via environment variables with sensible defaults.
 */

function envNum(key: string, fallback: number): number {
  const val = process.env[key];
  if (val === undefined) return fallback;
  const parsed = Number(val);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function envStr(key: string, fallback: string): string {
  const val = process.env[key]?.trim();
  return val ? val : fallback;
}

// ── Compression providers ───────────────────────────────────────────────────

/**
 * Anthropic model used for session compression.
 *
 * Overridable for the same reason the Ollama model always was: a hardcoded
 * model id is a time bomb. When the id is retired, compression starts failing
 * on every machine with no way to point it somewhere else short of a release.
 */
/**
 * Key for compression calls. The cortex-specific name comes first because
 * Claude Code reads ANTHROPIC_API_KEY too, and once approved bills the whole
 * session to it instead of the user's subscription.
 *
 * An op:// value is a 1Password reference nobody resolved, not a key.
 */
export function anthropicKey(): string | undefined {
  return [process.env.APSOLUT_CORTEX_ANTHROPIC_API_KEY, process.env.ANTHROPIC_API_KEY]
    .map((v) => v?.trim())
    .find((v) => v && !v.startsWith("op://"));
}

export const CORTEX_ANTHROPIC_MODEL = envStr(
  "APSOLUT_CORTEX_ANTHROPIC_MODEL",
  "claude-haiku-4-5-20251001"
);

/** Ollama model for the local fallback. */
export const CORTEX_OLLAMA_MODEL = envStr(
  "APSOLUT_CORTEX_OLLAMA_MODEL",
  "qwen2.5-coder:7b"
);

// ── Duplicate Detection ─────────────────────────────────────────────────────

/** Cosine similarity threshold for dedup (0-1). Higher = stricter matching. */
export const CORTEX_DUPLICATE_THRESHOLD = envNum("APSOLUT_CORTEX_DUPLICATE_THRESHOLD", 0.92);

/**
 * Similarity at which an older memory is considered for replacement by a new
 * one. Low on purpose: it only picks what gets judged, and real replacements
 * ("jest" / "we switched to vitest") score as low as 0.4.
 */
export const CORTEX_RELATED_THRESHOLD = envNum("APSOLUT_CORTEX_RELATED_THRESHOLD", 0.35);

// ── Memory Decay ────────────────────────────────────────────────────────────

/** Days before unused memories start decaying. */
export const CORTEX_DECAY_DAYS = envNum("APSOLUT_CORTEX_DECAY_DAYS", 7);

/** Weekly decay multiplier for "observed" trust memories. */
export const CORTEX_DECAY_OBSERVED = envNum("APSOLUT_CORTEX_DECAY_OBSERVED", 0.95);

/** Weekly decay multiplier for "validated" trust memories. */
export const CORTEX_DECAY_VALIDATED = envNum("APSOLUT_CORTEX_DECAY_VALIDATED", 0.98);

/** Weight below which memories can be pruned. */
export const CORTEX_PRUNE_WEIGHT = envNum("APSOLUT_CORTEX_PRUNE_WEIGHT", 0.1);

// ── Search & Ranking ────────────────────────────────────────────────────────

/** RRF (Reciprocal Rank Fusion) constant. Higher = more weight to lower ranks. */
export const CORTEX_RRF_K = envNum("APSOLUT_CORTEX_RRF_K", 60);

/** MMR lambda (0-1). Higher = prefer relevance over diversity. */
export const CORTEX_MMR_LAMBDA = envNum("APSOLUT_CORTEX_MMR_LAMBDA", 0.9);

/** Max search results returned to caller. */
export const CORTEX_SEARCH_LIMIT_MAX = envNum("APSOLUT_CORTEX_SEARCH_LIMIT_MAX", 10);

/** Overfetch multiplier — fetch limit×N candidates for RRF/MMR to filter. */
export const CORTEX_SEARCH_MULTIPLIER = envNum("APSOLUT_CORTEX_SEARCH_MULTIPLIER", 2);

// ── Weight Updates ──────────────────────────────────────────────────────────

/** EMA alpha for weight updates (0-1). Higher = recent ratings matter more. */
export const CORTEX_WEIGHT_ALPHA = envNum("APSOLUT_CORTEX_WEIGHT_ALPHA", 0.3);

/** Weight threshold for trust promotion to "validated". */
export const CORTEX_PROMOTE_WEIGHT = envNum("APSOLUT_CORTEX_PROMOTE_WEIGHT", 1.4);

/** used_count threshold for trust promotion to "validated". */
export const CORTEX_PROMOTE_USES = envNum("APSOLUT_CORTEX_PROMOTE_USES", 3);

/** Weight bump added when a duplicate memory is detected. */
export const CORTEX_BUMP_BOOST = envNum("APSOLUT_CORTEX_BUMP_BOOST", 0.1);

/** Maximum weight a memory can reach. */
export const CORTEX_WEIGHT_CAP = envNum("APSOLUT_CORTEX_WEIGHT_CAP", 3.0);

// ── Memory Creation ─────────────────────────────────────────────────────────

/** Initial weight for correction-type memories. */
export const CORTEX_CORRECTION_WEIGHT = envNum("APSOLUT_CORTEX_CORRECTION_WEIGHT", 1.5);

/** Initial weight for manually stored memories. */
export const CORTEX_MANUAL_WEIGHT = envNum("APSOLUT_CORTEX_MANUAL_WEIGHT", 1.2);

// ── Raw message retention (M4) ──────────────────────────────────────────────

/**
 * Days to keep rows in raw_messages before cleanup, enforced on SessionEnd.
 *
 * Rows covered by the source range of a `proven` or `canonical` memory are
 * exempt — those are the memories the user promoted by hand, and they are
 * already exempt from decay and pruning, so their verbatim source outlives
 * the window too. Everything else goes at the cutoff.
 *
 * (This used to describe an `is_pinned` scheme and promise that "until M8,
 * all rows are retained regardless of this value". No `is_pinned` column was
 * ever added, and the purge deleted unconditionally by age.)
 */
export const CORTEX_RAW_RETENTION_DAYS = envNum("APSOLUT_CORTEX_RAW_RETENTION_DAYS", 90);

// ── Observation recovery ────────────────────────────────────────────────────

/**
 * How many stale observations one session end carries into compression.
 *
 * Bounded because the batch becomes a single provider prompt. Raise it to
 * drain a large backlog faster — a project that ran for a while without a
 * compression provider can accumulate hundreds, and at the default that is
 * one session end per fifty.
 */
export const CORTEX_UNPROCESSED_BATCH = envNum("APSOLUT_CORTEX_UNPROCESSED_BATCH", 50);

// ── Recall payload budget ───────────────────────────────────────────────────

/**
 * Token ceiling for a single `memory_recall` response. A source range spans a
 * whole compression window (CORTEX_OBSERVE_THRESHOLD, 30k tokens by default),
 * so an uncapped recall could hand back more than the conversation it came
 * from. Paged: the response carries the offset to continue from.
 */
export const CORTEX_RECALL_TOKEN_BUDGET = envNum("APSOLUT_CORTEX_RECALL_TOKEN_BUDGET", 4000);

// ── In-session compression (M6) ─────────────────────────────────────────────

/**
 * Token budget of *uncompressed* transcript (since the last compression
 * cursor) that triggers a background compression run via PostToolUse.
 * Below this, observations stay in the buffer; at this point, a detached
 * worker is spawned (single-flight per session).
 */
export const CORTEX_OBSERVE_THRESHOLD = envNum("APSOLUT_CORTEX_OBSERVE_THRESHOLD", 30000);

/**
 * If uncompressed tokens cross `CORTEX_OBSERVE_THRESHOLD * this` before
 * the async worker completes, fall back to synchronous compression in
 * the PostToolUse hook itself. Safety net against losing observations
 * to Claude Code's own compaction.
 */
export const CORTEX_OBSERVE_BLOCK_MULT = envNum("APSOLUT_CORTEX_OBSERVE_BLOCK_MULT", 1.2);

/**
 * When the compressed memory log for a session exceeds this many tokens,
 * trigger the reflector layer to re-summarize into denser reflections.
 * Two-tier compression. Conservative for v1 — reflector runs on
 * SessionEnd only.
 */
export const CORTEX_REFLECT_THRESHOLD = envNum("APSOLUT_CORTEX_REFLECT_THRESHOLD", 40000);

// ── Tracked Config Files ────────────────────────────────────────────────────

export const TRACKED_FILES = [
  // Package managers & language configs
  "package.json", "tsconfig.json", "tsconfig.base.json",
  ".env", ".env.local",
  "cargo.toml", "pyproject.toml", "go.mod",
  "composer.json", "Gemfile",
  "bun.lock", "bunfig.toml",
  "deno.json", "deno.jsonc",

  // Build tools
  "vite.config.ts", "vite.config.js", "vite.config.mjs",
  "webpack.config.js", "webpack.config.ts",
  "next.config.js", "next.config.ts", "next.config.mjs",

  // Linting & formatting
  ".eslintrc.json", ".eslintrc.js",
  "eslint.config.js", "eslint.config.mjs",
  ".prettierrc", ".prettierrc.json",
  "biome.json", "biome.jsonc",

  // CSS & UI
  "tailwind.config.js", "tailwind.config.ts",

  // Database
  "drizzle.config.ts", "drizzle.config.js",

  // Containers & orchestration
  "docker-compose.yml", "docker-compose.yaml", "Dockerfile",

  // Monorepo tools
  "turbo.json", "nx.json", "lerna.json",

  // Build scripts
  "Makefile", "justfile",
];

/**
 * Weight a memory must exceed to be injected, at session start or per prompt.
 * Memories start at 1.0 and lose 5% per unused week, so an unrated one stays
 * eligible for about 14 weeks; two "useless" ratings drop it immediately.
 */
export const CORTEX_INJECT_MIN_WEIGHT = envNum("APSOLUT_CORTEX_INJECT_MIN_WEIGHT", 0.5);
