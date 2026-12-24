/**
 * Codex hook: SessionEnd. Hands the session to a background process, because
 * Codex stops this hook after 3 seconds.
 *
 * Input: { session_id, cwd, transcript_path }
 */

import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { addPending, saveInBackground } from "../pending-sessions.js";

try {
  const { session_id, cwd, transcript_path } = JSON.parse(readFileSync(0, "utf-8"));
  if (session_id && cwd && transcript_path && existsSync(join(cwd, ".apsolut-cortex", "project.json"))) {
    const session = { session_id, cwd, transcript_path };
    addPending(session);
    saveInBackground(session);
  }
} catch (e) {
  process.stderr.write(`[apsolut-cortex] codex-session-end error: ${e}\n`);
}
