/**
 * Eval runner. Scores hybrid retrieval and the grep baseline against
 * golden.jsonl. Used by `apsolut-cortex eval run` and `eval baseline`.
 *
 * Output: per-query results (hit/miss + rank) + aggregate hit rate + MRR
 * for both retrievals, plus the delta (does hybrid earn its complexity?).
 */

import { readFileSync, existsSync, writeFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import type { Client } from "@libsql/client";
import { searchGrep, cosineSimilarity, type Memory } from "../src/db.js";
import { hybridSearch } from "../src/retrieval.js";
import { restatesSameFact } from "../src/dedup.js";
import { CORTEX_DUPLICATE_THRESHOLD, CORTEX_SEARCH_MULTIPLIER } from "../src/config.js";
import { embed } from "../src/embed.js";
import { seedFixtureDb } from "./fixtures/seed.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const GOLDEN_PATH = resolve(__dirname, "golden.jsonl");
const PAIRS_PATH = resolve(__dirname, "pairs.jsonl");
const BASELINE_PATH = resolve(__dirname, "baseline.json");

export interface GoldenEntry {
  id: string;
  /** What the query exercises; see evals/README.md. */
  kind: string;
  query: string;
  expected_patterns?: string[];
  /** Fixture memory keys, resolved to expected_ids at load time. */
  expected_keys?: string[];
  expected_ids?: string[];
  /** For kind "update": the outdated memory the answer must outrank. */
  stale_keys?: string[];
  stale_ids?: string[];
  notes?: string;
}

export interface QueryScore {
  hit: boolean;
  rank: number | null;
  first_match_id: string | null;
  /** Did it do what this kind of query needs? Differs from hit for update/no-answer. */
  pass: boolean;
}

export interface PerQueryResult {
  id: string;
  kind: string;
  query: string;
  hybrid: QueryScore;
  grep: QueryScore;
}

export interface PairsResult {
  total: number;
  vector_only: { lost_facts: number; missed_duplicates: number };
  current: { lost_facts: number; missed_duplicates: number };
  wrong: string[];
}

export interface AggregateResult {
  total: number;
  hybrid: { hits: number; hit_rate: number; mrr: number };
  grep: { hits: number; hit_rate: number; mrr: number };
  delta: { hit_rate: number; mrr: number };
}

export interface EvalResult {
  ran_at: string;
  per_query: PerQueryResult[];
  by_kind: Record<string, { total: number; hybrid: number; grep: number }>;
  pairs: PairsResult;
  aggregate: AggregateResult;
}

const TOP_K = 5;

function readJsonl<T>(path: string): T[] {
  return readFileSync(path, "utf-8")
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as T);
}

function loadGolden(idByKey: Map<string, string>): GoldenEntry[] {
  const toIds = (entry: GoldenEntry, keys: string[] = []) =>
    keys.map((key) => {
      const id = idByKey.get(key);
      if (!id) throw new Error(`[apsolut-cortex] golden ${entry.id}: no fixture memory with key "${key}"`);
      return id;
    });
  const golden = readJsonl<GoldenEntry>(GOLDEN_PATH).map((e) => ({
    ...e,
    kind: e.kind ?? "basic",
    expected_ids: [...(e.expected_ids ?? []), ...toIds(e, e.expected_keys)],
    stale_ids: toIds(e, e.stale_keys),
  }));
  if (golden.length === 0) {
    throw new Error(`[apsolut-cortex] no golden entries found at ${GOLDEN_PATH}`);
  }
  return golden;
}

function matches(memory: Memory, entry: GoldenEntry): boolean {
  if (entry.expected_ids?.includes(memory.id)) return true;
  if (entry.expected_patterns) {
    const haystack = `${memory.content} ${memory.context ?? ""}`.toLowerCase();
    return entry.expected_patterns.some((p) =>
      haystack.includes(p.toLowerCase())
    );
  }
  return false;
}

function scoreResults(
  results: Memory[],
  entry: GoldenEntry
): { hit: boolean; rank: number | null; first_match_id: string | null } {
  for (let i = 0; i < results.length && i < TOP_K; i++) {
    if (matches(results[i], entry)) {
      return { hit: true, rank: i + 1, first_match_id: results[i].id };
    }
  }
  return { hit: false, rank: null, first_match_id: null };
}

/** Same call shape as memory_search: over-fetch, then cut to the limit. */
async function productionSearch(db: Client, projectId: string, query: string): Promise<Memory[]> {
  const { results } = await hybridSearch(db, projectId, query, TOP_K * CORTEX_SEARCH_MULTIPLIER);
  return results.slice(0, TOP_K);
}

