/** Saving Codex sessions: reading its files, handing over at session end, retrying what was missed. */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { agentFromTranscript } from "./agent-name.js";
import { buildCodexHookEntries, canEditJson, stripHooks, writeHooks } from "./hook-settings.js";
import { addPending, clearPending, sessionEndCommand, takeStalePending } from "./pending-sessions.js";
import { readTranscript } from "./transcript.js";

const root = mkdtempSync(join(tmpdir(), "cortex-codex-"));
afterAll(() => { try { rmSync(root, { recursive: true, force: true }); } catch {} });

const item = (item: object) => ({ type: "event_msg", payload: { type: "item_completed", item } });
const session = (lines: unknown[]) => {
  const path = join(mkdtempSync(join(root, "s-")), "rollout-x.jsonl");
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n"));
  return path;
};

describe("reading a Codex session", () => {
  test("keeps what was said and run, in order, with file positions", () => {
    const { messages, total } = readTranscript(session([
      { type: "session_meta", payload: { base_instructions: "You are Codex" } },
      item({ type: "UserMessage", content: [{ type: "text", text: "Amounts are in cents" }] }),
      item({ type: "CommandExecution", command: ["pwsh", "-c", "npm test"], exit_code: 0, aggregated_output: "all fine" }),
      item({ type: "CommandExecution", command: ["pwsh", "-c", "npm run lint"], exit_code: 2, aggregated_output: "no config" }),
      item({ type: "AgentMessage", content: [{ type: "Text", text: "Noted" }] }),
    ]));
    expect(messages.map((m) => [m.msg_idx, m.role, m.content])).toEqual([
      [1, "user", "Amounts are in cents"],
      [2, "tool", "[command: npm test]"],
      [3, "tool", "[command: npm run lint] failed with exit code 2\nno config"],
      [4, "assistant", "Noted"],
    ]);
    expect(total).toBe(5);
  });

  test("skips injected text, reasoning, tool results and shapes it does not know", () => {
    const { messages, total } = readTranscript(session([
      { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "# AGENTS.md instructions" }] } },
      { type: "response_item", payload: { type: "message", role: "developer", content: [{ type: "input_text", text: "Key memories" }] } },
      item({ type: "Reasoning", summary_text: ["thinking"] }),
      item({ type: "McpToolCall", server: "apsolut-cortex", tool: "memory_search", result: { content: [{ text: "stored fact" }] } }),
      item({ type: "UserMessage", content: "changed format" }), item({ type: "New" }),
      { type: "event_msg", payload: null }, { type: "event_msg" }, null, 1,
    ]));
    expect(messages).toEqual([]);
    expect(total).toBe(10);
  });

  test("credentials are redacted", () => {
    const key = `sk-ant-${"a1B2".repeat(12)}`;
    const { messages } = readTranscript(session([item({ type: "UserMessage", content: [{ type: "text", text: `use ${key}` }] })]));
    expect(messages[0].content).not.toContain(key);
  });

  test("memories are attributed to Codex", () => {
    expect(agentFromTranscript("C:\\Users\\a\\.codex\\sessions\\2026\\12\\24\\rollout-2026-12-24T01-00-00-abc.jsonl")).toBe("codex");
    expect(agentFromTranscript("/home/a/custom/sessions/2026/12/24/rollout-1.jsonl")).toBe("codex");
    expect(agentFromTranscript("/home/a/sessions/notes.jsonl")).toBeNull();
  });
});

describe("sessions waiting to be saved", () => {
  const DAY = 24 * 60 * 60_000;
  const ended = (id: string, project_id = "p", ended_at = Date.now()) => ({ session_id: id, cwd: "/p", transcript_path: "/t", project_id, ended_at });
  const age = (dir: string, id: string, seconds: number) => {
    const then = Date.now() / 1000 - seconds;
    utimesSync(join(dir, `${id}.json`), then, then);
  };

  test("a missed session of this project is taken once, a fresh or foreign one is not", () => {
    const dir = join(root, "pending");
    const old = ended("old");
    for (const s of [old, ended("fresh"), ended("other", "q")]) addPending(s, dir);
    age(dir, "old", 300);
    age(dir, "other", 300);
    expect(takeStalePending("p", Date.now(), dir)).toEqual({ next: old, unsaved: 1 });
    expect(takeStalePending("p", Date.now(), dir)).toEqual({ unsaved: 0 });
    clearPending("old", dir);
    expect(existsSync(join(dir, "old.json"))).toBe(false);
    expect(takeStalePending("p", Date.now(), join(root, "none"))).toEqual({ unsaved: 0 });
  });

  test("a pile is worked off one at a time, longest waiting first, and given up after 30 days", () => {
    const dir = join(root, "pile");
    for (let i = 1; i <= 5; i++) { addPending(ended(`s${i}`), dir); age(dir, `s${i}`, 300 + i); }
    addPending(ended("ancient", "p", Date.now() - 31 * DAY), dir);
    age(dir, "ancient", 900);
    const first = takeStalePending("p", Date.now(), dir);
    expect(first.next?.session_id).toBe("s5");
    expect(first.unsaved).toBe(5);
    expect(existsSync(join(dir, "ancient.json"))).toBe(false);
    expect(takeStalePending("p", Date.now(), dir).next?.session_id).toBe("s4");
  });

  test("an id cannot point outside the folder, and a damaged note is ignored", () => {
    const dir = join(root, "odd");
    addPending(ended("../../x"), dir);
    writeFileSync(join(dir, "bad.json"), "{");
    age(dir, "bad", 300);
    expect(existsSync(join(dir, "______x.json"))).toBe(true);
    expect(takeStalePending("p", Date.now(), dir).next).toBeUndefined();
  });

  test("starts session-end both through the CLI and from a hook's own script", () => {
    expect(sessionEndCommand(join("x", "dist", "cli.js"))).toEqual([join("x", "dist", "cli.js"), "hook:session-end"]);
    expect(sessionEndCommand(join("x", "scripts", "session-start.js"))).toEqual([join("x", "scripts", "session-end.js")]);
  });
});

describe(".codex/hooks.json", () => {
  test("keeps other hooks, stays the same when written twice, and is removed cleanly", () => {
    const file = join(root, "hooks", "hooks.json");
    mkdirSync(join(root, "hooks"));
    const other = { hooks: { SessionStart: [{ hooks: [{ type: "command", command: "other-tool" }] }] } };
    writeFileSync(file, JSON.stringify(other));
    writeHooks(file, buildCodexHookEntries("apsolut-cortex"));
    const once = readFileSync(file, "utf-8");
    writeHooks(file, buildCodexHookEntries("apsolut-cortex"));
    expect(readFileSync(file, "utf-8")).toBe(once);
    const { hooks } = JSON.parse(once);
    expect(hooks.SessionStart).toHaveLength(2);
    expect(hooks.SessionEnd[0].hooks[0]).toEqual({
      type: "command", command: "apsolut-cortex hook:codex-session-end",
      commandWindows: "apsolut-cortex.cmd hook:codex-session-end", timeout: 3,
    });
    expect(stripHooks(file)).toBe(2);
    expect(JSON.parse(readFileSync(file, "utf-8"))).toEqual(other);
  });

  test("a file it cannot read is not touched", () => {
    const file = join(root, "broken.json");
    writeFileSync(file, "{ not json");
    expect(canEditJson(file)).toBe(false);
    expect(canEditJson(join(root, "missing.json"))).toBe(true);
  });
});
