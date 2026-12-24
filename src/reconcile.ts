/**
 * After new memories are stored, ask the compression model which older ones
 * they replace, and mark those superseded.
 *
 * Similarity finds candidates but cannot decide: "uses Redis for sessions" and
 * "uses Redis for queues" are close and both true. When there is no provider,
 * or the answer is unusable, nothing is retired and the new memories stay
 * pending, so the next session asks again. A wrong call here is recoverable
 * (`apsolut-cortex reinstate`).
 */

import type { Client } from "@libsql/client";
import { findRelated, supersedeMemory, type RelatedMemory } from "./db.js";
import { judgeReplacements, type Replacement } from "./compress.js";

/** New memories compared in one request; the rest wait for the next session. */
const NEWER_LIMIT = 20;
/**
 * Older memories offered per new one. Restatements of one topic rank close
 * together, so a short list fills up before it reaches the fact that changed.
 */
const OLDER_LIMIT = 15;

type Judge = (older: string[], newer: string[]) => Promise<Replacement[] | null>;

interface PendingMemory {
  id: string;
  content: string;
  embedding: ArrayBuffer | null;
  session_id: string | null;
  created_at: number;
}

export async function retireReplaced(
  db: Client,
  projectId: string,
  judge: Judge = judgeReplacements
): Promise<number> {
  const result = await db.execute({
    sql: `SELECT id, content, embedding, session_id, created_at FROM memories
          WHERE project_id = ? AND replacement_pending = 1 AND valid_to IS NULL
          ORDER BY created_at LIMIT ?`,
    args: [projectId, NEWER_LIMIT],
  });
  const newer = result.rows as unknown as PendingMemory[];
  if (newer.length === 0) return 0;

  const pendingSession = new Map(newer.map((m) => [m.id, m.session_id]));
  // proven/canonical were vouched for by the user; a model does not overrule that.
  const canReplace = (n: PendingMemory, old: RelatedMemory) =>
    old.id !== n.id &&
    old.created_at <= n.created_at &&
    old.trust !== "proven" &&
    old.trust !== "canonical" &&
    !(pendingSession.has(old.id) && pendingSession.get(old.id) === n.session_id);

  const offered = new Map<string, RelatedMemory>();
  for (const n of newer) {
    if (!n.embedding) continue;
    const related = await findRelated(db, projectId, new Float32Array(n.embedding));
    for (const old of related.filter((o) => canReplace(n, o)).slice(0, OLDER_LIMIT)) {
      offered.set(old.id, old);
    }
  }

  const older = [...offered.values()];
  let retired = 0;
  if (older.length > 0) {
    const replaced = await judge(older.map((o) => o.content), newer.map((n) => n.content));
    if (!replaced) return 0;
    for (const { older: o, newer: n } of replaced) {
      if (!older[o] || !newer[n] || !canReplace(newer[n], older[o])) continue;
      if (await supersedeMemory(db, older[o].id, newer[n].id, projectId)) retired++;
    }
  }

  await db.execute({
    sql: `UPDATE memories SET replacement_pending = 0 WHERE id IN (${newer.map(() => "?").join(",")})`,
    args: newer.map((n) => n.id),
  });
  return retired;
}
