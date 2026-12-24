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
import { basename, dirname, extname, join } from "path";
import { CORTEX_DIR } from "./paths.js";

export const PENDING_DIR = join(CORTEX_DIR, "pending");
/** Long enough that a save still running is not started twice. */
const RETRY_AFTER_MS = 2 * 60_000;
const GIVE_UP_AFTER_MS = 30 * 24 * 60 * 60_000;

export interface EndedSession {
  session_id: string;
  cwd: string;
  transcript_path: string;
  project_id: string;
  ended_at: number;
}

const noteFor = (sessionId: string, dir: string) => join(dir, `${sessionId.replace(/[^A-Za-z0-9_-]/g, "_")}.json`);

export function addPending(session: EndedSession, dir = PENDING_DIR): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(noteFor(session.session_id, dir), JSON.stringify(session));
}

export function clearPending(sessionId: string, dir = PENDING_DIR): void {
  rmSync(noteFor(sessionId, dir), { force: true });
}

/**
 * The session of this project that has waited longest, and how many are unsaved
 * in all. It is claimed, so two starts do not both take it. Only one is handed
 * out, because saving several at once locks the database.
 */
export function takeStalePending(projectId: string, now = Date.now(), dir = PENDING_DIR): { next?: EndedSession; unsaved: number } {
  if (!existsSync(dir)) return { unsaved: 0 };
  const stale: Array<{ path: string; tried: number; session: EndedSession }> = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    try {
      const tried = statSync(path).mtimeMs;
      if (now - tried < RETRY_AFTER_MS) continue;
      const session = JSON.parse(readFileSync(path, "utf-8")) as EndedSession;
      if (session.project_id !== projectId) continue;
      if (now - session.ended_at > GIVE_UP_AFTER_MS) rmSync(path, { force: true });
      else stale.push({ path, tried, session });
    } catch { /* unreadable or just removed: leave it */ }
  }
  const next = stale.sort((a, b) => a.tried - b.tried)[0];
  if (next) {
    try { utimesSync(next.path, now / 1000, now / 1000); } catch { /* just saved by another process */ }
  }
  return { next: next?.session, unsaved: stale.length };
}

/** The hook may run through the CLI or, in the Claude Code plugin, as its own script. */
export function sessionEndCommand(entry: string): string[] {
  const name = basename(entry);
  return /^(session-start|session-end|codex-session-end)\.[jt]s$/.test(name)
    ? [join(dirname(entry), `session-end${extname(name)}`)]
    : [entry, "hook:session-end"];
}

/** Runs the normal session-end work in a process that outlives this one. */
export function saveInBackground(session: EndedSession): void {
  const child = spawn(process.execPath, sessionEndCommand(process.argv[1]), {
    detached: true,
    stdio: ["pipe", "ignore", "ignore"],
    windowsHide: true,
  });
  child.on("error", () => {});
  child.stdin?.end(JSON.stringify(session));
  child.unref();
}
