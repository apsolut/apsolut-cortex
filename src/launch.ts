/**
 * `apsolut-cortex claude` and `apsolut-cortex codex` — start the assistant with
 * the compression key set.
 *
 * Hooks inherit the assistant's environment, so the key has to be there before it
 * starts. Only the cortex variable is set: ANTHROPIC_API_KEY would move the
 * user's own sessions onto that key.
 */

import { execFileSync, spawn, spawnSync } from "child_process";
import { existsSync, readFileSync } from "fs";
import { delimiter, join } from "path";

export type Launchable = "claude" | "codex";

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

function findTool(tool: Launchable): string {
  if (process.platform !== "win32") return tool;
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  for (const name of [`${tool}.exe`, `${tool}.cmd`]) {
    for (const dir of dirs) if (existsSync(join(dir, name))) return join(dir, name);
  }
  throw new Error(`\`${tool}\` is not on PATH`);
}

/**
 * Codex normally runs hooks in a background server shared by all its windows.
 * That server keeps the environment it was first started with, so it would not
 * have the key. Versions without the server do not know the option.
 */
export function withoutSharedServer(args: string[], help: string): string[] {
  return help.includes("--no-daemon") && !args.includes("--no-daemon") ? ["--no-daemon", ...args] : args;
}

/** Runs the assistant in this terminal and resolves to its exit code. */
export function launch(tool: Launchable, args: string[], envFiles: string[]): Promise<number> {
  const program = findTool(tool);
  // Node starts a .cmd shim only through cmd.exe, which cannot quote these safely.
  const viaShell = program.endsWith(".cmd");
  if (viaShell && args.some((a) => /["%\r\n]/.test(a))) {
    throw new Error(`arguments containing " or % cannot be passed to ${tool}.cmd; type them after it has started instead`);
  }
  const env = { ...process.env, [KEY_VAR]: resolveKey(envFiles) };
  if (tool === "codex") {
    const help = spawnSync(viaShell ? `"${program}" --help` : program, viaShell ? [] : ["--help"], { encoding: "utf-8", shell: viaShell });
    args = withoutSharedServer(args, help.stdout ?? "");
  }

  return new Promise((resolve, reject) => {
    const child = viaShell
      ? spawn([program, ...args].map((a) => `"${a}"`).join(" "), { stdio: "inherit", env, shell: true })
      : spawn(program, args, { stdio: "inherit", env });
    // Ctrl+C belongs to the assistant, not to this wrapper.
    const ignore = () => {};
    process.on("SIGINT", ignore);
    child.on("error", reject);
    child.on("close", (code) => {
      process.off("SIGINT", ignore);
      resolve(code ?? 1);
    });
  });
}
