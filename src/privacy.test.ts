/**
 * `<private>` is the user's only lever for keeping something out of memory
 * entirely, so its edge cases matter more than its happy path.
 */

import { describe, test, expect } from "bun:test";
import { parseRedacted, redactSecrets, stripPrivate } from "./privacy.js";

describe("stripPrivate", () => {
  test("removes a private block and keeps the rest", () => {
    expect(stripPrivate("before <private>secret</private> after")).toBe("before  after");
  });

  test("removes several blocks", () => {
    expect(stripPrivate("a <private>x</private> b <private>y</private> c")).toBe("a  b  c");
  });

  test("is case-insensitive on the tags", () => {
    expect(stripPrivate("a <PRIVATE>x</PRIVATE> b")).toBe("a  b");
  });

  test("returns null when everything was private", () => {
    expect(stripPrivate("<private>all of it</private>")).toBeNull();
    expect(stripPrivate("   <private>all of it</private>  ")).toBeNull();
  });

  test("returns null for empty input", () => {
    expect(stripPrivate("")).toBeNull();
    expect(stripPrivate("   ")).toBeNull();
  });

  test("drops the tail of an unterminated block", () => {
    // Nothing marks where the secret ends, so the only safe reading is that
    // everything after the tag is secret. Keeping it failed open on the one
    // construct whose whole purpose is to withhold something.
    expect(stripPrivate("keep this <private>unterminated")).toBe("keep this");
  });

  test("an unterminated block that opens the message yields null", () => {
    expect(stripPrivate("<private>sk-ant-secret-with-no-closing-tag")).toBeNull();
  });

  test("passes ordinary text through trimmed", () => {
    expect(stripPrivate("  nothing private here  ")).toBe("nothing private here");
  });

  test("handles multi-line blocks", () => {
    expect(stripPrivate("head\n<private>\nkey=abc\n</private>\ntail")).toBe("head\n\ntail");
  });
});

describe("redactSecrets", () => {
  // Assembled at runtime so no key-shaped string sits in the repo.
  const body = "aB3dE5fG7h".repeat(4);
  const keys = [
    `sk-ant-api03-${body}`, `sk-proj-${body}`, `sk-${body}`, `sk_live_${body}`,
    `ghp_${body}`, `github_pat_${body}`, `npm_${body}`, `xoxb-${body}`, `AIza${body}`,
    "AKIA" + "ABCD1234".repeat(2), `eyJ${body}.eyJ${body}.${body}`,
  ];

  test("removes known key formats and keeps the text around them", () => {
    for (const key of keys) {
      expect(redactSecrets(`before ${key} after`)).toBe("before [redacted] after");
    }
  });

  test("removes a key that was cut short", () => {
    expect(redactSecrets(`x sk-ant-api03-${body.slice(0, 6)}`)).toBe("x [redacted]");
  });

  test("removes private keys, with or without the closing line", () => {
    const begin = "-----BEGIN RSA PRIVATE" + " KEY-----";
    expect(redactSecrets(`a ${begin}\n${body}\n-----END RSA PRIVATE KEY----- b`)).toBe("a [redacted] b");
    expect(redactSecrets(`a ${begin}\n${body}`)).toBe("a [redacted]");
  });

  test("removes values of secret variables, bearer tokens and URL passwords", () => {
    expect(redactSecrets('DB_PASSWORD="hunter2hunter2"')).toBe('DB_PASSWORD="[redacted]"');
    expect(redactSecrets('{\\"API_KEY\\": \\"abcdef123456\\"}')).toBe('{\\"API_KEY\\": \\"[redacted]\\"}');
    expect(redactSecrets(`Authorization: Bearer ${body}`)).toBe("Authorization: Bearer [redacted]");
    const uri = (password: string) => ["postgres://app", `${password}@db`, "5432/x"].join(":");
    expect(redactSecrets(uri("s3cretpw"))).toBe(uri("[redacted]"));
  });

  test("leaves ordinary development text alone", () => {
    for (const text of [
      'APSOLUT_CORTEX_ANTHROPIC_API_KEY="op://Private/Item/field"',
      "GITHUB_TOKEN=${{ secrets.GITHUB_TOKEN }}",
      "const API_KEY = process.env.API_KEY",
      "set API_KEY in settings; MAX_TOKENS=100000000; PRIMARY_KEY=customer_id",
      "commit 9ef029b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7 in task-list-component",
      "https://example.com:8080/path?token=x and http://localhost:3000",
      "password reset flow uses a token: string",
    ]) {
      expect(redactSecrets(text)).toBe(text);
    }
  });

  test("applies to everything that goes through stripPrivate", () => {
    expect(stripPrivate(`use ${keys[0]}`)).toBe("use [redacted]");
  });

  test("parseRedacted reaches nested strings and keeps other values", () => {
    expect(parseRedacted(JSON.stringify({ a: [{ b: keys[0] }], n: 1, t: true })))
      .toEqual({ a: [{ b: "[redacted]" }], n: 1, t: true });
  });
});
