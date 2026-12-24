/**
 * Shared compression entry point for in-session compression (M6).
 * Used by:
 *   - PreCompact hook (sync, full-fidelity capture before Claude compacts)
 *   - PostToolUse hook (async via detached worker, token-budget triggered)
 *   - SessionEnd hook (drains spill buffer + last range)
 *
 * The function reuses the existing compress.ts pipeline (Anthropic Haiku
 * primary, Ollama fallback, circuit breaker, JSON output schema) by
 * adapting transcript messages into the "observation" shape it expects.
 *
 * Idempotency: writes are gated by the cursor (last compressed line), kept in
 * the sessions table and saved in the same transaction as the memories.
 * Concurrent invocations are prevented at the call site via tryAcquireLock.
 * `findDuplicate` provides a second safety net via embedding similarity.
 */

import type { Client } from "@libsql/client";
import {
  insertMemory,
  findDuplicate,
  bumpWeight,
  upsertSession,
  getCompressedTo,
  setCompressedTo,
  type MemoryTier,
  type MemoryCategory,
} from "./db.js";
import { agentFromTranscript } from "./agent-name.js";
import { embed } from "./embed.js";
import { compressSession } from "./compress.js";
import { retireReplaced } from "./reconcile.js";
import { captureTranscript, sliceRange, type TranscriptMessage } from "./transcript.js";
import { CORTEX_CORRECTION_WEIGHT } from "./config.js";

export interface CompressSliceArgs {
  db: Client;
  sessionId: string;
  projectId: string;
  projectName: string;
  transcriptPath: string;
  /** Marker stored on each new memory's `source` column. */
  source: "precompact" | "compress-worker" | "session-end";
  /** Replaced in tests, which must not download the embedding model. */
  embedText?: typeof embed;
}

export interface CompressSliceResult {
  /** Number of new transcript messages persisted into raw_messages. */
  raw_persisted: number;
  /** Number of new memories created. */
  memories_stored: number;
  /** Number of duplicate detections (existing memory weight-bumped instead). */
  duplicates_bumped: number;
  /** New cursor position (= end_msg_idx of the range that was compressed). */
  new_cursor: number;
  /** True when compression failed (no provider) — cursor left unchanged. */
  failed?: boolean;
}

/**
 * Capture the current transcript into raw_messages (idempotent), then
 * compress the unprocessed slice (from cursor to end) into memories with
 * source-range links. Returns a summary of what happened.
 *
 * Returns immediately with zeros if no new messages exist beyond the
 * cursor — safe to call frequently.
 */
export async function compressSlice(args: CompressSliceArgs): Promise<CompressSliceResult> {
  const { db, sessionId, projectId, projectName, transcriptPath, source, embedText = embed } = args;

  // Make sure the session row exists before we attach memories to it.
  await upsertSession(db, { id: sessionId, project_id: projectId });

  // 1) Persist the full transcript (INSERT OR IGNORE handles repeats).
  //    `messages` is already `<private>`-stripped — see captureTranscript.
  const { messages: transcript, total } = await captureTranscript(db, sessionId, transcriptPath);
  if (total === 0) {
    return { raw_persisted: 0, memories_stored: 0, duplicates_bumped: 0, new_cursor: 0 };
  }

  // 2) Slice from cursor → end. The end comes from the file's message count,
  //    not from the last surviving message: a private message at the tail is
  //    dropped from `transcript`, and anchoring the cursor to it would leave
  //    the window permanently unclosed.
  const cursor = await getCompressedTo(db, sessionId);
  const endIdx = total;
  if (cursor >= endIdx) {
    return { raw_persisted: transcript.length, memories_stored: 0, duplicates_bumped: 0, new_cursor: cursor };
  }
  const slice = sliceRange(transcript, cursor, endIdx);

  // 3) Adapt transcript messages to the "observation" shape compressSession
  //    expects. Each transcript message becomes one observation. The LLM
  //    decides which spans become memories.
  const observations = slice.map((m: TranscriptMessage) => ({
    tool_name: null,
    content: `[${m.role}] ${m.content}`,
    category: null,
  }));

  // A long session is compressed in windows, so each one extends the recap.
  const row = await db.execute({ sql: "SELECT summary FROM sessions WHERE id = ?", args: [sessionId] });
  const recap = (row.rows[0]?.summary as string | null) ?? undefined;
  const compression = await compressSession(observations, projectName, recap);
  if (!compression) {
    return {
      raw_persisted: transcript.length,
      memories_stored: 0,
      duplicates_bumped: 0,
      new_cursor: cursor,
      failed: true,
    };
  }
  const { memories, summary } = compression;

  // Embed before the transaction: loading the model takes seconds, and every
  // other hook would wait on the write lock meanwhile.
  const prepared = [];
  for (const mem of memories) {
    let embedding: Float32Array | null = null;
    try { embedding = await embedText(mem.context ? `${mem.content} ${mem.context}` : mem.content); }
    catch (e) { process.stderr.write(`[apsolut-cortex] embed failed: ${e}\n`); }
    prepared.push({ mem, embedding });
  }

  // 4) Memories, recap and position are saved together or not at all: a crash
  //    in between used to leave memories behind for the retry to store again.
  let stored = 0;
  let bumped = 0;
  const tx = await db.transaction("write");
  try {
    for (const { mem, embedding } of prepared) {
      const dup = embedding && (await findDuplicate(tx, projectId, embedding, mem.content));
      if (dup) {
        await bumpWeight(tx, dup.id);
        bumped++;
        continue;
      }
      await insertMemory(tx, {
        project_id: projectId,
        tier: mem.tier as MemoryTier,
        category: mem.category as MemoryCategory,
        trust: "observed",
        content: mem.content,
        context: mem.context ?? null,
        source,
        agent: agentFromTranscript(transcriptPath),
        embedding,
        weight: mem.category === "correction" ? CORTEX_CORRECTION_WEIGHT : 1.0,
        session_id: sessionId,
        source_session_id: sessionId,
        source_start_msg_idx: cursor,
        source_end_msg_idx: endIdx,
        replacement_pending: true,
      });
      stored++;
    }
    if (summary) await upsertSession(tx, { id: sessionId, project_id: projectId, summary });
    // Even with nothing worth keeping, so the same slice is not read again.
    await setCompressedTo(tx, sessionId, endIdx);
    await tx.commit();
  } finally {
    tx.close();
  }

  // Last: the new memories are marked pending, so being killed here only postpones it.
  await retireReplaced(db, projectId);

  return {
    raw_persisted: transcript.length,
    memories_stored: stored,
    duplicates_bumped: bumped,
    new_cursor: endIdx,
  };
}
