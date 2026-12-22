/**
 * Migration 007 — supersession.
 *
 * A replaced fact used to be either deleted or left competing with its
 * replacement. `valid_to` marks when it stopped being true and
 * `superseded_by` names what replaced it. NULL valid_to means current.
 */

import type { Client } from "@libsql/client";
import type { Migration } from "./runner.js";

const migration: Migration = {
  name: "007-supersession",

  async up(client: Client) {
    const cols = await client.execute("PRAGMA table_info(memories)");
    const have = new Set(cols.rows.map((r) => r.name as string));

    if (!have.has("valid_to")) {
      await client.execute("ALTER TABLE memories ADD COLUMN valid_to INTEGER");
    }
    if (!have.has("superseded_by")) {
      await client.execute("ALTER TABLE memories ADD COLUMN superseded_by TEXT");
    }
    await client.execute(
      "CREATE INDEX IF NOT EXISTS idx_mem_superseded_by ON memories(superseded_by)"
    );
  },
};

export default migration;
