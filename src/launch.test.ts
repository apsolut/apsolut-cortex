import { afterEach, describe, expect, test } from "bun:test";
import { KEY_VAR, keyFromEnvText, resolveKey, withoutSharedServer } from "./launch.js";

describe("keyFromEnvText", () => {
  test("reads quoted, bare and exported values", () => {
    expect(keyFromEnvText(`# note\n${KEY_VAR}="op://My Vault/Item/field"\r\n`)).toBe("op://My Vault/Item/field");
    expect(keyFromEnvText(`export ${KEY_VAR}=abc # comment`)).toBe("abc");
  });

  test("ignores every other variable, including ANTHROPIC_API_KEY", () => {
    expect(keyFromEnvText("ANTHROPIC_API_KEY=x\nOTHER=y")).toBeUndefined();
    expect(keyFromEnvText(`#${KEY_VAR}=x`)).toBeUndefined();
    expect(keyFromEnvText(`${KEY_VAR}=""`)).toBeUndefined();
  });
});

describe("resolveKey", () => {
  const saved = process.env[KEY_VAR];
  afterEach(() => {
    if (saved === undefined) delete process.env[KEY_VAR];
    else process.env[KEY_VAR] = saved;
  });

  test("a key already in the environment wins", () => {
    process.env[KEY_VAR] = "from-env";
    expect(resolveKey(["/nope"])).toBe("from-env");
  });

  test("says where to put the key when there is none", () => {
    delete process.env[KEY_VAR];
    expect(() => resolveKey(["/nope/.env.local"])).toThrow("/nope/.env.local");
  });
});

test("Codex runs without its shared server when it has one", () => {
  expect(withoutSharedServer(["resume"], "  --no-daemon  Run without")).toEqual(["--no-daemon", "resume"]);
  expect(withoutSharedServer(["--no-daemon"], "--no-daemon")).toEqual(["--no-daemon"]);
  expect(withoutSharedServer(["resume"], "older help")).toEqual(["resume"]);
});
