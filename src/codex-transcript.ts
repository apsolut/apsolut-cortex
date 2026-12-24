/**
 * Codex session files, read as conversation.
 *
 * Codex says this format is not a stable interface, so only lines of a known
 * shape count and everything else is skipped. `response_item` lines are left out
 * on purpose: there, injected instructions and AGENTS.md carry the user role.
 */

const COMMAND_MAX = 200;
const FAILURE_MAX = 500;

interface CodexItem {
  type?: unknown;
  content?: unknown;
  command?: unknown;
  exit_code?: unknown;
  aggregated_output?: unknown;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

function textOf(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content.map((c) => (isObject(c) && typeof c.text === "string" ? c.text : "")).filter(Boolean).join("\n");
}

/** Null when the line is not something the user, Codex or a command said. */
export function codexMessage(line: unknown): { role: string; content: string } | null {
  if (!isObject(line) || line.type !== "event_msg" || !isObject(line.payload)) return null;
  if (line.payload.type !== "item_completed" || !isObject(line.payload.item)) return null;
  const item = line.payload.item as CodexItem;

  if (item.type === "UserMessage" || item.type === "AgentMessage") {
    const content = textOf(item.content);
    return content ? { role: item.type === "UserMessage" ? "user" : "assistant", content } : null;
  }
  if (item.type === "CommandExecution" && Array.isArray(item.command)) {
    const failed = typeof item.exit_code === "number" && item.exit_code !== 0;
    const output = failed && typeof item.aggregated_output === "string" ? `\n${item.aggregated_output.slice(-FAILURE_MAX)}` : "";
    const command = String(item.command.at(-1) ?? "").slice(0, COMMAND_MAX);
    return { role: "tool", content: `[command: ${command}]${failed ? ` failed with exit code ${item.exit_code}` : ""}${output}` };
  }
  return null;
}