/** For replaced facts: is the current version ranked above the old one? */
function prefersCurrent(results: Memory[], entry: GoldenEntry): boolean {
  const current = results.findIndex((m) => entry.expected_ids?.includes(m.id));
  const stale = results.findIndex((m) => entry.stale_ids?.includes(m.id));
  return current >= 0 && (stale < 0 || current < stale);
}

function passes(results: Memory[], entry: GoldenEntry): boolean {
  if (entry.kind === "no-answer") return results.length === 0;
  if (entry.kind === "update" || entry.kind === "replaced") return prefersCurrent(results, entry);
  return scoreResults(results, entry).hit;
}

async function runPairs(): Promise<PairsResult> {
  const pairs = readJsonl<{ same: boolean; a: string; b: string }>(PAIRS_PATH);
  const score = () => ({ lost_facts: 0, missed_duplicates: 0 });
  const result: PairsResult = { total: pairs.length, vector_only: score(), current: score(), wrong: [] };
  for (const p of pairs) {
    const near = cosineSimilarity(await embed(p.a), await embed(p.b)) >= CORTEX_DUPLICATE_THRESHOLD;
    const merged = { vector_only: near, current: near && restatesSameFact(p.a, p.b) };
    for (const key of ["vector_only", "current"] as const) {
      if (merged[key] === p.same) continue;
      result[key][p.same ? "missed_duplicates" : "lost_facts"]++;
      if (key === "current") result.wrong.push(`${p.same ? "missed duplicate" : "lost fact"}: ${p.b}`);
    }
  }
  return result;
}

export async function runEvals(): Promise<EvalResult> {
  const { db, projectId, idByKey, recordReplacements } = await seedFixtureDb();
  const golden = loadGolden(idByKey);
  const perQuery: PerQueryResult[] = [];

  // Update queries run twice: as stored, and once the replacement is recorded.
  const recorded = golden
    .filter((e) => e.kind === "update")
    .map((e) => ({ ...e, id: `${e.id}r`, kind: "replaced" }));

  try {
    for (const entry of [...golden, ...recorded]) {
      if (entry === recorded[0]) await recordReplacements();
      const hybridResults = await productionSearch(db, projectId, entry.query);
      const grepResults = await searchGrep(db, projectId, entry.query, TOP_K);
      perQuery.push({
        id: entry.id,
        kind: entry.kind,
        query: entry.query,
        hybrid: { ...scoreResults(hybridResults, entry), pass: passes(hybridResults, entry) },
        grep: { ...scoreResults(grepResults, entry), pass: passes(grepResults, entry) },
      });
    }
  } finally {
    db.close();
  }

  const byKind: EvalResult["by_kind"] = {};
  for (const r of perQuery) {
    const k = (byKind[r.kind] ??= { total: 0, hybrid: 0, grep: 0 });
    k.total++;
    if (r.hybrid.pass) k.hybrid++;
    if (r.grep.pass) k.grep++;
  }

  // Hit rate and MRR only mean something where a right answer exists.
  const answerable = perQuery.filter((r) => r.kind !== "no-answer" && r.kind !== "replaced");
  const total = answerable.length;
  const stats = (key: "hybrid" | "grep") => {
    const hits = answerable.filter((r) => r[key].hit).length;
    const mrr = answerable.reduce((s, r) => s + (r[key].rank ? 1 / r[key].rank! : 0), 0) / total;
    return { hits, hit_rate: hits / total, mrr };
  };
  const hybrid = stats("hybrid");
  const grep = stats("grep");

  return {
    ran_at: new Date().toISOString(),
    per_query: perQuery,
    by_kind: byKind,
    pairs: await runPairs(),
    aggregate: {
      total,
      hybrid,
      grep,
      delta: { hit_rate: hybrid.hit_rate - grep.hit_rate, mrr: hybrid.mrr - grep.mrr },
    },
  };
}

