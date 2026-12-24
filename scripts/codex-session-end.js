// src/hooks/codex-session-end.ts
import { existsSync as existsSync2, readFileSync as readFileSync2 } from "fs";
import { join as join3 } from "path";

// src/pending-sessions.ts
import { spawn } from "child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "fs";
import { join as join2 } from "path";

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
var noteFor = (sessionId, dir) => join2(dir, `${sessionId.replace(/[^A-Za-z0-9_-]/g, "_")}.json`);
function addPending(session, dir = PENDING_DIR) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(noteFor(session.session_id, dir), JSON.stringify(session));
}
function saveInBackground(session, cli = process.argv[1]) {
  const child = spawn(process.execPath, [cli, "hook:session-end"], {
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
  if (session_id && cwd && transcript_path && existsSync2(join3(cwd, ".apsolut-cortex", "project.json"))) {
    const session = { session_id, cwd, transcript_path };
    addPending(session);
    saveInBackground(session);
  }
} catch (e) {
  process.stderr.write(`[apsolut-cortex] codex-session-end error: ${e}
`);
}
