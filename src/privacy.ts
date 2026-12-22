const REDACTED = "[redacted]";

/** Credentials recognisable on their own. Minimums are low so a cut-off key still matches. */
const SECRETS = new RegExp(
  [
    "-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----(?:[\\s\\S]*?-----END [A-Z ]{0,30}PRIVATE KEY-----|[\\s\\S]*)",
    "(?<![A-Za-z0-9_-])(?:" +
      [
        "sk-(?:ant|proj|svcacct|admin|or)-[A-Za-z0-9_-]{8,}",
        "sk-[A-Za-z0-9]{20,}",
        "[sr]k_(?:live|test)_[A-Za-z0-9]{8,}",
        "gh[pousr]_[A-Za-z0-9]{12,}",
        "github_pat_[A-Za-z0-9_]{12,}",
        "glpat-[A-Za-z0-9_-]{12,}",
        "(?:AKIA|ASIA)[0-9A-Z]{16}",
        "npm_[A-Za-z0-9]{20,}",
        "xox[abeoprs]-[A-Za-z0-9-]{10,}",
        "AIza[A-Za-z0-9_-]{30,}",
        "hf_[A-Za-z0-9]{20,}",
        "ops_eyJ[A-Za-z0-9_-]{10,}",
        "eyJ[A-Za-z0-9_-]{8,}\\.eyJ[A-Za-z0-9_-]{8,}(?:\\.[A-Za-z0-9_-]*)?",
      ].join("|") +
      ")",
  ].join("|"),
  "g"
);

const BEARER = /\b(Bearer\s+)[A-Za-z0-9._~+/-]{20,}=*/gi;
/** scheme://user:password@host */
const URL_PASSWORD = /\b([a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@"']{0,100}:)[^\s@/"']{1,200}(?=@)/gi;
/** STRIPE_SECRET=…, "DB_PASSWORD": "…". Skips references such as $VAR and op://. */
const ENV_SECRET =
  /\b([A-Z0-9_]{0,60}(?:API_?KEY|ACCESS_KEY|SECRET_KEY|PRIVATE_KEY|AUTH_KEY|SECRET|TOKEN|PASSWORD|PASSWD)\\?["']?\s{0,3}[=:]\s{0,3}\\?["']?)(?!op:\/\/|process\.|import\.|os\.)[^\s"'\\$<>{}()[\],;]{8,}/g;

/**
 * Replace credentials with `[redacted]`.
 *
 * Works on known formats and on secret-looking variable names, so it reduces
 * the chance of storing a key; it cannot promise to catch every one.
 */
export function redactSecrets(text: string): string {
  return text
    .replace(SECRETS, REDACTED)
    .replace(BEARER, `$1${REDACTED}`)
    .replace(URL_PASSWORD, `$1${REDACTED}`)
    .replace(ENV_SECRET, `$1${REDACTED}`);
}

/** JSON.parse that redacts every string, before anything can cut a key in half. */
export function parseRedacted(json: string): unknown {
  return JSON.parse(json, (_key, value) =>
    typeof value === "string" ? redactSecrets(value) : value
  );
}

/**
 * Strip <private>...</private> blocks from text, and redact credentials.
 * Returns null if the entire content is private.
 *
 * An unterminated `<private>` (the user opened the tag and the closing tag
 * never arrived, because the message was truncated or they simply forgot)
 * discards everything from the tag onward. This used to keep the text —
 * failing open on the one construct whose entire purpose is to withhold
 * something. A forgotten `>` is not consent to store a secret.
 */
export function stripPrivate(text: string): string | null {
  let result = text;
  let start: number;
  while ((start = result.toLowerCase().indexOf("<private>")) !== -1) {
    const end = result.toLowerCase().indexOf("</private>", start);
    if (end === -1) {
      // Fail closed: drop the open tag and all text after it.
      result = result.slice(0, start);
      break;
    }
    result = result.slice(0, start) + result.slice(end + "</private>".length);
  }
  const stripped = redactSecrets(result).trim();
  return stripped.length > 0 ? stripped : null;
}
