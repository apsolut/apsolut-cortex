/**
 * Which assistant saved a memory.
 *
 * The name is chosen by the connecting client and later shown to other
 * assistants, so it is cut down to a short label that cannot carry a sentence.
 */

/** What the tools really send, e.g. "codex-mcp-client" or "grok-shell-<server name>". */
const KNOWN = ["claude-code", "codex", "antigravity", "grok"];

export function agentLabel(clientName: unknown): string | null {
  if (typeof clientName !== "string") return null;
  const label = clientName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32).replace(/^-+|-+$/g, "");
  return KNOWN.find((name) => label === name || label.startsWith(`${name}-`)) ?? (label || null);
}

/** Other tools can run Claude Code's hooks too, so only its own session files count. */
export function agentFromTranscript(path: string | undefined): string | null {
  if (!path) return null;
  if (/[\\/]\.claude[\\/]projects[\\/]/.test(path)) return "claude-code";
  return /[\\/]sessions[\\/]\d{4}[\\/]\d\d[\\/]\d\d[\\/]rollout-[^\\/]+$/.test(path) ? "codex" : null;
}
