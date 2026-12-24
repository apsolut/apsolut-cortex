/** Replaced memories leave every read path, stay recoverable, and are never retired on a guess. */

import { describe, test, expect } from "bun:test";
import { createClient, type Client } from "@libsql/client";
import { runMigrations } from "./migrations/runner.js";
import {
  upsertProject, insertMemory, supersedeMemory, restoreMemory, deleteMemory,
  searchBM25, searchVector, searchGrep, findDuplicate, correctMemory, listReplaced,
} from "./db.js";
import { retireReplaced } from "./reconcile.js";
import { applyDeletion } from "./curation.js";
import { compareFacts, parseOpenTasks, parseRepeated, parseReplaced, type Comparison } from "./compress.js";
import { buildHookEntries } from "./hook-settings.js";

const VEC = new Float32Array(384).fill(1 / Math.sqrt(384));
const FAR = new Float32Array(384).map((_, i) => (i % 2 ? 1 : -1) / Math.sqrt(384));

async function setup() {
  const db = createClient({ url: ":memory:" });
  await runMigrations(db);
  await upsertProject(db, { id: "p", name: "p" });
  await upsertProject(db, { id: "other", name: "other" });
  const add = (content: string, opts: { project?: string; trust?: string; embedding?: Float32Array; pending?: boolean } = {}) =>
    insertMemory(db, {
      project_id: opts.project ?? "p", tier: "semantic", category: "fact",
      trust: opts.trust ?? "observed", content, context: null, source: "test",
      embedding: opts.embedding ?? VEC, weight: 1, session_id: null,
      replacement_pending: opts.pending,
    });
  return { db, add };
}

async function found(db: Client, query: string): Promise<string[][]> {
  const lists = [
    await searchBM25(db, "p", query, 10),
    await searchVector(db, "p", VEC, 10),
    await searchGrep(db, "p", query, 10),
  ];
  return lists.map((l) => l.map((m) => m.id));
}

describe("supersession", () => {
  test("a replaced memory leaves every search, and comes back on restore", async () => {
    const { db, add } = await setup();
    const oldId = await add("payments use Braintree");
    const newId = await add("payments use Adyen");
    expect(await supersedeMemory(db, oldId, newId, "p")).toBe(true);
    for (const ids of await found(db, "payments")) expect(ids).toEqual([newId]);

    expect(await restoreMemory(db, oldId)).toBe(true);
    for (const ids of await found(db, "payments")) expect(ids.sort()).toEqual([oldId, newId].sort());
    expect(await restoreMemory(db, oldId)).toBe(false);
    db.close();
  });

  test("refuses self, other projects and already replaced memories", async () => {
    const { db, add } = await setup();
    const a = await add("a"), b = await add("b"), c = await add("c");
    const foreign = await add("x", { project: "other" });
    expect(await supersedeMemory(db, a, a, "p")).toBe(false);
    expect(await supersedeMemory(db, a, foreign, "p")).toBe(false);
    expect(await supersedeMemory(db, foreign, a, "p")).toBe(false);
    expect(await supersedeMemory(db, a, b, "p")).toBe(true);
    expect(await supersedeMemory(db, a, c, "p")).toBe(false);
    expect(await supersedeMemory(db, b, a, "p")).toBe(false);
    db.close();
  });

  test("going back to an earlier fact stores it instead of merging into history", async () => {
    const { db, add } = await setup();
    const oldId = await add("payments use Braintree");
    await supersedeMemory(db, oldId, await add("payments use Adyen"), "p");
    expect(await findDuplicate(db, "p", VEC, "payments use Braintree")).toBeNull();
    db.close();
  });

  test("deleting a wrong replacement brings back what it replaced", async () => {
    const { db, add } = await setup();
    const oldId = await add("payments use Braintree");
    const wrong = await add("payments use Adyen");
    await supersedeMemory(db, oldId, wrong, "p");
    await deleteMemory(db, wrong, "p");
    expect((await searchGrep(db, "p", "payments", 5)).map((m) => m.id)).toEqual([oldId]);

    // The CLI's delete follows the same rule.
    const wrongAgain = await add("payments use Stripe");
    await supersedeMemory(db, oldId, wrongAgain, "p");
    await applyDeletion(db, { grep: "Stripe" });
    expect((await searchGrep(db, "p", "payments", 5)).map((m) => m.id)).toEqual([oldId]);
    db.close();
  });

  test("a correction removes the wrong memory for good and keeps older history retired", async () => {
    const { db, add } = await setup();
    const first = await add("payments use Braintree");
    const wrong = await add("payments use Adyn");
    await supersedeMemory(db, first, wrong, "p");
    const right = await add("payments use Adyen");
    await correctMemory(db, wrong, right, "p");
    expect((await searchGrep(db, "p", "payments", 5)).map((m) => m.id)).toEqual([right]);
    expect(await listReplaced(db, "p")).toMatchObject([{ id: first, replacement: "payments use Adyen" }]);
    db.close();
  });
});

