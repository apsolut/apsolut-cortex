/**
 * After new memories are stored, ask the compression model which older ones
 * they replace and which of them only repeat an older one. Both kinds are
 * marked superseded, so a wrong call can be undone.
 *
 * Similarity finds candidates but cannot decide: "uses Redis for sessions" and
 * "uses Redis for queues" are close and both true. When there is no provider,
 * or the answer is unusable, nothing is retired and the new memories stay
 * pending, so the next session asks again. A wrong call here is recoverable
 * (`apsolut-cortex reinstate`).
 */

import type { Client } from "@libsql/client";
import { findRelated, supersedeMemory, type RelatedMemory } from "./db.js";
import { compareFacts, type Comparison } from "./compress.js";

/** New memories compared in one request; the rest wait for the next session. */
const NEWER_LIMIT = 20;
/**
 * Older memories offered per new one. Restatements of one topic rank close
 * together, so a short list fills up before it reaches the fact that changed.
 */
const OLDER_LIMIT = 15;

type Judge = (older: string[], newer: string[]) => Promise<Comparison | null>;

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
  judge: Judge = compareFacts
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
  const vouchedFor = (old: RelatedMemory) => old.trust === "proven" || old.trust === "canonical";
  const comparable = (n: PendingMemory, old: RelatedMemory) =>
    old.id !== n.id &&
    old.created_at <= n.created_at &&
    !(pendingSession.has(old.id) && pendingSession.get(old.id) === n.session_id);

  const offered = new Map<string, RelatedMemory>();
  for (const n of newer) {
    if (!n.embedding) continue;
    const related = await findRelated(db, projectId, new Float32Array(n.embedding));
    const candidates = related.filter((o) => comparable(n, o));
    // Vouched-for ones can only be repeated, so they do not use up the places of ones that may be outdated.
    const replaceable = candidates.filter((o) => !vouchedFor(o)).slice(0, OLDER_LIMIT);
    const vouched = candidates.filter(vouchedFor).slice(0, OLDER_LIMIT);
    for (const old of [...replaceable, ...vouched]) offered.set(old.id, old);
  }

  const older = [...offered.values()];
  let retired = 0;
  if (older.length > 0) {
    const answer = await judge(older.map((o) => o.content), newer.map((n) => n.content));
    if (!answer) return 0;
    // Contradictory answers must not retire both sides of a pair.
    const outdated = new Set(answer.replaced.map((p) => p.older));
    const repeats = answer.repeated.filter(({ older: o, newer: n }) =>
      older[o] && newer[n] && !outdated.has(o) && comparable(newer[n], older[o]));
    const original = new Map(repeats.map((p) => [p.newer, older[p.older]]));
    const replacements = new Set<string>();
    const gone = new Set<string>();
    for (const { older: o, newer: n } of answer.replaced) {
      if (!older[o] || !newer[n] || vouchedFor(older[o]) || !comparable(newer[n], older[o])) continue;
      // The change was already on record when the new memory only repeats it.
      const recorded = original.get(n);
      const by = recorded && recorded.created_at >= older[o].created_at ? recorded.id : newer[n].id;
      if (!(await supersedeMemory(db, older[o].id, by, projectId))) continue;
      gone.add(older[o].id);
      replacements.add(by);
      retired++;
    }
    for (const { older: o, newer: n } of repeats) {
      if (gone.has(older[o].id) || gone.has(newer[n].id) || replacements.has(newer[n].id)) continue;
      if (!(await supersedeMemory(db, newer[n].id, older[o].id, projectId))) continue;
      gone.add(newer[n].id);
      retired++;
    }
  }

  await db.execute({
    sql: `UPDATE memories SET replacement_pending = 0 WHERE id IN (${newer.map(() => "?").join(",")})`,
    args: newer.map((n) => n.id),
  });
  return retired;
}
