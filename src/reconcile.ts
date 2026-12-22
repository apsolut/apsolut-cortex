/**
 * After new memories are stored, ask the compression model which older ones
 * they replace, and mark those superseded.
 *
 * Similarity finds candidates but cannot decide: "uses Redis for sessions" and
 * "uses Redis for queues" are close and both true. When there is no provider,
 * or the answer is unusable, nothing is retired — a stale memory that lingers
 * is recoverable, and so is a wrong call here (`apsolut-cortex reinstate`).
 */

import type { Client } from "@libsql/client";
import { findRelated, supersedeMemory, MAX_RELATED, type RelatedMemory } from "./db.js";
import { judgeReplacements, type ReplacementCandidate } from "./compress.js";

export interface StoredMemory {
  id: string;
  content: string;
  embedding: Float32Array | null;
}

type Judge = (candidates: ReplacementCandidate[]) => Promise<number[]>;

export async function retireReplaced(
  db: Client,
  projectId: string,
  stored: StoredMemory[],
  judge: Judge = judgeReplacements
): Promise<number> {
  const batch = new Set(stored.map((m) => m.id));
  const pairs: Array<{ newId: string; newContent: string; old: RelatedMemory }> = [];

  for (const m of stored) {
    if (!m.embedding) continue;
    // proven/canonical were vouched for by the user; a model does not overrule that.
    // Filter before cutting, or a batch on one topic crowds out what it replaces.
    const older = (await findRelated(db, projectId, m.embedding)).filter(
      (old) => !batch.has(old.id) && old.trust !== "proven" && old.trust !== "canonical"
    );
    for (const old of older.slice(0, MAX_RELATED)) {
      pairs.push({ newId: m.id, newContent: m.content, old });
    }
  }
  if (pairs.length === 0) return 0;

  const replaced = await judge(
    pairs.map((p) => ({ older: p.old.content, newer: p.newContent }))
  );
  let retired = 0;
  for (const i of new Set(replaced)) {
    const pair = pairs[i];
    if (pair && (await supersedeMemory(db, pair.old.id, pair.newId, projectId))) retired++;
  }
  return retired;
}
