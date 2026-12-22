/**
 * `apsolut-cortex claude` — start Claude Code with the compression key set.
 *
 * Hooks inherit Claude Code's environment, so the key has to be there before it
 * starts. Only the cortex variable is set: ANTHROPIC_API_KEY would move the
 * user's own sessions onto that key.
 */

import { execFileSync, spawn } from "child_process";
import { existsSync, readFileSync } from "fs";
import { delimiter, join } from "path";

export const KEY_VAR = "APSOLUT_CORTEX_ANTHROPIC_API_KEY";

/** Value of the cortex key in env-file text. Every other variable is ignored. */
export function keyFromEnvText(text: string): string | undefined {
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?APSOLUT_CORTEX_ANTHROPIC_API_KEY\s*=\s*(.*?)\s*$/);
    if (!match) continue;
    const quoted = match[1].match(/^(["'])(.*?)\1/);
    const value = quoted ? quoted[2] : match[1].replace(/\s+#.*$/, "");
    return value || undefined;
  }
  return undefined;
}

export function resolveKey(envFiles: string[]): string {
  let value = process.env[KEY_VAR]?.trim();
  for (const file of envFiles) {
    if (value) break;
    if (existsSync(file)) value = keyFromEnvText(readFileSync(file, "utf-8"));
  }
  if (!value) {
    throw new Error(`no ${KEY_VAR} found. Set it, or a 1Password op:// reference, in ${envFiles[0]}`);
  }
  if (!value.startsWith("op://")) return value;

  try {
    // stderr stays attached so 1Password can explain itself; stdout is the key.
    return execFileSync("op", ["read", "--no-newline", value], {
      encoding: "utf-8",
      stdio: ["inherit", "pipe", "inherit"],
    }).trim();
  } catch (e) {
    const missing = (e as NodeJS.ErrnoException).code === "ENOENT";
    throw new Error(
      missing
        ? "the 1Password CLI (`op`) is not installed or not on PATH"
        : `1Password could not read ${value}`
    );
  }
}

function findClaude(): string {
  if (process.platform !== "win32") return "claude";
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  for (const name of ["claude.exe", "claude.cmd"]) {
    for (const dir of dirs) if (existsSync(join(dir, name))) return join(dir, name);
  }
  throw new Error("`claude` is not on PATH");
}

/** Runs Claude Code in this terminal and resolves to its exit code. */
export function launchClaude(args: string[], envFiles: string[]): Promise<number> {
  const claude = findClaude();
  // Node starts a .cmd shim only through cmd.exe, which cannot quote these safely.
  const viaShell = claude.endsWith(".cmd");
  if (viaShell && args.some((a) => /["%\r\n]/.test(a))) {
    throw new Error("arguments containing \" or % cannot be passed to claude.cmd; type them inside Claude Code instead");
  }
  const env = { ...process.env, [KEY_VAR]: resolveKey(envFiles) };

  return new Promise((resolve, reject) => {
    const child = viaShell
      ? spawn([claude, ...args].map((a) => `"${a}"`).join(" "), { stdio: "inherit", env, shell: true })
      : spawn(claude, args, { stdio: "inherit", env });
    // Ctrl+C belongs to Claude Code, not to this wrapper.
    const ignore = () => {};
    process.on("SIGINT", ignore);
    child.on("error", reject);
    child.on("close", (code) => {
      process.off("SIGINT", ignore);
      resolve(code ?? 1);
    });
  });
}