describe("retireReplaced", () => {
  test("retires only the pairs the judge names", async () => {
    const { db, add } = await setup();
    const a = await add("payments use Braintree");
    const b = await add("payments are in minor units");
    await add("payments use Adyen", { pending: true });
    const retired = await retireReplaced(db, "p", async (older) => {
      const replaced = { older: older.findIndex((o) => o.includes("Braintree")), newer: 0 };
      return { replaced: [replaced, replaced], repeated: [] };
    });
    expect(retired).toBe(1);
    const left = (await searchGrep(db, "p", "payments", 5)).map((m) => m.id);
    expect(left).not.toContain(a);
    expect(left).toContain(b);
    db.close();
  });

  test("a batch on one topic does not crowd out what it replaces", async () => {
    const { db, add } = await setup();
    await add("vouched", { trust: "canonical" });
    const outdated = await add("outdated");
    for (const content of ["n1", "n2", "n3", "n4", "n5"]) await add(content, { pending: true });
    let seen: string[] = [];
    await retireReplaced(db, "p", async (older) => { seen = older; return { replaced: [{ older: older.indexOf("outdated"), newer: 0 }], repeated: [] }; });
    expect(seen).toEqual(["outdated", "vouched"]);
    expect((await listReplaced(db, "p")).map((r) => r.id)).toEqual([outdated]);
    db.close();
  });

  test("an outdated fact is offered even behind many restatements of a related one", async () => {
    const { db, add } = await setup();
    const near = VEC.map((v, i) => (i < 60 ? 0 : v));
    await add("keep the first row", { embedding: near });
    for (let i = 0; i < 9; i++) await add(`rows are matched by email, wording ${i}`);
    await add("keep the last row", { pending: true });
    let seen: string[] = [];
    await retireReplaced(db, "p", async (older) => { seen = older; return { replaced: [], repeated: [] }; });
    expect(seen).toContain("keep the first row");
    db.close();
  });

  test("an unanswered check is asked again, an answered one is not", async () => {
    const { db, add } = await setup();
    await add("payments use Braintree");
    await add("payments use Adyen", { pending: true });
    let asked = 0;
    const judge = (answer: Comparison | null) => async () => { asked++; return answer; };
    await retireReplaced(db, "p", judge(null));
    await retireReplaced(db, "p", judge({ replaced: [], repeated: [] }));
    await retireReplaced(db, "p", judge({ replaced: [], repeated: [] }));
    expect(asked).toBe(2);
    db.close();
  });

  test("a check that comes late does not let an older fact replace a newer one", async () => {
    const { db, add } = await setup();
    await add("payments use Braintree", { pending: true });
    await Bun.sleep(2);
    await add("payments use Adyen");
    let called = false;
    await retireReplaced(db, "p", async () => { called = true; return { replaced: [], repeated: [] }; });
    expect(called).toBe(false);
    db.close();
  });

  test("a repeat is retired in favour of the older memory, and can be brought back", async () => {
    const { db, add } = await setup();
    const known = await add("payments use Adyen");
    const repeat = await add("Adyen handles payments", { pending: true });
    await retireReplaced(db, "p", async () => ({ replaced: [], repeated: [{ older: 0, newer: 0 }] }));
    expect((await listReplaced(db, "p")).map((r) => [r.id, r.replacement])).toEqual([[repeat, "payments use Adyen"]]);
    expect((await searchGrep(db, "p", "payments", 5)).map((m) => m.id)).toEqual([known]);
    expect(await restoreMemory(db, repeat)).toBe(true);
    db.close();
  });

  test("a change Claude already saved replaces the old fact, not its repeat", async () => {
    const { db, add } = await setup();
    await add("payments use Braintree");
    await Bun.sleep(2);
    await add("payments use Adyen");
    await add("payments moved to Adyen", { pending: true });
    await retireReplaced(db, "p", async (older) => ({
      replaced: [{ older: older.indexOf("payments use Braintree"), newer: 0 }],
      repeated: [{ older: older.indexOf("payments use Adyen"), newer: 0 }],
    }));
    const gone = (await listReplaced(db, "p")).map((r) => [r.content, r.replacement]).sort();
    expect(gone).toEqual([["payments moved to Adyen", "payments use Adyen"], ["payments use Braintree", "payments use Adyen"]]);
    db.close();
  });

  test("an answer that calls a pair both replaced and repeated retires only the old one", async () => {
    const { db, add } = await setup();
    const old = await add("payments use Braintree");
    await add("payments use Adyen", { pending: true });
    const pair = { older: 0, newer: 0 };
    await retireReplaced(db, "p", async () => ({ replaced: [pair], repeated: [pair] }));
    expect((await listReplaced(db, "p")).map((r) => r.id)).toEqual([old]);
    db.close();
  });

  test("a vouched-for memory is never replaced, but a repeat of it is dropped", async () => {
    for (const trust of ["proven", "canonical"]) {
      const { db, add } = await setup();
      await add("payments use Adyen", { trust });
      const repeat = await add("Adyen handles payments", { pending: true });
      const pair = { older: 0, newer: 0 };
      await retireReplaced(db, "p", async () => ({ replaced: [pair], repeated: [] }));
      expect(await listReplaced(db, "p")).toEqual([]);
      await db.execute("UPDATE memories SET replacement_pending = 1 WHERE id = ?", [repeat]);
      await retireReplaced(db, "p", async () => ({ replaced: [], repeated: [pair] }));
      expect((await listReplaced(db, "p")).map((r) => r.id)).toEqual([repeat]);
      db.close();
    }
  });

  test("never offers unrelated or same-batch memories", async () => {
    const { db, add } = await setup();
    await add("unrelated", { embedding: FAR });
    for (const content of ["one", "two"]) await add(content, { pending: true });
    let called = false;
    await retireReplaced(db, "p", async () => { called = true; return { replaced: [], repeated: [] }; });
    expect(called).toBe(false);
    db.close();
  });
});

