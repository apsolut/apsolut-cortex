/**
 * Tests for transcript parsing + raw_messages persistence (M6 → M4 bridge).
 */

import { describe, test, expect, afterAll } from "bun:test";
import { createClient, type Client } from "@libsql/client";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { runMigrations } from "./migrations/runner.js";
import { upsertProject, upsertSession } from "./db.js";
import { countTokens, countTranscriptTokens } from "./tokens.js";
import { readTranscript, sliceRange, persistRawMessages, captureTranscript } from "./transcript.js";

const tmpRoot = mkdtempSync(join(tmpdir(), "apsolut-cortex-transcript-test-"));

afterAll(() => {
  try { rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
});

async function freshDb(): Promise<Client> {
  const db = createClient({ url: ":memory:" });
  await runMigrations(db);
  await upsertProject(db, { id: "p-1", name: "test" });
  await upsertSession(db, { id: "s-1", project_id: "p-1" });
  return db;
}

function writeTranscript(name: string, lines: object[]): string {
  const path = join(tmpRoot, `${name}.jsonl`);
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n"));
  return path;
}

describe("readTranscript", () => {
  test("returns empty array for a missing file", () => {
    expect(readTranscript(join(tmpRoot, "nope.jsonl"))).toEqual({ messages: [], total: 0 });
  });

  test("parses simple string-content messages with sequential msg_idx", () => {
    const path = writeTranscript("simple", [
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello back" },
      { role: "user", content: "another" },
    ]);
    const { messages: t } = readTranscript(path);
    expect(t.length).toBe(3);
    expect(t[0].msg_idx).toBe(0);
    expect(t[1].msg_idx).toBe(1);
    expect(t[2].msg_idx).toBe(2);
    expect(t[1].role).toBe("assistant");
    expect(t[2].content).toBe("another");
  });

  test("flattens structured-block content", () => {
    const path = writeTranscript("blocks", [
      { role: "assistant", content: [
        { type: "text", text: "let me run that" },
        { type: "tool_use", name: "Bash", input: { command: "ls" } },
      ] },
    ]);
    const { messages: t } = readTranscript(path);
    expect(t.length).toBe(1);
    expect(t[0].content).toContain("let me run that");
    expect(t[0].content).toContain("[tool_use Bash:");
  });

  test("parses real Claude Code envelope lines (type + message wrapper)", () => {
    const path = writeTranscript("envelope", [
      { type: "last-prompt", leafUuid: "x", sessionId: "s" },
      { type: "user", message: { role: "user", content: "user says hi" }, sessionId: "s" },
      {
        type: "assistant",
        message: { role: "assistant", content: [{ type: "text", text: "assistant replies" }] },
        sessionId: "s",
      },
    ]);
    const { messages: t } = readTranscript(path);
    expect(t.length).toBe(2);
    expect(t[0]).toMatchObject({ msg_idx: 1, role: "user", content: "user says hi" });
    expect(t[1]).toMatchObject({ msg_idx: 2, role: "assistant" });
    expect(t[1].content).toContain("assistant replies");
  });

  test("ignores Claude Code's own copies of requests, prompts and hook output", () => {
    const noise = "global instructions and injected memories";
    const path = writeTranscript("noise", [
      { type: "queue-operation", operation: "enqueue", content: "a question" },
      { type: "user", message: { role: "user", content: "a question" } },
      { type: "api-request-blob", message: { role: "user", content: [{ type: "text", text: noise }] } },
      { type: "api-request-blob", message: { role: "system", content: [{ type: "text", text: noise }] } },
      { type: "attachment", attachment: { type: "hook_success", content: noise } },
      { type: "user", isMeta: true, message: { role: "user", content: noise } },
      { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "an answer" }] } },
    ]);
    const { messages, total } = readTranscript(path);
    expect(messages.map((m) => m.content)).toEqual(["a question", "an answer"]);
    expect(total).toBe(7);
    expect(countTranscriptTokens(path)).toBe(countTokens("a question") + countTokens("an answer"));
  });

  test("leaves out what cortex itself returned, and keeps other tool results", () => {
    const path = writeTranscript("own-tools", [
      { type: "assistant", message: { role: "assistant", content: [
        { type: "tool_use", id: "t1", name: "mcp__apsolut-cortex__memory_search", input: { query: "exports" } },
        { type: "tool_use", id: "t2", name: "Bash", input: { command: "ls" } },
      ] } },
      { type: "user", message: { role: "user", content: [
        { type: "tool_result", tool_use_id: "t1", content: "a recalled fact" },
        { type: "tool_result", tool_use_id: "t2", content: "a file" },
      ] } },
    ]);
    const text = readTranscript(path).messages.map((m) => m.content).join("\n");
    expect(text).not.toContain("memory_search");
    expect(text).not.toContain("a recalled fact");
    expect(text).toContain("a file");
  });

  test("skips malformed lines but keeps index alignment", () => {
    const path = join(tmpRoot, "malformed.jsonl");
    writeFileSync(
      path,
      [
        JSON.stringify({ role: "user", content: "a" }),
        "garbage",
        JSON.stringify({ role: "user", content: "c" }),
      ].join("\n")
    );
    const { messages: t } = readTranscript(path);
    expect(t.length).toBe(2);
    // Indexes are sequential across only the *valid* lines we keep.
    expect(t[0].msg_idx).toBe(0);
    // The skipped malformed line bumps the counter, so 'c' is at index 2.
    expect(t[1].msg_idx).toBe(2);
  });
});

