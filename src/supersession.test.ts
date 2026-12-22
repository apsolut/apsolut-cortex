/** Replaced memories leave every read path, stay recoverable, and are never retired on a guess. */

import { describe, test, expect } from "bun:test";
import { createClient, type Client } from "@libsql/client";
import { runMigrations } from "./migrations/runner.js";
import {
  upsertProject, insertMemory, supersedeMemory, restoreMemory, deleteMemory,
  searchBM25, searchVector, searchGrep, findDuplicate,
} from "./db.js";
import { retireReplaced } from "./reconcile.js";
import { parseReplaced } from "./compress.js";
import { buildHookEntries } from "./hook-settings.js";

const VEC = new Float32Array(384).fill(1 / Math.sqrt(384));
const FAR = new Float32Array(384).map((_, i) => (i % 2 ? 1 : -1) / Math.sqrt(384));

async function setup() {
  const db = createClient({ url: ":memory:" });
  await runMigrations(db);
  await upsertProject(db, { id: "p", name: "p" });
  await upsertProject(db, { id: "other", name: "other" });
  const add = (content: string, opts: { project?: string; trust?: string; embedding?: Float32Array } = {}) =>
    insertMemory(db, {
      project_id: opts.project ?? "p", tier: "semantic", category: "fact",
      trust: opts.trust ?? "observed", content, context: null, source: "test",
      embedding: opts.embedding ?? VEC, weight: 1, session_id: null,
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
    db.close();
  });
});

describe("retireReplaced", () => {
  test("retires only the pairs the judge names", async () => {
    const { db, add } = await setup();
    const a = await add("payments use Braintree");
    const b = await add("payments are in minor units");
    const id = await add("payments use Adyen");
    const retired = await retireReplaced(db, "p", [{ id, content: "payments use Adyen", embedding: VEC }],
      async (pairs) => pairs.flatMap((p, i) => (p.older.includes("Braintree") ? [i, i] : [])));
    expect(retired).toBe(1);
    const left = (await searchGrep(db, "p", "payments", 5)).map((m) => m.id);
    expect(left).not.toContain(a);
    expect(left).toContain(b);
    db.close();
  });

  test("never offers vouched-for, unrelated or same-batch memories", async () => {
    const { db, add } = await setup();
    await add("canonical", { trust: "canonical" });
    await add("proven", { trust: "proven" });
    await add("unrelated", { embedding: FAR });
    const batch = await Promise.all(["one", "two"].map(async (content) => ({
      id: await add(content), content, embedding: VEC,
    })));
    let called = false;
    await retireReplaced(db, "p", batch, async () => { called = true; return [0]; });
    expect(called).toBe(false);
    db.close();
  });
});

describe("parseReplaced", () => {
  test("maps offered pair numbers and drops everything else", () => {
    expect(parseReplaced('{"replaced":[1,3]}', 3)).toEqual([0, 2]);
    expect(parseReplaced('Sure! {"replaced":[2]}', 3)).toEqual([1]);
    expect(parseReplaced('{"replaced":[0,4,-1,1.5,"2"]}', 3)).toEqual([]);
    expect(parseReplaced('{"replaced":"all"}', 3)).toEqual([]);
    expect(() => parseReplaced("none", 3)).toThrow();
  });
});

test("SessionEnd asks for more than Claude Code's 1.5 s default", () => {
  expect(buildHookEntries("x").SessionEnd[0].hooks[0].timeout).toBe(60);
});