export function formatResult(result: EvalResult): string {
  const lines: string[] = [];
  lines.push(`[apsolut-cortex] eval — ${result.per_query.length} queries · ${result.ran_at}`);
  lines.push("");
  lines.push("Per-query:");
  lines.push("  id     hybrid  grep   query");
  lines.push("  -----  ------  -----  -----");
  for (const r of result.per_query) {
    const show = (s: QueryScore) =>
      r.kind === "no-answer" ? (s.pass ? "quiet" : "noise") : (s.hit ? `#${s.rank}` : "miss") + (s.hit && !s.pass ? "!" : "");
    const h = show(r.hybrid);
    const g = show(r.grep);
    const q = r.query.length > 50 ? r.query.slice(0, 47) + "..." : r.query;
    lines.push(`  ${r.id.padEnd(5)}  ${h.padEnd(6)}  ${g.padEnd(5)}  ${q}`);
  }
  lines.push("");
  lines.push("Passed, by kind:");
  for (const [kind, k] of Object.entries(result.by_kind)) {
    lines.push(`  ${kind.padEnd(10)}  hybrid ${k.hybrid}/${k.total}  grep ${k.grep}/${k.total}`);
  }
  lines.push("");
  const p = result.pairs;
  lines.push(`Dedup over ${p.total} pairs:`);
  lines.push(`  similarity only: ${p.vector_only.lost_facts} facts lost, ${p.vector_only.missed_duplicates} duplicates kept`);
  lines.push(`  current:         ${p.current.lost_facts} facts lost, ${p.current.missed_duplicates} duplicates kept`);
  for (const w of p.wrong) lines.push(`    - ${w}`);
  lines.push("");
  const a = result.aggregate;
  lines.push("Aggregate (queries with an answer):");
  lines.push(
    `  hybrid: ${a.hybrid.hits}/${a.total} hits (${(a.hybrid.hit_rate * 100).toFixed(1)}%) · MRR ${a.hybrid.mrr.toFixed(3)}`
  );
  lines.push(
    `  grep:   ${a.grep.hits}/${a.total} hits (${(a.grep.hit_rate * 100).toFixed(1)}%) · MRR ${a.grep.mrr.toFixed(3)}`
  );
  lines.push(
    `  delta:  hit_rate ${(a.delta.hit_rate * 100).toFixed(1)}pp · MRR ${a.delta.mrr >= 0 ? "+" : ""}${a.delta.mrr.toFixed(3)}`
  );
  lines.push("");
  if (a.delta.hit_rate >= 0.05) {
    lines.push("  → Hybrid earns its complexity (delta ≥ 5pp). Karpathy provocation: rejected.");
  } else if (a.delta.hit_rate <= -0.05) {
    lines.push("  → Grep beats hybrid by ≥ 5pp. Karpathy provocation: confirmed. Time to simplify.");
  } else {
    lines.push("  → Hybrid and grep are within 5pp. Inconclusive — add more golden entries.");
  }
  return lines.join("\n");
}

export function saveBaseline(result: EvalResult): void {
  writeFileSync(BASELINE_PATH, JSON.stringify(result, null, 2));
}

export function loadBaseline(): EvalResult | null {
  if (!existsSync(BASELINE_PATH)) return null;
  return JSON.parse(readFileSync(BASELINE_PATH, "utf-8")) as EvalResult;
}

export function formatComparison(current: EvalResult, baseline: EvalResult): string {
  const ca = current.aggregate;
  const ba = baseline.aggregate;
  const lines: string[] = [];
  lines.push(`[apsolut-cortex] eval delta vs baseline (${baseline.ran_at})`);
  lines.push("");
  lines.push(
    `  hybrid hit_rate: ${(ba.hybrid.hit_rate * 100).toFixed(1)}% → ${(ca.hybrid.hit_rate * 100).toFixed(1)}% (${((ca.hybrid.hit_rate - ba.hybrid.hit_rate) * 100).toFixed(1)}pp)`
  );
  lines.push(
    `  hybrid MRR:      ${ba.hybrid.mrr.toFixed(3)} → ${ca.hybrid.mrr.toFixed(3)} (${(ca.hybrid.mrr - ba.hybrid.mrr).toFixed(3)})`
  );
  lines.push(
    `  grep   hit_rate: ${(ba.grep.hit_rate * 100).toFixed(1)}% → ${(ca.grep.hit_rate * 100).toFixed(1)}% (${((ca.grep.hit_rate - ba.grep.hit_rate) * 100).toFixed(1)}pp)`
  );
  lines.push(
    `  grep   MRR:      ${ba.grep.mrr.toFixed(3)} → ${ca.grep.mrr.toFixed(3)} (${(ca.grep.mrr - ba.grep.mrr).toFixed(3)})`
  );
  const regressed =
    ca.hybrid.hit_rate < ba.hybrid.hit_rate - 0.02 ||
    ca.hybrid.mrr < ba.hybrid.mrr - 0.02;
  lines.push("");
  if (regressed) {
    lines.push("  ⚠ Regression beyond 2pp / 0.02 MRR. Investigate before shipping.");
  } else {
    lines.push("  ✓ Within tolerance.");
  }
  return lines.join("\n");
}
