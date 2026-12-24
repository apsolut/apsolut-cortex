#!/usr/bin/env bun
/**
 * Does the model spot which facts were replaced, and which only repeat a known one? Calls the configured provider,
 * so it is run by hand and never in CI:
 *
 *   bun evals/replacements.ts [runs]
 */

import { readFileSync } from "fs";
import { join } from "path";
import { compareFacts } from "../src/compress.js";
import { anthropicKey } from "../src/config.js";

interface Case { id: string; older: string[]; newer: string[]; replaced: Record<string, number>; repeated?: Record<string, number> }

if (!anthropicKey() && !process.env.OLLAMA_HOST) {
  console.error("No provider: set APSOLUT_CORTEX_ANTHROPIC_API_KEY or OLLAMA_HOST.");
  process.exit(1);
}

const runs = Number(process.argv[2] ?? 3);
const cases = readFileSync(join(import.meta.dir, "replacements.jsonl"), "utf-8")
  .split("\n").filter(Boolean).map((l) => JSON.parse(l) as Case);

const total = { expected: 0, found: 0, linked: 0, wrong: 0, repeats: 0, repeatsFound: 0, repeatsWrong: 0, unanswered: 0 };
await Promise.all(cases.map(async (c) => {
  for (let run = 1; run <= runs; run++) {
    const answer = await compareFacts(c.older, c.newer);
    if (!answer) { total.unanswered++; continue; }
    const got = new Map(answer.replaced.map((r) => [String(r.older + 1), r.newer + 1]));
    const missed = Object.keys(c.replaced).filter((o) => !got.has(o));
    const wrong = [...got.keys()].filter((o) => !(o in c.replaced));
    const mislinked = Object.entries(c.replaced).filter(([o, n]) => got.has(o) && got.get(o) !== n);
    total.expected += Object.keys(c.replaced).length;
    total.found += Object.keys(c.replaced).length - missed.length;
    total.linked += Object.keys(c.replaced).length - missed.length - mislinked.length;
    total.wrong += wrong.length;
    const repeats = Object.keys(c.repeated ?? {});
    const said = new Set(answer.repeated.map((r) => String(r.newer + 1)));
    const kept = repeats.filter((n) => !said.has(n));
    const dropped = [...said].filter((n) => !repeats.includes(n));
    total.repeats += repeats.length;
    total.repeatsFound += repeats.length - kept.length;
    total.repeatsWrong += dropped.length;
    if (kept.length || dropped.length) {
      console.log(`${c.id} run ${run}: repeats kept ${kept.join() || "-"}, new facts taken for repeats ${dropped.join() || "-"}`);
    }
    if (missed.length || wrong.length || mislinked.length) {
      console.log(`${c.id} run ${run}: missed ${missed.join() || "-"}, wrongly retired ${wrong.join() || "-"}, linked to the wrong fact ${mislinked.map(([o]) => o).join() || "-"}`);
    }
  }
}));
console.log(`${cases.length} cases x ${runs}: found ${total.found}/${total.expected}, linked correctly ${total.linked}/${total.expected}, wrongly retired ${total.wrong}`);
console.log(`repeats: found ${total.repeatsFound}/${total.repeats}, new facts taken for repeats ${total.repeatsWrong}; no usable answer ${total.unanswered}`);
