# Ollama setup

Ollama is the compression fallback when `ANTHROPIC_API_KEY` is missing or the Anthropic call fails.

- `OLLAMA_HOST` — default `http://localhost:11434`. Include the `http://`.
- `APSOLUT_CORTEX_OLLAMA_MODEL` — default `qwen2.5-coder:7b`. Pull it first: `ollama pull qwen2.5-coder:7b`.

Set these under `env` in `~/.claude/settings.json` so the hooks see them.

## Windows 11 + WSL2

- Ollama running in WSL: `OLLAMA_HOST=http://localhost:11434`.
- Ollama on the Windows host (cortex in WSL): `OLLAMA_HOST=http://host.docker.internal:11434`.

## No Ollama installed

Nothing to configure. With `ANTHROPIC_API_KEY` set, Ollama is only tried if the Anthropic call fails.
