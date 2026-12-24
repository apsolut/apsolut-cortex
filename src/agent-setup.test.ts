import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  removeCodexConfig, removeInstructions, removeMcpJson,
  writeCodexConfig, writeInstructions, writeMcpJson,
} from "./agent-setup.js";

const root = mkdtempSync(join(tmpdir(), "cortex-agents-"));
let file = "";
beforeEach(() => { file = join(mkdtempSync(join(root, "p-")), "sub", "file"); });
afterAll(() => { try { rmSync(root, { recursive: true, force: true }); } catch {} });

const server = { command: "node", args: ["C:\\tools\\server.js"], env: { APSOLUT_PROJECT_PATH: "C:\\my \"project\"" } };
const read = () => readFileSync(file, "utf-8");
const seed = (text: string) => { mkdirSync(join(file, ".."), { recursive: true }); writeFileSync(file, text); };
type Toml = { mcp_servers: Record<string, { command: string; args: string[]; env: Record<string, string> }> } & Record<string, unknown>;
const toml = () => Bun.TOML.parse(read()) as Toml;

describe("Codex config", () => {
  test("is valid TOML with forward slashes, and running again changes nothing", () => {
    expect(writeCodexConfig(file, server)).toBe(true);
    expect(toml().mcp_servers["apsolut-cortex"]).toEqual({
      command: "node", args: ["C:/tools/server.js"], env: { APSOLUT_PROJECT_PATH: 'C:/my "project"' },
    });
    const once = read();
    writeCodexConfig(file, server);
    expect(read()).toBe(once);
  });

  test("replaces an old entry and keeps everything else", () => {
    seed('model = "x"\n\n[mcp_servers.apsolut-cortex]\ncommand = "old"\n\n[mcp_servers.apsolut-cortex.env]\nA = "1"\n\n# keep me\n[mcp_servers.other]\ncommand = "other"\n');
    expect(writeCodexConfig(file, server)).toBe(true);
    expect(toml().model).toBe("x");
    expect(toml().mcp_servers.other.command).toBe("other");
    expect(toml().mcp_servers["apsolut-cortex"].command).toBe("node");
    expect(removeCodexConfig(file)).toBe(true);
    expect(Object.keys(toml().mcp_servers)).toEqual(["other"]);
  });

  test.each([
    '[mcp_servers]\napsolut-cortex = { command = "node" }\n',
    '[mcp_servers."apsolut-cortex"]\ncommand = "node"\n',
    'mcp_servers = { other = { command = "x" } }\n',
  ])("leaves a file alone when a second entry would break it: %s", (text) => {
    seed(text);
    expect(writeCodexConfig(file, server)).toBe(false);
    expect(read()).toBe(text);
  });
});

describe("MCP JSON", () => {
  test("keeps other servers and settings", () => {
    seed(JSON.stringify({ x: 1, mcpServers: { other: { command: "o" } } }));
    expect(writeMcpJson(file, server)).toBe(true);
    expect(JSON.parse(read())).toEqual({ x: 1, mcpServers: { other: { command: "o" }, "apsolut-cortex": server } });
    expect(removeMcpJson(file)).toBe(true);
    expect(JSON.parse(read())).toEqual({ x: 1, mcpServers: { other: { command: "o" } } });
  });

  test("does not overwrite a file it cannot parse", () => {
    seed("{ // my servers\n");
    expect(writeMcpJson(file, server)).toBe(false);
    expect(read()).toBe("{ // my servers\n");
  });
});

describe("instructions", () => {
  test("are added once, updated in place and removed cleanly", () => {
    seed("# Rules\n\nBe kind.\n");
    writeInstructions(file);
    writeFileSync(file, read().replace("call `memory_search`", "old wording") + "\nLast line.\n");
    writeInstructions(file);
    expect(read().match(/memory_search/g)).toHaveLength(1);
    expect(read()).not.toContain("old wording");
    expect(removeInstructions(file)).toBe(true);
    expect(read()).toBe("# Rules\n\nBe kind.\n\nLast line.\n");
  });
});

describe("init", () => {
  const run = async (...args: string[]) => {
    const home = mkdtempSync(join(root, "home-")), cwd = mkdtempSync(join(root, "project-"));
    const proc = Bun.spawn([process.execPath, join(import.meta.dir, "cli.ts"), "init", ...args], {
      cwd, env: { ...process.env, HOME: home, USERPROFILE: home }, stdout: "pipe", stderr: "pipe",
    });
    const out = (await new Response(proc.stdout).text()) + (await new Response(proc.stderr).text());
    return { cwd, out, code: await proc.exited };
  };

  test("writes other tools' files only when asked", async () => {
    const plain = await run();
    expect(["AGENTS.md", ".codex", ".agents"].filter((f) => existsSync(join(plain.cwd, f)))).toEqual([]);
    const both = await run("--codex", "--agy");
    expect(["AGENTS.md", ".codex/config.toml", ".agents/mcp_config.json"].filter((f) => !existsSync(join(both.cwd, f)))).toEqual([]);
  }, 20_000);

  test("refuses an option it does not know", async () => {
    const r = await run("--codx");
    expect(r.code).toBe(1);
    expect(r.out).toContain("--codx");
    expect(existsSync(join(r.cwd, ".mcp.json"))).toBe(false);
  }, 20_000);
});
