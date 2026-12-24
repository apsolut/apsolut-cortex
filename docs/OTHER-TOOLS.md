# Using cortex with Codex, Antigravity and Grok

cortex is built for Claude Code, but its memory is served over MCP, so any tool that can start a local MCP server can search and store memories. All tools in a project share the same memory.

| | Search and store (`memory_*` tools) | Automatic capture and session start |
|---|---|---|
| **Claude Code** | yes | yes |
| **Grok CLI** | yes, picked up from `init` | may partly work, untested |
| **Codex CLI** | yes, after the setup below | no |
| **Antigravity CLI** (`agy`) | yes, after the setup below | no |

"No" means nothing is saved unless the assistant calls `memory_store`, and memories are not loaded at session start. See [Make the assistant use it](#make-the-assistant-use-it).

Searching and storing run locally and need no API key. The key is only for turning Claude Code sessions into memories.

## 1. Set up the project once

```bash
cd your-project
apsolut-cortex init --codex --agy   # leave out the ones you do not use
```

This registers the project and writes `.mcp.json`, which holds the exact command for your machine. `--codex` and `--agy` add the same server to `.codex/config.toml` and `.agents/mcp_config.json`, and both add a short section to `AGENTS.md`. Other content in those files is kept, and `apsolut-cortex uninstall` removes only what cortex added.

The config files contain paths from your machine, so keep them out of git. `AGENTS.md` does not, and can be shared.

## 2. Connect the tool

### Grok

Grok reads `.mcp.json` itself. Trust the folder and check the connection:

```bash
grok --trust mcp doctor
```

`--trust` covers everything in the folder, including its hooks, so use it only on projects you trust. If you dismissed Grok's prompt to import Claude settings, it ignores `.mcp.json`; use `grok mcp add` instead.

Grok also runs the hooks `init` writes to `.claude/settings.local.json`, once the folder is trusted. cortex has not been tested with Grok's session format, so do not rely on automatic capture there.

### Codex

`init --codex` writes this to `.codex/config.toml`:

```toml
[mcp_servers.apsolut-cortex]
command = "node"
args = ["<path to server.js from .mcp.json>"]
env = { APSOLUT_PROJECT_PATH = "<your project path>" }
```

Codex loads this file only for projects you have trusted; until then `codex mcp list` leaves it out without a warning. For scripts, `codex exec --trust` does it.

### Antigravity

`init --agy` writes `.agents/mcp_config.json`, in the same format as `.mcp.json`. Trust the workspace, then check with `/mcp` inside `agy`; `agy mcp list` does not show workspace servers.

### Any other MCP client

Run `node <path to server.js>` over stdio with `APSOLUT_PROJECT_PATH` set.

## Make the assistant use it

Without hooks, nothing is loaded for the assistant: it has to search. In our tests Codex, Antigravity and Grok did so for a task that depended on a stored decision, even without instructions. Do not count on it, and saving needs a reminder more than searching does. `init --codex` and `init --agy` add this to `AGENTS.md`. If your tool reads another instruction file, copy it there:

```markdown
This project has persistent memory through the apsolut-cortex MCP tools.
- At the start of a task, call memory_search for related decisions and corrections.
- When a decision is made or you are corrected, call memory_store.
- If a new fact replaces an old one, pass the old memory's id in `replaces`.
```

## Why not full support yet

Codex has hooks too, but cortex's cannot be reused as they are: Codex stops a session-end hook after 3 seconds, too short for compression, and its session files have a different format. Supporting it means a separate adapter.
