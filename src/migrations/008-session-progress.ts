/**
 * Migration 008 — session progress.
 *
 * `compressed_to` is the transcript line compression has reached. It was a file
 * deleted at SessionEnd, so a resumed session was compressed again from line 0.
 *
 * `replacement_pending` marks a memory not yet compared with older ones, so a
 * crash or an unreachable provider postpones that check instead of losing it.
 */

import type { Client } from "@libsql/client";
import type { Migration } from "./runner.js";

const migration: Migration = {
  name: "008-session-progress",

  async up(client: Client) {
    const has = async (table: string, column: string) =>
      (await client.execute(`PRAGMA table_info(${table})`)).rows.some((r) => r.name === column);

    if (!(await has("sessions", "compressed_to"))) {
      await client.execute("ALTER TABLE sessions ADD COLUMN compressed_to INTEGER NOT NULL DEFAULT 0");
    }
    if (!(await has("memories", "replacement_pending"))) {
      await client.execute("ALTER TABLE memories ADD COLUMN replacement_pending INTEGER NOT NULL DEFAULT 0");
    }
  },
};

export default migration;
