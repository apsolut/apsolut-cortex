# apsolut-cortex

> [!IMPORTANT]
> **Set up a compression provider**, or cortex will capture observations but never
> turn them into memories. Either [set `APSOLUT_CORTEX_ANTHROPIC_API_KEY`](#where-to-put-the-key),
> ideally as a 1Password reference, or run [Ollama](docs/OLLAMA.md) locally.
> Never commit a key.

> **Persistent memory for coding agents.** Corrections, decisions, and patterns that survive across sessions. Automatic in Claude Code and Codex, and shared with Antigravity, Grok and other MCP clients.

[![npm version](https://img.shields.io/npm/v/apsolut-cortex)](https://www.npmjs.com/package/apsolut-cortex)
[![node](https://img.shields.io/node/v/apsolut-cortex)](https://www.npmjs.com/package/apsolut-cortex)
[![license](https://img.shields.io/npm/l/apsolut-cortex)](LICENSE)

Coding agents forget everything between sessions. `apsolut-cortex` gives them one
durable, local memory per project. In Claude Code and Codex, hooks turn each session
into concise memories when it ends and load the relevant ones when the next one
starts. In Claude Code, cortex also captures tool failures and your corrections as
they happen.

All assistants in a project share the same memory, through MCP:

| | Search and save | Automatic capture and session start |
|---|---|---|
| **Claude Code** | yes | yes |
| **Codex** | yes, with `init --codex` | yes, after you approve the hooks in Codex |
| **Antigravity** | yes, with `init --agy` | not yet |
| **Grok** | yes, reads the `.mcp.json` from `init` | untested |
| **Other MCP clients** | yes, set up by hand | no |

Without automatic capture, a memory is saved only when the assistant calls
`memory_store`. Setup and limits: [Codex, Antigravity and Grok](docs/OTHER-TOOLS.md).

Everything lives on your machine in a single SQLite-compatible database. Nothing
leaves except what you send to the Anthropic API for session compression (and
that step runs fully local if you use Ollama instead).

> **Standalone** — works on its own. Optional pairing:
> [apsolut-seshat](https://github.com/apsolut/apsolut-seshat) for a per-project
> markdown vault you curate by hand.

---

## Documentation

Topic-focused docs live in [`docs/`](docs/) — start there if you want the deep dive on one area:

- [Operations](docs/OPERATIONS.md) — day-to-day runbook: health checks, logs, recovery
- [Configuration](docs/CONFIG.md) — all `APSOLUT_CORTEX_*` env vars
- [Storage](docs/STORAGE.md) — what lives under `~/.apsolut-cortex/` and the DB schema
- [Compression providers](docs/PROVIDERS.md) — Anthropic API vs local alternatives
- [Codex, Antigravity and Grok](docs/OTHER-TOOLS.md) — sharing the same memory with other AI tools
- [Ollama setup](docs/OLLAMA.md) — fully local compression, no API key
- [Knowledge / research notes](docs/KNOWLEDGE.md) — memory-systems methodologies: implemented vs candidate
- [Decision records](docs/decisions/) — why libSQL, why async compression, etc.

Prefer one continuous read instead? The rest of this README covers install through troubleshooting.

---

## Contents

- [Install](#install) · [Quick start](#quick-start) · [What's shipped](#whats-shipped)
- [How it works](#how-it-works) · [MCP tools](#mcp-tools) · [Commands](#commands)
- [Configuration](#configuration) · [Storage](#storage) · [Trust levels](#memory-trust-levels)
- [Troubleshooting](#troubleshooting) · [Project status](#project-status) · [Contributing](#contributing)

---

## Install

```bash
npm i -g apsolut-cortex
```

Then, in any project:

```bash
cd your-project
apsolut-cortex init
```

Restart Claude Code. Without a [compression provider](#compression-providers) nothing is turned into memories, so set that up too.

Using Codex or Antigravity in the project too?

```bash
apsolut-cortex init --codex --agy    # leave out the one you don't use
```

For Codex, start it with `apsolut-cortex codex` and approve the two cortex hooks once
with `/hooks`. Until then nothing is saved or loaded automatically. (With Ollama and
no key, start it with `codex --no-daemon` instead.)

**Requirements**

- **Node.js ≥ 20**
- **A compression provider** — either `APSOLUT_CORTEX_ANTHROPIC_API_KEY` or a local
  [Ollama](#compression-providers). This is a real requirement, not a
  nice-to-have: memories are *made* by summarizing captured observations, so
  without a provider you get capture and no memories. Nothing is lost
  meanwhile — the backlog compresses once a provider appears.
  **Keep the key in 1Password and start with `apsolut-cortex claude` or
  `apsolut-cortex codex`, rather than exporting it in your shell profile** — hooks
  inherit the assistant's environment, not `.zshrc`. See
  [Where to put the key](#where-to-put-the-key).
- **On Windows**, Claude Code runs hooks through Git Bash. Slim/MinGit installs need one extra
  setting — see [Troubleshooting](#troubleshooting) (or just run
  `apsolut-cortex doctor`).

### Dev setup (contributors)

```bash
git clone https://github.com/apsolut/apsolut-cortex.git
cd apsolut-cortex
bun install && bun run build
npm link
```

---

## Quick start

After setup, memory is automatic in Claude Code and Codex. To interact with it
directly, use the slash commands inside Claude Code, or just ask Codex to search or
save a memory:

```
/apsolut-recall <topic>     search memory
/apsolut-store  <content>   save something explicitly
/apsolut-status             show memory stats
/apsolut-forget <topic>     delete a wrong memory
```

Or from your shell:

```bash
apsolut-cortex status                 # what's stored for this project
apsolut-cortex grep "some pattern"    # substring search across memories
apsolut-cortex doctor                 # check hooks/env are healthy
```

---

## What's shipped

cortex is in active development. The core capture → compress → recall loop is
stable and used daily; a couple of newer capabilities are opt-in and explicitly
marked experimental. Nothing below is a promise — it either works today or it's
flagged. See [Project status](#project-status) for the honest caveats.

### ✅ Stable

| Capability | What it does |
|---|---|
| **Automatic capture** (Claude Code) | Tool failures are stored, config-file reads are noted as discoveries, and the transcript is scanned for self-corrections when Claude stops. |
| **Session-start injection** | Last session summary + top relevant memories loaded at the start of every session; first session shows an onboarding guide. |
| **Session-end compression** | Observations are consolidated into memories via Claude Haiku (Ollama fallback), and a reflector pass merges large sessions into denser meta-memories. |
| **Hybrid retrieval** | BM25 + vector search, with a JSONL audit log of per-source ranks. `apsolut-cortex correct` flags the last retrieval as a miss and can store the fix in one gesture. |
| **Replaced facts** | When a fact changes, the old version is retired: kept as history, no longer searched or injected. The assistant marks it with `replaces` / `replaced_by`, and the compression model looks for more after each run. It can miss some; tell the assistant when it recalls something outdated. `apsolut-cortex reinstate` lists and undoes. |
| **Range-linked memories** | `memory_recall(id)` returns the raw conversation slice a compressed memory was derived from. |
| **Visibility layer** | `export` writes one markdown file per memory to an Obsidian-browseable vault, with compiled index / by-category / by-project / health views. Auto-exports on session end. |
| **Curation CLI** | `promote` / `demote` trust tiers, `tag` / `untag`, `grep`, and guarded single or bulk `delete` (every bulk delete previews and refuses without `--yes`). |
| **Backup & restore** | Snapshot the DB on demand; restore writes a safety snapshot first. |
| **MCP tools** | Six tools any connected assistant can call directly (see [below](#mcp-tools)). |
| **Cross-platform setup** | Works on macOS, Windows, and WSL2. `apsolut-cortex doctor` diagnoses why hooks aren't firing. |

### 🧪 Experimental

| Capability | Status |
|---|---|
| **Codex sessions** | Saved when Codex closes, loaded when it starts. New in 0.18.0 and tried on Windows only. Codex does not promise a stable session format, so an update can stop saving until cortex follows. |
| **Encryption at rest** | libSQL-native encryption via `db re-encrypt`, key stored in the OS keychain. Opt-in; default is plaintext. Works on Windows & macOS; **not supported on native Linux**. **Key loss = data loss** — always `backup` first. |
| **In-session compression** | On by default since `init` registers it. Token-budget background worker + `PreCompact` safety capture. Compresses mid-session without blocking tool execution. Smoke-tested on limited hardware. |

### 🔜 Planned

- **Provider-agnostic routing** — Vercel AI SDK, token-tiered model routing, multi-provider health checks.
- **Simplification pass** — env-var audit, trust-tier collapse (4 → 2), taxonomy audit.

> Full build order: [docs/PHASE2-BUILD-ORDER.md](docs/PHASE2-BUILD-ORDER.md)

---

## How it works

This section describes Claude Code. Codex uses the same start and end of a session, but nothing in between: see [Codex](docs/OTHER-TOOLS.md#codex). Hooks are registered **per project**, in
`.claude/settings.local.json` — they never fire in projects you haven't run
`init` in. Each hook exits before loading its database client when the project
has no `.apsolut-cortex/project.json`, so an uninitialised repository pays only
Node's startup.

Memories injected into context — at session start, per prompt, and after
compaction — are framed as data and quoted. Memory text is written by past
sessions and by the compressor, so an instruction stored inside a memory is
never presented to the assistant as a live directive.

Hooks fire across the Claude Code session lifecycle:

<details>
<summary><b>What happens at session start, during the session and at the end</b></summary>

**Session start**
- Recap of the last session injected: what was done, what is unfinished, what comes next
- Top relevant memories loaded
- First session shows an onboarding guide

**During the session**
- Tool failures captured and stored (via `PostToolUse` + the dedicated `PostToolUseFailure` event)
- Config-file reads noted as discoveries
- Transcript scanned for self-corrections when Claude stops
- Every user prompt checked for pushback ("no, that's wrong…") — detected corrections are stored and linked to the memory they likely contradict
- Relevant high-weight corrections/decisions injected per-prompt when they match what you're asking (disable with `CORTEX_PROMPT_INJECT=0`)
- Capture hooks run with `async: true` on Claude Code ≥ 2.1.196 — zero latency added to tool calls
- Observations carry the `prompt_id` of the prompt that caused them, for precise attribution

**Session end**
- Observations compressed into memories via Claude Haiku (Ollama fallback if no API key)
- Final transcript slice persisted to `raw_messages` so `memory_recall` can return real history
- Older memories that the new ones replace are retired
- Reflector pass consolidates large sessions into denser meta-memories
- Stale memories decay; low-value ones are pruned over time
- Vault auto-exported to `~/.apsolut-cortex/obsidian/`

**In-session** *(wired by `init`; `install-hooks` re-wires an existing install)*
- Token budget exceeded → detached background worker compresses mid-session, never blocking tool execution
- `PreCompact` event → safety capture before Claude Code compacts its own context; runs in the background (`asyncRewake`) on Claude Code ≥ 2.1.196 and wakes Claude if the capture fails
- After compaction → `SessionStart` re-fires with `source: "compact"` and cortex re-injects the top corrections/decisions, so the post-compaction context isn't memory-blind

</details>

---

## MCP tools

These also work from [Codex, Antigravity and Grok](docs/OTHER-TOOLS.md).

Tools the assistant can call directly during a session:

| Tool | When |
|------|------|
| `memory_search(query)` | `/apsolut-recall`, or when the assistant is uncertain |
| `memory_store(content, category, tier, replaces?)` | After a decision or discovery |
| `memory_rate(id, score)` | After using a retrieved memory (0–3) |
| `memory_contradict(id, correction? \| replaced_by?)` | When a memory is wrong (deleted, with an optional correction) or outdated (`replaced_by` keeps it as history) |
| `memory_status()` | Overview of what's stored |
| `memory_recall(id, offset?)` | Need the exact wording / chronology a memory was derived from (capped at ~4k tokens; `offset` resumes) |

---

## Commands

**Setup**
```bash
apsolut-cortex init             # set up memory for this project (full hook set, project-scoped)
apsolut-cortex init --codex --agy   # also connect Codex and Antigravity
apsolut-cortex install-hooks    # re-wire or repair the hook set (--global for machine-wide)
apsolut-cortex doctor           # check project, hooks, MCP, DB, provider, Windows Git Bash
apsolut-cortex uninstall        # remove hooks and MCP config (DB kept)
```

**Daily**
```bash
apsolut-cortex claude           # start Claude Code with the compression key set
apsolut-cortex codex            # the same for Codex
apsolut-cortex status           # show what's stored
apsolut-cortex grep <pattern>   # substring search across this project's memories
apsolut-cortex export           # write the Obsidian vault now (runs on session end too)
apsolut-cortex correct          # flag the most recent retrieval as a miss
apsolut-cortex correct --with "the correct answer"   # …and store the fix as a new memory
```

<details>
<summary><b>Curation: trust, tags, bring back, delete</b></summary>

```bash
apsolut-cortex promote <id>             # walk trust tier up: observed → … → canonical
apsolut-cortex demote <id>              # walk it back down
apsolut-cortex reinstate [id]           # list replaced memories, or bring one back
apsolut-cortex tag <id> <tag>           # apply a free-form label
apsolut-cortex untag <id> <tag>
apsolut-cortex delete --id <id>
apsolut-cortex delete --project <id> --yes
apsolut-cortex delete --tag <name> --yes
apsolut-cortex delete --before YYYY-MM-DD --yes
apsolut-cortex delete --grep <pattern> --yes
# all bulk deletes show a preview and refuse without --yes
```

</details>

<details>
<summary><b>Maintenance: backup, restore, migrate, encryption</b></summary>

```bash
apsolut-cortex migrate                  # apply pending schema migrations
apsolut-cortex backup                   # consistent snapshot under ~/.apsolut-cortex/backup/
apsolut-cortex restore                  # list snapshots
apsolut-cortex restore <path> --yes     # restore (writes a safety snapshot first)
apsolut-cortex reembed                  # backfill memories stored without an embedding
apsolut-cortex reembed --all            # …across every project on the machine
apsolut-cortex db reset-breaker         # clear the compression breaker after fixing a provider
apsolut-cortex db re-encrypt            # dry-run encryption migration plan
apsolut-cortex db re-encrypt --yes      # opt in to libSQL-native encryption at rest
```

</details>

<details>
<summary><b>Eval (maintainers, from a cloned repo)</b></summary>

```bash
bun run src/cli.ts eval run             # score hybrid vs grep retrieval against golden.jsonl
bun run src/cli.ts eval baseline        # snapshot scores for delta tracking
```

</details>

---

## Compression providers

**You need one of these, and an API key is only one of the two ways to get it.**
Turning observations into memories means summarizing them, and that takes a
model. Embeddings, search, ranking, decay and storage are all local and need no
provider at all — but *memory formation* is not optional work cortex can skip,
so with no provider you get capture without memories.

Pick either. Neither is a degraded mode:

**Option 1 — Anthropic API.** Set `APSOLUT_CORTEX_ANTHROPIC_API_KEY` where the hooks can see it
([below](#where-to-put-the-key)). One Haiku call per compression window, so the
cost tracks how much you actually talk rather than how long cortex is installed
— metered, but small.

**Option 2 — Ollama.** Free, local, nothing leaves the machine.
```bash
ollama pull qwen2.5-coder:7b
ollama serve
```

Override the model with `APSOLUT_CORTEX_ANTHROPIC_MODEL` or
`APSOLUT_CORTEX_OLLAMA_MODEL=llama3.1`, or the host with
`OLLAMA_HOST=http://localhost:11434`. See [docs/OLLAMA.md](docs/OLLAMA.md).

### Where to put the key

**`export` in `.bashrc` / `.zshrc` is the usual mistake.** Hooks are launched by
Claude Code, so they inherit *its* environment, not your interactive shell's. A
key that works perfectly in your terminal can be invisible to the hook that
needs it, and the only symptom is memories never appearing.

**Recommended: 1Password.** Keep a reference, so the key itself is never in a
file. Put this in `~/.apsolut-cortex/.env.local` (or `.env.local` in a cortex
checkout):

```
APSOLUT_CORTEX_ANTHROPIC_API_KEY="op://<vault>/<item>/<field>"
```

A reference cannot contain `:`. If the item title has one, use the item ID instead
of the title (`op item get "<title>" --format json`, field `id`).

and start your assistant through cortex, from any project:

```bash
apsolut-cortex claude              # extra arguments go to Claude Code, e.g. --resume
apsolut-cortex codex               # the same for Codex
```

It reads that one variable, resolves it with the 1Password CLI, and sets it for
that process only. Needs `op` installed and signed in.

**Without 1Password**, put the key itself in `~/.apsolut-cortex/.env.local` and start
the same way. For Claude Code only, you can set it in `~/.claude/settings.json` instead:

```json
{
  "env": {
    "APSOLUT_CORTEX_ANTHROPIC_API_KEY": "sk-ant-..."
  }
}
```

> [!WARNING]
> Both store the key as plain text. Never commit those files, for example through
> a dotfiles repo, and never put the key in a project's `.claude/settings.json`.

**Prefer `APSOLUT_CORTEX_ANTHROPIC_API_KEY` over `ANTHROPIC_API_KEY`.** Both work
for cortex, but Claude Code reads the second one too: once you approve it, your
sessions are billed to that key instead of your subscription.

`apsolut-cortex doctor` checks the key in the shell you run it from, and the Claude
Code hooks. It does not check Codex yet. (Ollama needs nothing here: it is reached
over HTTP, not through the environment.)

### With no provider at all

<details>
<summary><b>What happens to your data, and how to recover</b></summary>

Nothing is lost and nothing is silently dropped:

- observations and raw transcript keep accumulating in the database;
- in Claude Code, session end reports the failure through a hook `systemMessage` and a banner;
- a Codex session is tried again at the next start, for up to 30 days, and Codex is told how many are waiting;
- `doctor` shows how many observations are waiting;
- the backlog compresses as soon as a provider is reachable, oldest first, in
  batches of `APSOLUT_CORTEX_UNPROCESSED_BATCH` (50) per session end. Raise it
  to drain a long backlog in one pass.

Three consecutive failures *against a configured provider* open a circuit
breaker that pauses attempts for an hour. Having no provider configured is a
settings problem rather than a failing one, so it no longer counts toward that.
If you have just fixed a provider and do not want to wait out the cooldown:

```bash
apsolut-cortex db reset-breaker
```

</details>

---

## Configuration

All env vars use the `APSOLUT_CORTEX_` prefix and have sane defaults — most
people never set one.

<details>
<summary><b>The most commonly changed settings</b></summary>

| Env var | Default | What it does |
|---|---|---|
| `APSOLUT_CORTEX_ANTHROPIC_API_KEY` | _(unset)_ | Primary compression provider (Haiku). `ANTHROPIC_API_KEY` also works, but Claude Code may bill your sessions to it. Without it, falls back to Ollama; without either, no memories are formed. See [Where to put the key](#where-to-put-the-key). |
| `APSOLUT_CORTEX_UNPROCESSED_BATCH` | `50` | Stale observations carried into compression per session end. Raise to drain a backlog faster. |
| `APSOLUT_CORTEX_OBSERVE_THRESHOLD` | `30000` | Conversation tokens that fire mid-session compression. |
| `APSOLUT_CORTEX_DECAY_DAYS` | `7` | Days unused before a memory's weight starts decaying, and the length of one decay window (decay applies at most once per window, per memory). |
| `APSOLUT_CORTEX_DUPLICATE_THRESHOLD` | `0.92` | Cosine similarity floor for the dedup-on-insert check. |
| `APSOLUT_CORTEX_SHADOW` | _(unset)_ | When truthy, retrieval logs to `~/.apsolut-cortex/logs/shadow.jsonl` without injecting. |

</details>

The full reference — every tuning variable, grouped by concern with descriptions
and trade-offs — lives in **[docs/CONFIG.md](docs/CONFIG.md)**.

---

## Storage

<details>
<summary><b>Files on disk</b></summary>

```
~/.apsolut-cortex/
  ├── memory.db       ← all memories, all projects, libSQL (Turso's SQLite fork)
  ├── registry.json   ← project registry
  ├── models/         ← embedding model cache (downloads once)
  ├── logs/           ← retrievals.jsonl, corrections.jsonl, shadow.jsonl
  ├── obsidian/       ← exported vault (regenerated on session end)
  ├── buffer/         ← per-session compression lock
  ├── pending/        ← Codex sessions waiting to be saved
  └── backup/         ← manual + pre-encrypt + pre-restore snapshots
```

</details>

All projects share one DB, namespaced by project UUID. No data leaves your
machine except what you send to the Anthropic API for session compression.

The on-disk format is libSQL — fully SQLite-compatible at the file level (any
`sqlite3` CLI can read it) and Turso-compatible, so remote sync is a plausible
next step. It is not implemented: cortex only ever opens `file:` URLs and exposes
no URL/token configuration today. See [docs/STORAGE.md](docs/STORAGE.md) for the
full schema.

Raw transcripts (`raw_messages`, the source `memory_recall` reads) are stored
**unencrypted by default** — encryption is opt-in, see below.

`<private>…</private>` blocks are stripped before anything is stored **and
before anything is sent to a compression provider**, so marked text cannot be
summarized into a memory either. A message that is private in its entirety is
skipped. An *unterminated* `<private>` discards everything after the tag:
nothing marks where the secret ends, so the tail is treated as part of it.

Credentials are replaced with `[redacted]` at the same point: known key formats,
private keys, bearer tokens, passwords in URLs, and values of variables such as
`API_KEY` or `DB_PASSWORD`. This works on patterns and cannot catch every secret,
so keep using `<private>` for anything sensitive.

Rows older than `APSOLUT_CORTEX_RAW_RETENTION_DAYS` (90) are deleted at session
end, except where they are the source range of a `proven` or `canonical`
memory — those are exempt from decay and pruning, so their verbatim source is
kept too.

---

## Memory trust levels

```
observed → validated → proven → canonical
```

Memories start at `observed` and are promoted automatically as they prove
useful. Canonical memories never decay.

---

## Troubleshooting

### Windows: hooks not firing?

<details>
<summary><b>Cause and fix</b></summary>

Claude Code runs **all** command-type hooks through **Git Bash** on Windows —
not cmd, not PowerShell, not WSL. It resolves the real bash at
`<git>\usr\bin\bash.exe`. If that binary is missing, every hook (from cortex or
any other tool) fails with a non-blocking error like:

```
SessionStart:startup hook error
Failed with non-blocking status code: Skipping command-line
'"C:\Program Files\Git\bin\..\usr\bin\bash.exe"'  (not found)
```

The usual cause is a **partial / MinGit** Git for Windows install (the `usr\`
tree stripped out — common when another tool's installer overwrites your Git).
The `<git>\bin\bash.exe` stub still exists but is only a wrapper to that missing
binary, so **pointing `CLAUDE_CODE_GIT_BASH_PATH` at it does not help.**

**Fix — install the full Git for Windows:**

```
winget install --id Git.Git -e --source winget
```

(or download it from <https://git-scm.com/download/win>), then fully quit and
relaunch Claude Code. That restores `usr\bin\bash.exe` and hooks work with no
extra config. If you have a real bash in a non-standard location, set
`CLAUDE_CODE_GIT_BASH_PATH` to that `bash.exe` instead.

Run `apsolut-cortex doctor` to diagnose it — it **actually runs** your resolved
bash (not just a file check), so it catches broken wrappers and prints the exact
remedy; `init` warns at install time too.

</details>

---

## Project status

cortex is in active Phase 2 development. Most surface area is solid; a few pieces
ship but are still being hardened. In brief:

- **Encryption — experimental.** Opt-in only; default is plaintext. Works cleanly
  on **Windows** (Credential Manager) and **macOS** (Keychain). **WSL2** needs
  `gnome-keyring-daemon` running with the `secrets` component. **Native Linux is
  not supported** — libSQL's local encryption errors with `SQLITE_IOERR` (the
  re-encrypt test suite is skipped on Linux CI), and `db re-encrypt` refuses
  there with a clear message instead of producing an unreadable database.
  **Key loss = data loss:** always run `backup` before enabling.
- **In-session compression — new, on by default.** The token-budget worker + `PreCompact`
  hooks have only been smoke-tested on limited hardware. A lock left behind
  under `~/.apsolut-cortex/buffer/` expires by itself after five minutes; if compression itself fails, the session-end fallback still
  captures everything.
- **Search always answers.** There is no confidence cutoff yet, so `memory_search`
  returns its closest matches even when nothing relevant is stored.
- **Automatic replacement — new.** Measured with Claude Haiku on 42 made-up cases:
  it finds nearly all replaced and repeated facts and keeps open to-dos, but
  sometimes retires a fact that held an extra detail. `reinstate` brings those back. It never retires `proven` or `canonical` memories.
- **Codex — new.** Sessions started with plain `codex` instead of `apsolut-cortex codex`
  are usually not saved until the next `apsolut-cortex codex` in that project.
- **Eval signal — small.** 35 hand-written queries and 24 dedup pairs. Hybrid search
  finds the answer in the top 5 for 93% of answerable queries, plain word matching
  for 73%. Enough to catch breakage, not to tune parameters.
- **Provider routing & simplification — deferred.** Compression is currently
  hardcoded to Anthropic Haiku → Ollama fallback, and the 4-tier trust ladder
  hasn't been collapsed yet.

If you're running cortex on a single dev machine with backups, none of this is
alarming. For a higher-stakes setting, wait for a 1.0 cut.

---

## Contributing

Issues and PRs welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, code
conventions, and migration-safety rules; [SECURITY.md](SECURITY.md) for
disclosure; and [CHANGELOG.md](CHANGELOG.md) for release history.

## License

[MIT](LICENSE)
