# Ollama setup

Ollama is the compression fallback when no Anthropic key is set or the Anthropic call fails.

- `OLLAMA_HOST` — default `http://localhost:11434`. Include the `http://`.
- `APSOLUT_CORTEX_OLLAMA_MODEL` — default `qwen2.5-coder:7b`. Pull it first: `ollama pull qwen2.5-coder:7b`.

Set these under `env` in `~/.claude/settings.json` so the Claude Code hooks see them. Codex takes them from its own environment, and has to run without its shared server (`codex --no-daemon`) to see them. The defaults need neither.

## Windows 11 + WSL2

- Ollama running in WSL: `OLLAMA_HOST=http://localhost:11434`.
- Ollama on the Windows host (cortex in WSL): `OLLAMA_HOST=http://host.docker.internal:11434`.

## No Ollama installed

Nothing to configure. With an Anthropic key set, Ollama is only tried if the Anthropic call fails.
