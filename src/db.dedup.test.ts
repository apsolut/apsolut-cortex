/**
 * Insert-time dedup must never swallow a changed fact.
 *
 * Every pair here shares one synthetic embedding, so similarity is 1.0 and the
 * vector check alone would always merge. No model download needed in CI.
 */

import { describe, test, expect } from "bun:test";
import { createClient } from "@libsql/client";
import { runMigrations } from "./migrations/runner.js";
import { upsertProject, insertMemory, findDuplicate } from "./db.js";

const VEC = new Float32Array(384).fill(1 / Math.sqrt(384));

async function duplicateOf(stored: string[], incoming: string): Promise<string | null> {
  const db = createClient({ url: ":memory:" });
  await runMigrations(db);
  await upsertProject(db, { id: "p-1", name: "test" });
  const byId = new Map<string, string>();
  for (const content of stored) {
    const id = await insertMemory(db, {
      project_id: "p-1", tier: "semantic", category: "fact", trust: "observed",
      content, context: null, source: "test", embedding: VEC, weight: 1, session_id: null,
    });
    byId.set(id, content);
  }
  const dup = await findDuplicate(db, "p-1", VEC, incoming);
  db.close();
  return dup ? byId.get(dup.id)! : null;
}

describe("findDuplicate keeps changed facts", () => {
  const changed: Array<[string, string, string]> = [
    ["always/never", "Always squash commits before merging", "Never squash commits before merging"],
    ["enabled/disabled", "Feature flags are enabled by default", "By default, feature flags are now disabled"],
    ["number", "Tokens expire after 15 minutes", "Session tokens now expire after 60 minutes"],
    ["added number", "Tokens expire quickly", "Tokens expire quickly, after 15 minutes"],
    ["version", "The app targets Node v20.1", "The app targets Node v24.0"],
    ["swapped name", "Deploy the frontend to Vercel from main", "Deploy the frontend to Netlify from main"],
    ["swapped name, reworded", "Card payments go through Braintree", "Card payments now go through Adyen"],
    ["contraction", "Do commit generated files", "Don't commit generated files to the repo"],
    ["curly apostrophe", "Do commit generated files", "Don’t commit generated files to the repo"],
    ["no longer", "We use Redis for sessions", "We no longer use Redis for sessions"],
    ["swapped order", "Run lint before tests", "Run tests before lint"],
    ["swapped phrases", "Prefer small composed functions over deep class trees", "Prefer deep class trees over small composed functions"],
  ];
  for (const [name, a, b] of changed) {
    test(name, async () => {
      expect(await duplicateOf([a], b)).toBeNull();
      expect(await duplicateOf([b], a)).toBeNull();
    });
  }
});

describe("findDuplicate still merges restatements", () => {
  const same: Array<[string, string, string]> = [
    ["identical", "Use pnpm for installs", "Use pnpm for installs"],
    ["case and punctuation", "Use pnpm for installs", "use `pnpm` for installs."],
    ["reworded", "Use pnpm for installs in this repo", "In this repo, installs should use pnpm"],
  ];
  for (const [name, a, b] of same) {
    test(name, async () => expect(await duplicateOf([a], b)).toBe(a));
  }

  test("an addition is kept, a shortened restatement is not", async () => {
    const short = "Deploy the docs from main";
    const long = "Deploy the docs from main once legal approves";
    expect(await duplicateOf([short], long)).toBeNull();
    expect(await duplicateOf([long], short)).toBe(long);
  });

  test("looks past a conflicting neighbour to a real duplicate", async () => {
    const real = "Never squash commits before merging";
    expect(await duplicateOf(["Always squash commits before merging", real], real)).toBe(real);
  });
});
