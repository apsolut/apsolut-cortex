/**
 * Connecting other assistants (Codex, Antigravity) to a project's memory.
 *
 * These files belong to the user and may hold other servers and instructions,
 * so only cortex's own part is touched. A file that cannot be edited safely is
 * left as it is and reported.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname } from "path";

export interface McpServer {
  command: string;
  args: string[];
  env: Record<string, string>;
}

const NAME = "apsolut-cortex";
const MARK_START = `<!-- ${NAME}:start -->`;
const MARK_END = `<!-- ${NAME}:end -->`;

const INSTRUCTIONS = `${MARK_START}
## Project memory

If the apsolut-cortex \`memory_*\` tools are available, this project has a memory shared between assistants:

- At the start of a task, call \`memory_search\` for related decisions and corrections.
- When a decision is made or you are corrected, call \`memory_store\`.
- If a new fact replaces an old one, pass the old memory's id in \`replaces\`.
${MARK_END}`;

function read(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf-8") : "";
}

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function append(text: string, block: string): string {
  const before = text.trimEnd();
  return before ? `${before}\n\n${block}\n` : `${block}\n`;
}

function parseServers(path: string): { config: Record<string, unknown>; servers: Record<string, unknown> } | null {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  try {
    const config: unknown = JSON.parse(read(path).trim() || "{}");
    if (!isObject(config)) return null;
    const servers = config.mcpServers ?? {};
    return isObject(servers) ? { config, servers } : null;
  } catch {
    return null;
  }
}

/** False when the file holds something other than an MCP config, which is then left alone. */
export function writeMcpJson(path: string, server: McpServer): boolean {
  const parsed = parseServers(path);
  if (!parsed) return false;
  parsed.config.mcpServers = { ...parsed.servers, [NAME]: server };
  write(path, JSON.stringify(parsed.config, null, 2));
  return true;
}

export function removeMcpJson(path: string): boolean {
  const parsed = parseServers(path);
  if (!parsed || !(NAME in parsed.servers)) return false;
  delete parsed.servers[NAME];
  write(path, JSON.stringify(parsed.config, null, 2));
  return true;
}

/** Drops the `[mcp_servers.apsolut-cortex]` table and its sub-tables. */
function withoutCodexTable(toml: string): string {
  let ours = false;
  return toml
    .split("\n")
    .filter((line) => {
      const header = line.match(/^\s*\[+\s*([^\]]+?)\s*\]/)?.[1];
      if (header) ours = header === `mcp_servers.${NAME}` || header.startsWith(`mcp_servers.${NAME}.`);
      return !ours;
    })
    .join("\n");
}

/** JSON strings are valid TOML basic strings. */
export function codexTable(server: McpServer): string {
  const slashes = (s: string) => JSON.stringify(s.replaceAll("\\", "/"));
  const env = Object.entries(server.env).map(([k, v]) => `${k} = ${slashes(v)}`).join(", ");
  return `[mcp_servers.${NAME}]\ncommand = ${slashes(server.command)}\nargs = [${server.args.map(slashes).join(", ")}]\nenv = { ${env} }`;
}

/** False when cortex is already configured in a form this cannot rewrite; a second entry would break the file. */
export function writeCodexConfig(path: string, server: McpServer): boolean {
  const rest = withoutCodexTable(read(path));
  const configuredElsewhere = rest.split("\n").some((l) => !l.trim().startsWith("#") && /^[^=]*apsolut-cortex/.test(l));
  const inlineServers = rest.split("\n").some((l) => /^\s*mcp_servers\s*=/.test(l));
  if (configuredElsewhere || inlineServers) return false;
  write(path, append(rest, codexTable(server)));
  return true;
}

export function removeCodexConfig(path: string): boolean {
  const before = read(path);
  const after = withoutCodexTable(before);
  if (after === before) return false;
  write(path, after.trim() ? `${after.trimEnd()}\n` : "");
  return true;
}

function splitInstructions(text: string): [string, string] | null {
  const start = text.indexOf(MARK_START);
  const end = text.indexOf(MARK_END, start);
  return start < 0 || end < 0 ? null : [text.slice(0, start), text.slice(end + MARK_END.length)];
}

export function writeInstructions(path: string): void {
  const text = read(path);
  const around = splitInstructions(text);
  write(path, around ? around[0] + INSTRUCTIONS + around[1] : append(text, INSTRUCTIONS));
}

export function removeInstructions(path: string): boolean {
  const around = splitInstructions(read(path));
  if (!around) return false;
  const rest = [around[0].trimEnd(), around[1].trim()].filter(Boolean).join("\n\n");
  write(path, rest ? `${rest}\n` : "");
  return true;
}
