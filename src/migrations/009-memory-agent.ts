/**
 * Migration 009 — which assistant saved a memory.
 *
 * Several assistants can share one project's memory. NULL means unknown, which
 * covers everything stored before this migration.
 */

import type { Client } from "@libsql/client";
import type { Migration } from "./runner.js";

const migration: Migration = {
  name: "009-memory-agent",

  async up(client: Client) {
    const columns = await client.execute("PRAGMA table_info(memories)");
    if (!columns.rows.some((r) => r.name === "agent")) {
      await client.execute("ALTER TABLE memories ADD COLUMN agent TEXT");
    }
  },
};

export default migration;
