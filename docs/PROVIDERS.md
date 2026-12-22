# Compression providers

cortex turns observations into memories with the first of these that works:

1. **Anthropic**, `claude-haiku-4-5-20251001`, when a key is set.
2. **Ollama**, `qwen2.5-coder:7b`, when no key is set or the Anthropic call fails.

With neither, observations are kept and compressed once a provider is available. Embeddings and search are local and need no provider.

- Where to put the key: [README](../README.md#where-to-put-the-key)
- Variables, including how to change models: [CONFIG.md](CONFIG.md)
- Local setup: [OLLAMA.md](OLLAMA.md)

## Not built yet

OpenAI and Google providers, and choosing a model by session size, are planned but do not exist. The design is in [PHASE2-BUILD-ORDER.md](PHASE2-BUILD-ORDER.md).