describe("reading the model's answer", () => {
  test("replacements: maps offered numbers and drops everything else", () => {
    expect(parseReplaced('{"replaced":[{"older":1,"newer":2}]}', 3, 2)).toEqual([{ older: 0, newer: 1 }]);
    expect(parseReplaced('Sure! {"replaced":[{"older":3,"newer":1}]}', 3, 2)).toEqual([{ older: 2, newer: 0 }]);
    expect(parseReplaced('{"replaced":[{"older":4,"newer":1},{"older":1,"newer":3},{"older":"1","newer":1},{"older":1},null,1]}', 3, 2)).toEqual([]);
    expect(parseReplaced('{"replaced":"all"}', 3, 2)).toEqual([]);
    expect(() => parseReplaced("none", 3, 2)).toThrow();
  });

  test("repeats: only a fact said to add nothing counts", () => {
    const facts = [
      { newer: 1, older: 2, only_in_newer: [], verdict: "same" },
      { newer: 2, older: 1, only_in_newer: ["a reason"], verdict: "same" },
      { newer: 2, older: 1, only_in_newer: [], verdict: "new" },
      { newer: 2, older: 1, verdict: "same" },
      { newer: 9, older: 1, only_in_newer: [], verdict: "same" }, null,
    ];
    expect(parseRepeated(JSON.stringify({ facts }), 3, 2)).toEqual([{ older: 1, newer: 0 }]);
    expect(parseRepeated('{"facts":{}}', 3, 2)).toEqual([]);
    const contradicted = [{ newer: 1, older: 2, only_in_newer: [], verdict: "same" }, { newer: 1, older: 1, only_in_newer: ["done"], verdict: "new" }];
    expect(parseRepeated(JSON.stringify({ facts: contradicted }), 3, 2)).toEqual([]);
    expect(parseRepeated("not JSON", 3, 2)).toEqual([]);
  });
});

