// src/hooks/codex-session-end.ts
import { existsSync as existsSync2, readFileSync as readFileSync2 } from "fs";
import { join as join3 } from "path";

// src/pending-sessions.ts
import { spawn } from "child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "fs";
import { basename, dirname, extname, join as join2 } from "path";

// src/paths.ts
import { homedir } from "os";
import { join } from "path";
var CORTEX_DIR = join(homedir(), ".apsolut-cortex");
var DB_PATH = join(CORTEX_DIR, "memory.db");
var REGISTRY_PATH = join(CORTEX_DIR, "registry.json");
var MODELS_DIR = join(CORTEX_DIR, "models");

// src/pending-sessions.ts
var PENDING_DIR = join2(CORTEX_DIR, "pending");
var RETRY_AFTER_MS = 2 * 60000;
var GIVE_UP_AFTER_MS = 30 * 24 * 60 * 60000;
var noteFor = (sessionId, dir) => join2(dir, `${sessionId.replace(/[^A-Za-z0-9_-]/g, "_")}.json`);
function addPending(session, dir = PENDING_DIR) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(noteFor(session.session_id, dir), JSON.stringify(session));
}
function sessionEndCommand(entry) {
  const name = basename(entry);
  return /^(session-start|session-end|codex-session-end)\.[jt]s$/.test(name) ? [join2(dirname(entry), `session-end${extname(name)}`)] : [entry, "hook:session-end"];
}
function saveInBackground(session) {
  const child = spawn(process.execPath, sessionEndCommand(process.argv[1]), {
    detached: true,
    stdio: ["pipe", "ignore", "ignore"],
    windowsHide: true
  });
  child.on("error", () => {});
  child.stdin?.end(JSON.stringify(session));
  child.unref();
}

// src/hooks/codex-session-end.ts
try {
  const { session_id, cwd, transcript_path } = JSON.parse(readFileSync2(0, "utf-8"));
  const projectFile = join3(cwd ?? "", ".apsolut-cortex", "project.json");
  if (session_id && cwd && transcript_path && existsSync2(projectFile)) {
    const { id: project_id } = JSON.parse(readFileSync2(projectFile, "utf-8"));
    const session = { session_id, cwd, transcript_path, project_id, ended_at: Date.now() };
    addPending(session);
    saveInBackground(session);
  }
} catch (e) {
  process.stderr.write(`[apsolut-cortex] codex-session-end error: ${e}
`);
}
