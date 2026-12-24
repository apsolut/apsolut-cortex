var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, {
      get: all[name],
      enumerable: true,
      configurable: true
    });
};
var __esm = (fn, res, err) => () => {
  if (fn)
    try {
      res = fn(fn = 0);
    } catch (e) {
      err = [e];
    }
  if (err)
    throw err[0];
  return res;
};

// src/privacy.ts
var exports_privacy = {};
__export(exports_privacy, {
  parseRedacted: () => parseRedacted,
  stripPrivate: () => stripPrivate
});
function redactSecrets(text) {
  return text.replace(SECRETS, REDACTED).replace(BEARER, `$1${REDACTED}`).replace(URL_PASSWORD, `$1${REDACTED}`).replace(ENV_SECRET, `$1${REDACTED}`);
}
function parseRedacted(json) {
  return JSON.parse(json, (_key, value) => typeof value === "string" ? redactSecrets(value) : value);
}
function stripPrivate(text) {
  let result = text;
  let start;
  while ((start = result.toLowerCase().indexOf("<private>")) !== -1) {
    const end = result.toLowerCase().indexOf("</private>", start);
    if (end === -1) {
      result = result.slice(0, start);
      break;
    }
    result = result.slice(0, start) + result.slice(end + "</private>".length);
  }
  const stripped = redactSecrets(result).trim();
  return stripped.length > 0 ? stripped : null;
}
var REDACTED = "[redacted]", SECRETS, BEARER, URL_PASSWORD, ENV_SECRET;
var init_privacy = __esm(() => {
  SECRETS = new RegExp([
    "-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----(?:[\\s\\S]*?-----END [A-Z ]{0,30}PRIVATE KEY-----|[\\s\\S]*)",
    "(?<![A-Za-z0-9_-])(?:" + [
      "sk-(?:ant|proj|svcacct|admin|or)-[A-Za-z0-9_-]{8,}",
      "sk-[A-Za-z0-9]{20,}",
      "[sr]k_(?:live|test)_[A-Za-z0-9]{8,}",
      "gh[pousr]_[A-Za-z0-9]{12,}",
      "github_pat_[A-Za-z0-9_]{12,}",
      "glpat-[A-Za-z0-9_-]{12,}",
      "(?:AKIA|ASIA)[0-9A-Z]{16}",
      "npm_[A-Za-z0-9]{20,}",
      "xox[abeoprs]-[A-Za-z0-9-]{10,}",
      "AIza[A-Za-z0-9_-]{30,}",
      "hf_[A-Za-z0-9]{20,}",
      "ops_eyJ[A-Za-z0-9_-]{10,}",
      "eyJ[A-Za-z0-9_-]{8,}\\.eyJ[A-Za-z0-9_-]{8,}(?:\\.[A-Za-z0-9_-]*)?"
    ].join("|") + ")"
  ].join("|"), "g");
  BEARER = /\b(Bearer\s+)[A-Za-z0-9._~+/-]{20,}=*/gi;
  URL_PASSWORD = /\b([a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@"']{0,100}:)[^\s@/"']{1,200}(?=@)/gi;
  ENV_SECRET = /\b([A-Z0-9_]{0,60}(?:API_?KEY|ACCESS_KEY|SECRET_KEY|PRIVATE_KEY|AUTH_KEY|SECRET|TOKEN|PASSWORD|PASSWD)\\?["']?\s{0,3}[=:]\s{0,3}\\?["']?)(?!op:\/\/|process\.|import\.|os\.)[^\s"'\\$<>{}()[\],;]{8,}/g;
});

// src/buffer.ts
var exports_buffer = {};
__export(exports_buffer, {
  readScanCursor: () => readScanCursor,
  writeScanCursor: () => writeScanCursor
});
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync
} from "fs";
import { join } from "path";
import { homedir } from "os";
function ensureDir() {
  if (!existsSync(BUFFER_DIR))
    mkdirSync(BUFFER_DIR, { recursive: true });
}
function readScanCursor(sessionId) {
  const path = join(BUFFER_DIR, `${sessionId}.scan`);
  if (!existsSync(path))
    return 0;
  try {
    const n = parseInt(readFileSync(path, "utf-8").trim(), 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}
function writeScanCursor(sessionId, msgCount) {
  ensureDir();
  try {
    writeFileSync(join(BUFFER_DIR, `${sessionId}.scan`), String(msgCount));
  } catch {}
}
var BUFFER_DIR, LOCK_TTL_MS;
var init_buffer = __esm(() => {
  BUFFER_DIR = join(homedir(), ".apsolut-cortex", "buffer");
  LOCK_TTL_MS = 5 * 60 * 1000;
});

// src/config.ts
function envNum(key, fallback) {
  const val = process.env[key];
  if (val === undefined)
    return fallback;
  const parsed = Number(val);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}
function envStr(key, fallback) {
  const val = process.env[key]?.trim();
  return val ? val : fallback;
}
var CORTEX_ANTHROPIC_MODEL, CORTEX_OLLAMA_MODEL, CORTEX_DUPLICATE_THRESHOLD, CORTEX_RELATED_THRESHOLD, CORTEX_DECAY_DAYS, CORTEX_DECAY_OBSERVED, CORTEX_DECAY_VALIDATED, CORTEX_PRUNE_WEIGHT, CORTEX_RRF_K, CORTEX_MMR_LAMBDA, CORTEX_SEARCH_LIMIT_MAX, CORTEX_SEARCH_MULTIPLIER, CORTEX_WEIGHT_ALPHA, CORTEX_PROMOTE_WEIGHT, CORTEX_PROMOTE_USES, CORTEX_BUMP_BOOST, CORTEX_WEIGHT_CAP, CORTEX_CORRECTION_WEIGHT, CORTEX_MANUAL_WEIGHT, CORTEX_RAW_RETENTION_DAYS, CORTEX_UNPROCESSED_BATCH, CORTEX_RECALL_TOKEN_BUDGET, CORTEX_OBSERVE_THRESHOLD, CORTEX_OBSERVE_BLOCK_MULT, CORTEX_REFLECT_THRESHOLD, CORTEX_INJECT_MIN_WEIGHT;
var init_config = __esm(() => {
  CORTEX_ANTHROPIC_MODEL = envStr("APSOLUT_CORTEX_ANTHROPIC_MODEL", "claude-haiku-4-5-20251001");
  CORTEX_OLLAMA_MODEL = envStr("APSOLUT_CORTEX_OLLAMA_MODEL", "qwen2.5-coder:7b");
  CORTEX_DUPLICATE_THRESHOLD = envNum("APSOLUT_CORTEX_DUPLICATE_THRESHOLD", 0.92);
  CORTEX_RELATED_THRESHOLD = envNum("APSOLUT_CORTEX_RELATED_THRESHOLD", 0.35);
  CORTEX_DECAY_DAYS = envNum("APSOLUT_CORTEX_DECAY_DAYS", 7);
  CORTEX_DECAY_OBSERVED = envNum("APSOLUT_CORTEX_DECAY_OBSERVED", 0.95);
  CORTEX_DECAY_VALIDATED = envNum("APSOLUT_CORTEX_DECAY_VALIDATED", 0.98);
  CORTEX_PRUNE_WEIGHT = envNum("APSOLUT_CORTEX_PRUNE_WEIGHT", 0.1);
  CORTEX_RRF_K = envNum("APSOLUT_CORTEX_RRF_K", 60);
  CORTEX_MMR_LAMBDA = envNum("APSOLUT_CORTEX_MMR_LAMBDA", 0.9);
  CORTEX_SEARCH_LIMIT_MAX = envNum("APSOLUT_CORTEX_SEARCH_LIMIT_MAX", 10);
  CORTEX_SEARCH_MULTIPLIER = envNum("APSOLUT_CORTEX_SEARCH_MULTIPLIER", 2);
  CORTEX_WEIGHT_ALPHA = envNum("APSOLUT_CORTEX_WEIGHT_ALPHA", 0.3);
  CORTEX_PROMOTE_WEIGHT = envNum("APSOLUT_CORTEX_PROMOTE_WEIGHT", 1.4);
  CORTEX_PROMOTE_USES = envNum("APSOLUT_CORTEX_PROMOTE_USES", 3);
  CORTEX_BUMP_BOOST = envNum("APSOLUT_CORTEX_BUMP_BOOST", 0.1);
  CORTEX_WEIGHT_CAP = envNum("APSOLUT_CORTEX_WEIGHT_CAP", 3);
  CORTEX_CORRECTION_WEIGHT = envNum("APSOLUT_CORTEX_CORRECTION_WEIGHT", 1.5);
  CORTEX_MANUAL_WEIGHT = envNum("APSOLUT_CORTEX_MANUAL_WEIGHT", 1.2);
  CORTEX_RAW_RETENTION_DAYS = envNum("APSOLUT_CORTEX_RAW_RETENTION_DAYS", 90);
  CORTEX_UNPROCESSED_BATCH = envNum("APSOLUT_CORTEX_UNPROCESSED_BATCH", 50);
  CORTEX_RECALL_TOKEN_BUDGET = envNum("APSOLUT_CORTEX_RECALL_TOKEN_BUDGET", 4000);
  CORTEX_OBSERVE_THRESHOLD = envNum("APSOLUT_CORTEX_OBSERVE_THRESHOLD", 30000);
  CORTEX_OBSERVE_BLOCK_MULT = envNum("APSOLUT_CORTEX_OBSERVE_BLOCK_MULT", 1.2);
  CORTEX_REFLECT_THRESHOLD = envNum("APSOLUT_CORTEX_REFLECT_THRESHOLD", 40000);
  CORTEX_INJECT_MIN_WEIGHT = envNum("APSOLUT_CORTEX_INJECT_MIN_WEIGHT", 0.5);
});

// src/dedup.ts
var NEGATIONS, FILLER;
var init_dedup = __esm(() => {
  NEGATIONS = new Set([
    "no",
    "not",
    "never",
    "cannot",
    "without",
    "avoid",
    "stop",
    "stopped",
    "dont",
    "doesnt",
    "didnt",
    "isnt",
    "arent",
    "wasnt",
    "wont",
    "cant",
    "shouldnt",
    "mustnt",
    "neither",
    "nor",
    "longer"
  ]);
  FILLER = new Set([
    "a",
    "an",
    "the",
    "this",
    "that",
    "these",
    "those",
    "it",
    "its",
    "we",
    "our",
    "is",
    "are",
    "was",
    "were",
    "be",
    "been",
    "has",
    "have",
    "do",
    "does",
    "should",
    "must",
    "will",
    "can",
    "and",
    "then",
    "so",
    "now",
    "in",
    "of",
    "for",
    "to",
    "by",
    "with",
    "where",
    "which",
    "when",
    "there",
    "use",
    "uses"
  ]);
});

// src/migrations/001-initial-schema.ts
var migration, _001_initial_schema_default;
var init__001_initial_schema = __esm(() => {
  migration = {
    name: "001-initial-schema",
    async up(client) {
      await client.executeMultiple(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
      PRAGMA cache_size = -32000;

      CREATE TABLE IF NOT EXISTS projects (
        id           TEXT PRIMARY KEY,
        name         TEXT NOT NULL,
        path         TEXT,
        created_at   INTEGER NOT NULL,
        last_session INTEGER
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id                 TEXT PRIMARY KEY,
        project_id         TEXT NOT NULL REFERENCES projects(id),
        started_at         INTEGER NOT NULL,
        ended_at           INTEGER,
        summary            TEXT,
        memories_injected  INTEGER NOT NULL DEFAULT 0,
        memories_stored    INTEGER NOT NULL DEFAULT 0,
        tool_failures      INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_project
        ON sessions(project_id, started_at DESC);

      CREATE TABLE IF NOT EXISTS observations (
        id          TEXT PRIMARY KEY,
        session_id  TEXT NOT NULL REFERENCES sessions(id),
        project_id  TEXT NOT NULL,
        tool_name   TEXT,
        content     TEXT NOT NULL,
        category    TEXT,
        created_at  INTEGER NOT NULL,
        promoted    INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_obs_session ON observations(session_id);
      CREATE INDEX IF NOT EXISTS idx_obs_project ON observations(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS memories (
        id           TEXT PRIMARY KEY,
        project_id   TEXT NOT NULL,
        tier         TEXT NOT NULL DEFAULT 'semantic',
        category     TEXT NOT NULL DEFAULT 'insight',
        trust        TEXT NOT NULL DEFAULT 'observed',
        content      TEXT NOT NULL,
        context      TEXT,
        source       TEXT NOT NULL DEFAULT 'manual',
        embedding    F32_BLOB(384),
        weight       REAL NOT NULL DEFAULT 1.0,
        used_count   INTEGER NOT NULL DEFAULT 0,
        last_used    INTEGER,
        created_at   INTEGER NOT NULL,
        session_id   TEXT REFERENCES sessions(id),
        flagged      INTEGER NOT NULL DEFAULT 0,
        flag_reason  TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_mem_project ON memories(project_id);
      CREATE INDEX IF NOT EXISTS idx_mem_weight  ON memories(project_id, weight DESC);
      CREATE INDEX IF NOT EXISTS idx_mem_tier    ON memories(project_id, tier);
      CREATE INDEX IF NOT EXISTS idx_mem_trust   ON memories(project_id, trust);
      CREATE INDEX IF NOT EXISTS idx_mem_flagged ON memories(project_id, flagged)
        WHERE flagged = 1;

      CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
        content, context,
        content='memories',
        content_rowid='rowid',
        tokenize='porter ascii'
      );

      CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
        INSERT INTO memories_fts(rowid, content, context)
        VALUES (new.rowid, new.content, COALESCE(new.context, ''));
      END;

      CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE ON memories BEGIN
        INSERT INTO memories_fts(memories_fts, rowid, content, context)
        VALUES ('delete', old.rowid, old.content, COALESCE(old.context, ''));
        INSERT INTO memories_fts(rowid, content, context)
        VALUES (new.rowid, new.content, COALESCE(new.context, ''));
      END;

      CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
        INSERT INTO memories_fts(memories_fts, rowid, content, context)
        VALUES ('delete', old.rowid, old.content, COALESCE(old.context, ''));
      END;

      CREATE TABLE IF NOT EXISTS file_hashes (
        project_id TEXT NOT NULL,
        path       TEXT NOT NULL,
        hash       TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (project_id, path)
      );
    `);
    }
  };
  _001_initial_schema_default = migration;
});

// src/migrations/002-range-linked-memories.ts
var migration2, _002_range_linked_memories_default;
var init__002_range_linked_memories = __esm(() => {
  migration2 = {
    name: "002-range-linked-memories",
    async up(client) {
      const cols = await client.execute("PRAGMA table_info(memories)");
      const have = new Set(cols.rows.map((r) => r.name));
      if (!have.has("source_session_id")) {
        await client.execute("ALTER TABLE memories ADD COLUMN source_session_id TEXT");
      }
      if (!have.has("source_start_msg_idx")) {
        await client.execute("ALTER TABLE memories ADD COLUMN source_start_msg_idx INTEGER");
      }
      if (!have.has("source_end_msg_idx")) {
        await client.execute("ALTER TABLE memories ADD COLUMN source_end_msg_idx INTEGER");
      }
      await client.execute(`CREATE INDEX IF NOT EXISTS idx_mem_source_session
       ON memories(source_session_id, source_start_msg_idx)`);
    }
  };
  _002_range_linked_memories_default = migration2;
});

// src/migrations/003-raw-messages.ts
var migration3, _003_raw_messages_default;
var init__003_raw_messages = __esm(() => {
  migration3 = {
    name: "003-raw-messages",
    async up(client) {
      await client.executeMultiple(`
      CREATE TABLE IF NOT EXISTS raw_messages (
        session_id  TEXT NOT NULL,
        msg_idx     INTEGER NOT NULL,
        role        TEXT NOT NULL,
        content     TEXT NOT NULL,
        created_at  INTEGER NOT NULL,
        PRIMARY KEY (session_id, msg_idx)
      );

      CREATE INDEX IF NOT EXISTS idx_raw_session_time
        ON raw_messages(session_id, created_at);
    `);
    }
  };
  _003_raw_messages_default = migration3;
});

// src/migrations/004-memory-tags.ts
var migration4, _004_memory_tags_default;
var init__004_memory_tags = __esm(() => {
  migration4 = {
    name: "004-memory-tags",
    async up(client) {
      await client.executeMultiple(`
      CREATE TABLE IF NOT EXISTS memory_tags (
        memory_id   TEXT NOT NULL,
        tag         TEXT NOT NULL,
        created_at  INTEGER NOT NULL,
        PRIMARY KEY (memory_id, tag)
      );

      CREATE INDEX IF NOT EXISTS idx_memory_tags_tag
        ON memory_tags(tag, memory_id);
    `);
    }
  };
  _004_memory_tags_default = migration4;
});

// src/migrations/005-observation-prompt-id.ts
var migration5, _005_observation_prompt_id_default;
var init__005_observation_prompt_id = __esm(() => {
  migration5 = {
    name: "005-observation-prompt-id",
    async up(client) {
      const cols = await client.execute("PRAGMA table_info(observations)");
      const have = new Set(cols.rows.map((r) => r.name));
      if (!have.has("prompt_id")) {
        await client.execute("ALTER TABLE observations ADD COLUMN prompt_id TEXT");
      }
      await client.execute("CREATE INDEX IF NOT EXISTS idx_obs_prompt ON observations(prompt_id)");
    }
  };
  _005_observation_prompt_id_default = migration5;
});

// src/migrations/006-decay-clock.ts
var migration6, _006_decay_clock_default;
var init__006_decay_clock = __esm(() => {
  migration6 = {
    name: "006-decay-clock",
    async up(client) {
      const cols = await client.execute("PRAGMA table_info(memories)");
      const hasColumn = cols.rows.some((r) => r.name === "last_decay_at");
      if (!hasColumn) {
        await client.execute("ALTER TABLE memories ADD COLUMN last_decay_at INTEGER");
      }
      await client.executeMultiple(`
      CREATE INDEX IF NOT EXISTS idx_mem_decay
        ON memories(project_id, last_decay_at);

      CREATE INDEX IF NOT EXISTS idx_raw_created
        ON raw_messages(created_at);
    `);
    }
  };
  _006_decay_clock_default = migration6;
});

// src/migrations/007-supersession.ts
var migration7, _007_supersession_default;
var init__007_supersession = __esm(() => {
  migration7 = {
    name: "007-supersession",
    async up(client) {
      const cols = await client.execute("PRAGMA table_info(memories)");
      const have = new Set(cols.rows.map((r) => r.name));
      if (!have.has("valid_to")) {
        await client.execute("ALTER TABLE memories ADD COLUMN valid_to INTEGER");
      }
      if (!have.has("superseded_by")) {
        await client.execute("ALTER TABLE memories ADD COLUMN superseded_by TEXT");
      }
      await client.execute("CREATE INDEX IF NOT EXISTS idx_mem_superseded_by ON memories(superseded_by)");
    }
  };
  _007_supersession_default = migration7;
});

// src/migrations/008-session-progress.ts
var migration8, _008_session_progress_default;
var init__008_session_progress = __esm(() => {
  migration8 = {
    name: "008-session-progress",
    async up(client) {
      const has = async (table, column) => (await client.execute(`PRAGMA table_info(${table})`)).rows.some((r) => r.name === column);
      if (!await has("sessions", "compressed_to")) {
        await client.execute("ALTER TABLE sessions ADD COLUMN compressed_to INTEGER NOT NULL DEFAULT 0");
      }
      if (!await has("memories", "replacement_pending")) {
        await client.execute("ALTER TABLE memories ADD COLUMN replacement_pending INTEGER NOT NULL DEFAULT 0");
      }
    }
  };
  _008_session_progress_default = migration8;
});

// src/migrations/009-memory-agent.ts
var migration9, _009_memory_agent_default;
var init__009_memory_agent = __esm(() => {
  migration9 = {
    name: "009-memory-agent",
    async up(client) {
      const columns = await client.execute("PRAGMA table_info(memories)");
      if (!columns.rows.some((r) => r.name === "agent")) {
        await client.execute("ALTER TABLE memories ADD COLUMN agent TEXT");
      }
    }
  };
  _009_memory_agent_default = migration9;
});

// src/migrations/runner.ts
async function runMigrations(client, migrations = MIGRATIONS) {
  await ensureMigrationsTable(client);
  const preApplied = await getAppliedNames(client);
  if (migrations.every((m) => preApplied.has(m.name))) {
    return { applied: [], skipped: migrations.map((m) => m.name) };
  }
  await acquireLock(client);
  try {
    const applied = await getAppliedNames(client);
    const result = { applied: [], skipped: [] };
    for (const m of migrations) {
      if (applied.has(m.name)) {
        result.skipped.push(m.name);
        continue;
      }
      try {
        await m.up(client);
        await client.execute({
          sql: "INSERT INTO _migrations (name, applied_at) VALUES (?, ?)",
          args: [m.name, Date.now()]
        });
        result.applied.push(m.name);
      } catch (err) {
        throw new Error(`[apsolut-cortex] migration ${m.name} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return result;
  } finally {
    await releaseLock(client);
  }
}
async function ensureMigrationsTable(client) {
  await client.executeMultiple(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL UNIQUE,
      applied_at  INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS _migrations_lock (
      id           INTEGER PRIMARY KEY CHECK (id = 1),
      pid          INTEGER NOT NULL,
      acquired_at  INTEGER NOT NULL
    );
  `);
}
async function getAppliedNames(client) {
  const result = await client.execute("SELECT name FROM _migrations");
  return new Set(result.rows.map((r) => r.name));
}
async function acquireLock(client) {
  const deadline = Date.now() + LOCK_WAIT_MS;
  let holder = null;
  for (;; ) {
    const now = Date.now();
    await client.execute({
      sql: "DELETE FROM _migrations_lock WHERE acquired_at < ?",
      args: [now - LOCK_TIMEOUT_MS]
    });
    try {
      await client.execute({
        sql: "INSERT INTO _migrations_lock (id, pid, acquired_at) VALUES (1, ?, ?)",
        args: [process.pid, now]
      });
      return;
    } catch {
      const held = await client.execute("SELECT pid, acquired_at FROM _migrations_lock WHERE id = 1");
      const row = held.rows[0];
      if (row) {
        holder = `pid ${row.pid} since ${new Date(Number(row.acquired_at)).toISOString()}`;
      }
      if (Date.now() >= deadline)
        break;
      await new Promise((r) => setTimeout(r, LOCK_RETRY_MS));
    }
  }
  throw new Error(`[apsolut-cortex] migration lock still held after ${LOCK_WAIT_MS}ms` + `${holder ? ` (${holder})` : ""}. If this is stale, run: DELETE FROM _migrations_lock;`);
}
async function releaseLock(client) {
  await client.execute("DELETE FROM _migrations_lock WHERE id = 1");
}
var MIGRATIONS, LOCK_TIMEOUT_MS = 30000, LOCK_WAIT_MS = 5000, LOCK_RETRY_MS = 50;
var init_runner = __esm(() => {
  init__001_initial_schema();
  init__002_range_linked_memories();
  init__003_raw_messages();
  init__004_memory_tags();
  init__005_observation_prompt_id();
  init__006_decay_clock();
  init__007_supersession();
  init__008_session_progress();
  init__009_memory_agent();
  MIGRATIONS = [
    _001_initial_schema_default,
    _002_range_linked_memories_default,
    _003_raw_messages_default,
    _004_memory_tags_default,
    _005_observation_prompt_id_default,
    _006_decay_clock_default,
    _007_supersession_default,
    _008_session_progress_default,
    _009_memory_agent_default
  ];
});

// src/keyring.ts
import { createRequire } from "module";
function getDbKey(service = KEYRING_SERVICE, account = KEYRING_ACCOUNT_DB_KEY) {
  if (!_EntryCtor)
    return null;
  const entry = new _EntryCtor(service, account);
  try {
    return entry.getPassword();
  } catch (e) {
    const msg = e instanceof Error ? e.message.toLowerCase() : String(e);
    if (msg.includes("not found") || msg.includes("no matching") || msg.includes("does not exist") || msg.includes("the specified item could not be found")) {
      return null;
    }
    throw new Error(`[apsolut-cortex] keychain read failed (${service}/${account}): ${e}`);
  }
}
var KEYRING_SERVICE = "apsolut-cortex", KEYRING_ACCOUNT_DB_KEY = "db-encryption-key", _EntryCtor = null, _loadError = null;
var init_keyring = __esm(() => {
  try {
    const require2 = createRequire(import.meta.url);
    _EntryCtor = require2("@napi-rs/keyring").Entry;
  } catch (e) {
    _loadError = e;
  }
});

// src/validate.ts
var init_validate = () => {};

// src/paths.ts
import { homedir as homedir2 } from "os";
import { join as join2 } from "path";
var CORTEX_DIR, DB_PATH, REGISTRY_PATH, MODELS_DIR;
var init_paths = __esm(() => {
  CORTEX_DIR = join2(homedir2(), ".apsolut-cortex");
  DB_PATH = join2(CORTEX_DIR, "memory.db");
  REGISTRY_PATH = join2(CORTEX_DIR, "registry.json");
  MODELS_DIR = join2(CORTEX_DIR, "models");
});

// src/db.ts
import { existsSync as existsSync2, mkdirSync as mkdirSync2 } from "fs";
async function getDb() {
  if (_db && _initialized)
    return _db;
  if (!existsSync2(CORTEX_DIR))
    mkdirSync2(CORTEX_DIR, { recursive: true });
  if (!existsSync2(MODELS_DIR))
    mkdirSync2(MODELS_DIR, { recursive: true });
  if (!_db) {
    const { createClient } = await import("@libsql/client");
    let key = null;
    try {
      key = getDbKey();
    } catch (e) {
      process.stderr.write(`[apsolut-cortex] keychain unreachable; opening DB without encryption. (${e})
`);
    }
    _db = key ? createClient({ url: `file:${DB_PATH}`, encryptionKey: key }) : createClient({ url: `file:${DB_PATH}` });
    try {
      await _db.execute("PRAGMA busy_timeout = 5000");
      await _db.execute("PRAGMA synchronous = NORMAL");
    } catch {}
  }
  if (!_initialized) {
    await runMigrations(_db);
    _initialized = true;
  }
  return _db;
}
async function upsertProject(db, project) {
  const now = Date.now();
  await db.execute({
    sql: `INSERT INTO projects (id, name, path, created_at, last_session)
          VALUES (?1, ?2, ?3, ?4, ?4)
          ON CONFLICT(id) DO UPDATE SET
            last_session = ?4,
            name         = ?2,
            path         = COALESCE(?3, projects.path)`,
    args: [project.id, project.name, project.path ?? null, now]
  });
}
async function upsertSession(db, s) {
  await db.execute({
    sql: `INSERT INTO sessions
            (id, project_id, started_at, ended_at, summary, memories_stored, tool_failures)
          VALUES (?1, ?2, ?3, ?4, ?5, COALESCE(?6, 0), COALESCE(?7, 0))
          ON CONFLICT(id) DO UPDATE SET
            ended_at        = COALESCE(?4, sessions.ended_at),
            summary         = COALESCE(?5, sessions.summary),
            memories_stored = COALESCE(?6, sessions.memories_stored),
            tool_failures   = COALESCE(?7, sessions.tool_failures)`,
    args: [
      s.id,
      s.project_id,
      Date.now(),
      s.ended_at ?? null,
      s.summary ?? null,
      s.memories_stored ?? null,
      s.tool_failures ?? null
    ]
  });
}
async function insertObservation(db, obs) {
  const id = crypto.randomUUID();
  await db.execute({
    sql: `INSERT INTO observations (id, session_id, project_id, tool_name, content, category, created_at, prompt_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      id,
      obs.session_id,
      obs.project_id,
      obs.tool_name ?? null,
      obs.content,
      obs.category ?? null,
      Date.now(),
      obs.prompt_id ?? null
    ]
  });
  return id;
}
var _db = null, _initialized = false, GREP_STOP_WORDS;
var init_db = __esm(() => {
  init_config();
  init_dedup();
  init_runner();
  init_keyring();
  init_validate();
  init_paths();
  init_paths();
  GREP_STOP_WORDS = new Set([
    "a",
    "an",
    "and",
    "are",
    "as",
    "at",
    "be",
    "but",
    "by",
    "do",
    "does",
    "for",
    "from",
    "have",
    "how",
    "i",
    "in",
    "is",
    "it",
    "of",
    "on",
    "or",
    "our",
    "such",
    "that",
    "the",
    "this",
    "to",
    "use",
    "was",
    "we",
    "what",
    "when",
    "where",
    "which",
    "why",
    "with",
    "you"
  ]);
});

// src/tokens.ts
function isConversation(line) {
  if (!line || typeof line !== "object")
    return false;
  const { type, isMeta } = line;
  return isMeta !== true && (type === undefined || type === "user" || type === "assistant");
}
function flattenMessageContent(msg) {
  if (!msg || typeof msg !== "object")
    return "";
  const outer = msg;
  const m = outer.message && typeof outer.message === "object" ? outer.message : msg;
  if (typeof m.content === "string")
    return m.content;
  if (!Array.isArray(m.content))
    return "";
  const parts = [];
  for (const block of m.content) {
    if (!block || typeof block !== "object")
      continue;
    const b = block;
    if (typeof b.text === "string")
      parts.push(b.text);
    if (b.type === "tool_use") {
      parts.push(`[tool_use ${b.name ?? "?"}: ${JSON.stringify(b.input ?? {}).slice(0, 200)}]`);
    }
    if (b.type === "tool_result") {
      if (typeof b.content === "string")
        parts.push(b.content);
      else if (Array.isArray(b.content)) {
        for (const c of b.content) {
          if (c && typeof c === "object" && typeof c.text === "string") {
            parts.push(c.text);
          }
        }
      }
    }
  }
  return parts.join(`
`);
}
var init_tokens = () => {};

// src/codex-transcript.ts
function textOf(content) {
  if (!Array.isArray(content))
    return "";
  return content.map((c) => isObject(c) && typeof c.text === "string" ? c.text : "").filter(Boolean).join(`
`);
}
function codexMessage(line) {
  if (!isObject(line) || line.type !== "event_msg" || !isObject(line.payload))
    return null;
  if (line.payload.type !== "item_completed" || !isObject(line.payload.item))
    return null;
  const item = line.payload.item;
  if (item.type === "UserMessage" || item.type === "AgentMessage") {
    const content = textOf(item.content);
    return content ? { role: item.type === "UserMessage" ? "user" : "assistant", content } : null;
  }
  if (item.type === "CommandExecution" && Array.isArray(item.command)) {
    const failed = typeof item.exit_code === "number" && item.exit_code !== 0;
    const output = failed && typeof item.aggregated_output === "string" ? `
${item.aggregated_output.slice(-FAILURE_MAX)}` : "";
    const command = String(item.command.at(-1) ?? "").slice(0, COMMAND_MAX);
    return { role: "tool", content: `[command: ${command}]${failed ? ` failed with exit code ${item.exit_code}` : ""}${output}` };
  }
  return null;
}
var COMMAND_MAX = 200, FAILURE_MAX = 500, isObject = (v) => typeof v === "object" && v !== null;

// src/transcript.ts
import { existsSync as existsSync3, readFileSync as readFileSync2 } from "fs";
function readTranscript(transcriptPath) {
  if (!existsSync3(transcriptPath))
    return { messages: [], total: 0 };
  let raw;
  try {
    raw = readFileSync2(transcriptPath, "utf-8");
  } catch {
    return { messages: [], total: 0 };
  }
  const out = [];
  const ownCalls = new Set;
  let idx = 0;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim())
      continue;
    let msg;
    try {
      msg = parseRedacted(line);
    } catch {
      idx++;
      continue;
    }
    msg = codexMessage(msg) ?? msg;
    if (!isConversation(msg)) {
      idx++;
      continue;
    }
    dropOwnMemoryCalls(msg, ownCalls);
    const obj = msg && typeof msg === "object" ? msg : {};
    const inner = obj.message && typeof obj.message === "object" ? obj.message : null;
    const role = typeof inner?.role === "string" ? inner.role : typeof obj.role === "string" ? obj.role : typeof obj.type === "string" ? obj.type : "unknown";
    out.push({
      msg_idx: idx,
      role,
      content: flattenMessageContent(msg),
      raw: msg
    });
    idx++;
  }
  return { messages: out, total: idx };
}
function dropOwnMemoryCalls(line, ownCalls) {
  const message = line.message;
  if (!message || !Array.isArray(message.content))
    return;
  message.content = message.content.filter((block) => {
    if (block?.type === "tool_use" && OWN_TOOL.test(block.name ?? "")) {
      if (block.id)
        ownCalls.add(block.id);
      return false;
    }
    return !(block?.type === "tool_result" && ownCalls.has(block.tool_use_id ?? ""));
  });
}
var OWN_TOOL;
var init_transcript = __esm(() => {
  init_db();
  init_tokens();
  init_privacy();
  OWN_TOOL = /apsolut-cortex__memory_/;
});

// src/hooks/stop.ts
import { readFileSync as readFileSync3, existsSync as existsSync4 } from "fs";
import { join as join3 } from "path";

// src/prompt-cues.ts
var STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "but",
  "not",
  "no",
  "yes",
  "you",
  "your",
  "that",
  "this",
  "these",
  "those",
  "it",
  "its",
  "is",
  "are",
  "was",
  "were",
  "do",
  "don",
  "did",
  "does",
  "have",
  "has",
  "had",
  "will",
  "would",
  "should",
  "can",
  "could",
  "what",
  "why",
  "how",
  "when",
  "where",
  "i",
  "we",
  "me",
  "my",
  "our",
  "to",
  "of",
  "in",
  "on",
  "for",
  "with",
  "at",
  "by",
  "from",
  "please",
  "just",
  "said",
  "told",
  "asked",
  "want",
  "wanted",
  "instead",
  "never",
  "stop",
  "wrong",
  "again",
  "use",
  "using"
]);
var CORRECTION_PATTERNS = [
  /actually,?\s+(?:the|it'?s?|that'?s?)\s+(.{20,150})/gi,
  /(?:my mistake|i was wrong|incorrect)[^.]*[.!]\s*(.{20,150})/gi,
  /(?:should(?:n'?t)? have|shouldn'?t).{0,30}[—–-]\s*(.{20,150})/gi,
  /(?:the correct|correct(?:ly)?)\s+(?:way|path|file|approach)\s+is\s+(.{20,150})/gi
];
function extractCorrections(transcript) {
  const found = [];
  for (const pattern of CORRECTION_PATTERNS) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(transcript)) !== null) {
      const text = match[1]?.trim();
      if (text && text.length > 20 && text.length < 200) {
        found.push(`Self-correction: ${text}`);
      }
    }
  }
  return [...new Set(found)].slice(0, 5);
}

// src/hooks/stop.ts
async function main() {
  const raw = await new Promise((resolve) => {
    let d = "";
    process.stdin.setEncoding("utf-8");
    process.stdin.on("data", (c) => d += c);
    process.stdin.on("end", () => resolve(d));
  });
  let data = {};
  try {
    data = JSON.parse(raw);
  } catch {
    process.exit(0);
  }
  const cwd = data.cwd ?? process.cwd();
  const sessionId = data.session_id ?? "unknown";
  const projectFile = join3(cwd, ".apsolut-cortex", "project.json");
  if (!existsSync4(projectFile))
    process.exit(0);
  let project = null;
  try {
    project = JSON.parse(readFileSync3(projectFile, "utf-8"));
  } catch {
    process.exit(0);
  }
  if (!project?.id)
    process.exit(0);
  try {
    const [{ stripPrivate }, { readScanCursor, writeScanCursor }] = await Promise.all([
      Promise.resolve().then(() => (init_privacy(), exports_privacy)),
      Promise.resolve().then(() => (init_buffer(), exports_buffer))
    ]);
    let transcriptText = data.transcript ?? "";
    let scanned = 0;
    if (!transcriptText && data.transcript_path) {
      await Promise.resolve().then(() => init_transcript());
      const { messages, total } = readTranscript(data.transcript_path);
      const from = readScanCursor(sessionId);
      scanned = total;
      transcriptText = messages.filter((m) => m.msg_idx >= from && m.role === "assistant").map((m) => m.content).join(`
`);
    }
    if (!transcriptText) {
      if (scanned > 0)
        writeScanCursor(sessionId, scanned);
      process.exit(0);
    }
    const cleaned = stripPrivate(transcriptText);
    if (!cleaned) {
      if (scanned > 0)
        writeScanCursor(sessionId, scanned);
      process.exit(0);
    }
    const corrections = extractCorrections(cleaned);
    if (corrections.length > 0) {
      await Promise.resolve().then(() => init_db());
      const db = await getDb();
      await upsertProject(db, { id: project.id, name: project.name, path: cwd });
      await upsertSession(db, { id: sessionId, project_id: project.id });
      for (const correction of corrections) {
        const existing = await db.execute({
          sql: "SELECT 1 FROM observations WHERE session_id = ? AND content = ? LIMIT 1",
          args: [sessionId, correction]
        });
        if (existing.rows.length > 0)
          continue;
        await insertObservation(db, {
          session_id: sessionId,
          project_id: project.id,
          content: correction,
          category: "correction"
        });
      }
    }
    if (scanned > 0)
      writeScanCursor(sessionId, scanned);
  } catch {
    process.exit(0);
  }
}
main();
