/**
 * Sessions whose saving was handed to a background process.
 *
 * Codex gives its session-end hook 3 seconds, too short for compression. The
 * hook leaves a note here and starts a detached process, which removes the note
 * once the session is saved. A note that is still there means it was cut off or
 * had no provider, so the next session start tries again.
 */

import { spawn } from "child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "fs";
import { join } from "path";
import { CORTEX_DIR } from "./paths.js";

export const PENDING_DIR = join(CORTEX_DIR, "pending");
/** Long enough that a save still running is not started twice. */
const RETRY_AFTER_MS = 2 * 60_000;

export interface EndedSession {
  session_id: string;
  cwd: string;
  transcript_path: string;
}

const noteFor = (sessionId: string, dir: string) => join(dir, `${sessionId.replace(/[^A-Za-z0-9_-]/g, "_")}.json`);

export function addPending(session: EndedSession, dir = PENDING_DIR): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(noteFor(session.session_id, dir), JSON.stringify(session));
}

export function clearPending(sessionId: string, dir = PENDING_DIR): void {
  rmSync(noteFor(sessionId, dir), { force: true });
}

/** Sessions of this project to try again. Each is claimed, so two starts do not both take it. */
export function takeStalePending(cwd: string, now = Date.now(), dir = PENDING_DIR): EndedSession[] {
  if (!existsSync(dir)) return [];
  const stale: EndedSession[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    try {
      if (now - statSync(path).mtimeMs < RETRY_AFTER_MS) continue;
      const session = JSON.parse(readFileSync(path, "utf-8")) as EndedSession;
      if (session.cwd !== cwd) continue;
      utimesSync(path, now / 1000, now / 1000);
      stale.push(session);
    } catch { /* unreadable or just removed: leave it */ }
  }
  return stale;
}

/** Runs the normal session-end work in a process that outlives this one. */
export function saveInBackground(session: EndedSession, cli = process.argv[1]): void {
  const child = spawn(process.execPath, [cli, "hook:session-end"], {
    detached: true,
    stdio: ["pipe", "ignore", "ignore"],
    windowsHide: true,
  });
  child.on("error", () => {});
  child.stdin?.end(JSON.stringify(session));
  child.unref();
}
