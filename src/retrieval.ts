/**
 * Hybrid retrieval: BM25 + vector, fused with RRF, diversified with MMR.
 *
 * Shared by the MCP server and the eval harness so eval scores describe the
 * ranking users actually get.
 */

import {
  searchBM25,
  searchVector,
  mergeRRF,
  applyMMR,
  type DbConn,
  type Memory,
} from "./db.js";
import { embed } from "./embed.js";
import { CORTEX_SEARCH_MULTIPLIER } from "./config.js";

export interface HybridResult {
  results: Memory[];
  /** Per-memory rank in each retrieval source, for audit logging. */
  ranks: Map<string, { bm25_rank: number | null; vector_rank: number | null }>;
}

export async function hybridSearch(
  db: DbConn,
  projectId: string,
  query: string,
  limit: number
): Promise<HybridResult> {
  const fetchCount = limit * CORTEX_SEARCH_MULTIPLIER;
  const bm25 = await searchBM25(db, projectId, query, fetchCount);

  let vectorResults: Array<Memory & { similarity: number }> = [];
  let queryEmb: Float32Array | null = null;
  try {
    queryEmb = await embed(query);
    vectorResults = await searchVector(db, projectId, queryEmb, fetchCount);
  } catch (e) {
    console.error(`[apsolut-cortex] search embedding failed, falling back to BM25: ${e}`);
  }

  // Track per-source ranks for audit logging (1-indexed; null = absent).
  const ranks = new Map<string, { bm25_rank: number | null; vector_rank: number | null }>();
  bm25.forEach((m, i) => {
    ranks.set(m.id, { bm25_rank: i + 1, vector_rank: null });
  });
  vectorResults.forEach((m, i) => {
    const cur = ranks.get(m.id) ?? { bm25_rank: null, vector_rank: null };
    cur.vector_rank = i + 1;
    ranks.set(m.id, cur);
  });

  const allItems = new Map<string, Memory>();
  bm25.forEach((m) => allItems.set(m.id, m));
  vectorResults.forEach((m) => allItems.set(m.id, m));

  // `merged` carries the fused RRF score, which is what MMR ranks on.
  // Attaching `similarity: … ?? 0` and letting MMR use *that* as relevance is
  // what made a BM25-only exact match score zero and lose to weaker semantic
  // hits — the fusion was computed and then ignored.
  const merged = mergeRRF(bm25, vectorResults, fetchCount, allItems);

  return { results: applyMMR(merged, queryEmb, limit), ranks };
}