describe("tasks that are still open", () => {
  test("only a task with a part left to do counts", () => {
    const facts = [
      { older: 1, kind: "task", still_open: ["connect it"] },
      { older: 2, kind: "task", still_open: [] },
      { older: 3, kind: "fact", still_open: ["a plan"] },
      { older: 9, kind: "task", still_open: ["x"] }, { older: 2, kind: "task" }, null,
    ];
    expect([...parseOpenTasks(JSON.stringify({ facts }), 3)]).toEqual([0]);
    expect(() => parseOpenTasks("not JSON", 3)).toThrow();
  });

  const older = ["Uploads go to S3", "retryUpload() still has to be connected", "The limit is 5 MB"];
  const replaced = { replaced: [{ older: 2, newer: 1 }, { older: 3, newer: 1 }] };
  const answering = async (openTasks: string) => {
    const saved = { fetch: globalThis.fetch, key: process.env.APSOLUT_CORTEX_ANTHROPIC_API_KEY };
    const asked: string[] = [];
    process.env.APSOLUT_CORTEX_ANTHROPIC_API_KEY = "test";
    globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
      const body = String(init.body);
      asked.push(body);
      const text = body.includes("still_open") ? openTasks : body.includes("only_in_newer") ? '{"facts":[]}' : JSON.stringify(replaced);
      return Response.json({ id: "m", type: "message", role: "assistant", model: "m", stop_reason: "end_turn", content: [{ type: "text", text }], usage: { input_tokens: 1, output_tokens: 1 } });
    }) as unknown as typeof fetch;
    try {
      return { answer: await compareFacts(older, ["The limit is 20 MB"]), asked };
    } finally {
      globalThis.fetch = saved.fetch;
      if (saved.key === undefined) delete process.env.APSOLUT_CORTEX_ANTHROPIC_API_KEY;
      else process.env.APSOLUT_CORTEX_ANTHROPIC_API_KEY = saved.key;
    }
  };

  test("an open task stays while the outdated fact beside it is replaced", async () => {
    const { answer, asked } = await answering('{"facts":[{"older":1,"kind":"task","still_open":["connect it"]},{"older":2,"kind":"fact","still_open":[]}]}');
    expect(answer).toEqual({ replaced: [{ older: 2, newer: 0 }], repeated: [] });
    expect(asked.at(-1)).not.toContain("Uploads go to S3");
  });

  test("an unreadable answer postpones the whole comparison", async () => {
    expect((await answering("no idea")).answer).toBeNull();
  });
});

test("SessionEnd asks for more than Claude Code's 1.5 s default", () => {
  expect(buildHookEntries("x").SessionEnd[0].hooks[0].timeout).toBe(60);
});