describe("sliceRange", () => {
  test("returns inclusive-start, exclusive-end slice by msg_idx", () => {
    const path = writeTranscript("range", [
      { role: "user", content: "0" },
      { role: "user", content: "1" },
      { role: "user", content: "2" },
      { role: "user", content: "3" },
    ]);
    const { messages: t } = readTranscript(path);
    const s = sliceRange(t, 1, 3);
    expect(s.map((m) => m.content)).toEqual(["1", "2"]);
  });
});

describe("persistRawMessages + captureTranscript", () => {
  test("persists messages with idempotent INSERT OR IGNORE", async () => {
    const db = await freshDb();
    const path = writeTranscript("persist", [
      { role: "user", content: "first" },
      { role: "assistant", content: "second" },
    ]);

    const { messages: t } = readTranscript(path);
    const n = await persistRawMessages(db, "s-1", t);
    expect(n).toBe(2);

    // Re-run — same rows should NOT duplicate (INSERT OR IGNORE on composite PK).
    await persistRawMessages(db, "s-1", t);
    const count = await db.execute("SELECT COUNT(*) AS n FROM raw_messages WHERE session_id='s-1'");
    expect(count.rows[0]?.n).toBe(2);

    db.close();
  });

  test("captureTranscript returns the parsed transcript after persisting", async () => {
    const db = await freshDb();
    const path = writeTranscript("capture", [
      { role: "user", content: "u1" },
      { role: "assistant", content: "a1" },
    ]);

    const t = await captureTranscript(db, "s-1", path);
    expect(t.messages.length).toBe(2);
    expect(t.total).toBe(2);
    const rows = await db.execute("SELECT content FROM raw_messages WHERE session_id='s-1' ORDER BY msg_idx");
    expect(rows.rows.map((r) => r.content as string)).toEqual(["u1", "a1"]);

    db.close();
  });

  test("captureTranscript returns SANITIZED content — this is what reaches the LLM", async () => {
    // The compression path forwards exactly what this returns to Anthropic or
    // Ollama. Returning raw content here sent `<private>` text off the machine
    // and let it be summarized into a stored memory.
    const db = await freshDb();
    const path = writeTranscript("capture-private", [
      { role: "user", content: "deploy the thing" },
      { role: "user", content: "key is <private>sk-ant-SECRET-abc123</private> ok" },
      { role: "user", content: "<private>entirely secret</private>" },
    ]);

    const t = await captureTranscript(db, "s-2", path);

    const payload = t.messages.map((m) => m.content).join("\n");
    expect(payload).not.toContain("sk-ant-SECRET-abc123");
    expect(payload).not.toContain("entirely secret");
    expect(payload).not.toContain("<private>");
    expect(payload).toContain("deploy the thing");

    // The fully-private message is dropped, but `total` still counts it so the
    // compression cursor can advance past it.
    expect(t.messages.length).toBe(2);
    expect(t.total).toBe(3);

    // msg_idx survives sanitizing — source ranges stay meaningful.
    expect(t.messages.map((m) => m.msg_idx)).toEqual([0, 1]);

    db.close();
  });
});

describe("persistRawMessages — privacy", () => {
  test("strips <private> blocks before storing raw text", async () => {
    // This is the one path that stores conversation text verbatim, tool output
    // included. Observations honoured <private>; raw_messages did not, so a
    // secret survived in full where memory_recall could read it back.
    const db = await freshDb();
    const path = writeTranscript("private", [
      { role: "user", content: "deploy with <private>TOKEN=abc123</private> now" },
      { role: "assistant", content: "<private>everything here is secret</private>" },
      { role: "user", content: "plain message" },
    ]);

    const inserted = await persistRawMessages(db, "s-1", readTranscript(path).messages);
    expect(inserted).toBe(2);

    const rows = await db.execute(
      "SELECT msg_idx, content FROM raw_messages WHERE session_id='s-1' ORDER BY msg_idx"
    );
    const contents = rows.rows.map((r) => r.content as string);
    expect(contents.join("\n")).not.toContain("TOKEN=abc123");
    expect(contents.join("\n")).not.toContain("everything here is secret");
    expect(contents[0]).toContain("deploy with");
    // The fully-private message leaves a gap rather than an empty row.
    expect(rows.rows.map((r) => r.msg_idx)).toEqual([0, 2]);

    db.close();
  });
});
