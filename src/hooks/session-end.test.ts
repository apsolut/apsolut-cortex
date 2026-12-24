/**
 * Processing a session again must not change what is remembered.
 *
 * The hook runs as a process with its own home folder. The model is a stub that
 * words every answer differently, as a real one does, so any part of a
 * conversation that is read twice shows up as an extra memory. The proxy
 * variables keep the embedding model from being downloaded.
 */

import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { createClient, type Client } from "@libsql/client";
import { insertObservation, upsertSession } from "../db.js";
import { runMigrations } from "../migrations/runner.js";

const HOOK = resolve(import.meta.dir, "session-end.ts");

let root = "", home = "", project = "", transcript = "";
let db: Client;
let prompts: string[] = [];
let summary = "";
let up = true;
let server: ReturnType<typeof Bun.serve>;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "cortex-session-end-"));
  server = Bun.serve({
    port: 0,
    async fetch(req) {
      if (!up) return new Response("down", { status: 503 });
      const { prompt } = (await req.json()) as { prompt: string };
      if (prompt.includes("OLDER facts")) return Response.json({ response: '{"replaced":[],"facts":[]}' });
      prompts.push(prompt);
      const memories = [{ tier: "semantic", category: "fact", content: `fact in wording ${prompts.length}` }];
      return Response.json({ response: JSON.stringify({ memories, summary }) });
    },
  });
});

afterAll(() => {
  server.stop(true);
  try { rmSync(root, { recursive: true, force: true }); } catch {}
});

beforeEach(async () => {
  home = mkdtempSync(join(root, "home-"));
  project = mkdtempSync(join(root, "project-"));
  transcript = join(project, "session.jsonl");
  mkdirSync(join(home, ".apsolut-cortex"));
  mkdirSync(join(project, ".apsolut-cortex"));
  writeFileSync(join(project, ".apsolut-cortex", "project.json"), JSON.stringify({ id: "p", name: "p" }));
  db = createClient({ url: `file:${join(home, ".apsolut-cortex", "memory.db")}` });
  await runMigrations(db);
  await db.execute("INSERT INTO projects (id, name, created_at) VALUES ('p', 'p', 0)");
  prompts = [];
  summary = "built the export";
  up = true;
});

function say(...texts: string[]): void {
  for (const content of texts) {
    appendFileSync(transcript, JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n");
  }
}

async function endSession(): Promise<void> {
  const { ANTHROPIC_API_KEY: _a, APSOLUT_CORTEX_ANTHROPIC_API_KEY: _b, ...env } = process.env;
  const proc = Bun.spawn([process.execPath, HOOK], {
    env: {
      ...env, HOME: home, USERPROFILE: home,
      OLLAMA_HOST: `http://127.0.0.1:${server.port}`,
      HTTPS_PROXY: "http://127.0.0.1:1", https_proxy: "http://127.0.0.1:1", NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1",
    },
    stdin: new Blob([JSON.stringify({ session_id: "s", cwd: project, transcript_path: transcript })]),
    stdout: "ignore", stderr: "ignore",
  });
  await proc.exited;
}

async function memories(): Promise<string[]> {
  return (await db.execute("SELECT content || ' @' || weight AS m FROM memories ORDER BY created_at")).rows.map((r) => r.m as string);
}

async function recap(): Promise<unknown> {
  return (await db.execute("SELECT summary FROM sessions WHERE id = 's'")).rows[0]?.summary;
}

test("ending a session again, or resuming it, reads only what is new", async () => {
  say("we export as CSV");
  await endSession();
  const once = await memories();
  expect(once).toHaveLength(1);

  await endSession();
  expect(await memories()).toEqual(once);
  expect(prompts).toHaveLength(1);

  say("we also export as PDF");
  await endSession();
  expect(await memories()).toHaveLength(2);
  expect(prompts[1]).toContain("PDF");
  expect(prompts[1]).not.toContain("CSV");
}, 30_000);

test("a resumed session that did no work keeps its recap", async () => {
  say("we export as CSV");
  await endSession();
  summary = "";
  say("what is 17 times 23?");
  await endSession();
  expect(await recap()).toBe("built the export");
}, 30_000);

test("an unreachable provider postpones the work and repeats nothing", async () => {
  say("we export as CSV");
  up = false;
  await endSession();
  expect(await memories()).toEqual([]);
  up = true;
  await endSession();
  expect(await memories()).toHaveLength(1);
}, 30_000);

test("captured events of this session are not extracted a second time, those of a killed one are", async () => {
  say("we export as CSV");
  await upsertSession(db, { id: "s", project_id: "p" });
  await insertObservation(db, { session_id: "s", project_id: "p", content: "seen in this session" });
  await endSession();
  expect(await memories()).toHaveLength(1);
  expect(prompts.join()).not.toContain("seen in this session");

  await upsertSession(db, { id: "killed", project_id: "p" });
  await insertObservation(db, { session_id: "killed", project_id: "p", content: "seen before the crash" });
  await endSession();
  expect(prompts.at(-1)).toContain("seen before the crash");
  expect(await memories()).toHaveLength(2);
}, 30_000);
