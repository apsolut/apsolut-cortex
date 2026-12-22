/**
 * Does one memory restate another, or does it change it?
 *
 * Embeddings cannot tell: "Always squash commits" and "Never squash commits"
 * score 0.99. Insert-time dedup used to trust that score alone, so a reversed
 * rule was dropped and the old one had its weight raised.
 *
 * Biased toward "changed" on purpose. A false split stores a redundant row;
 * a false merge loses the new fact.
 */

const NEGATIONS = new Set([
  "no", "not", "never", "cannot", "without", "avoid", "stop", "stopped",
  "dont", "doesnt", "didnt", "isnt", "arent", "wasnt", "wont", "cant",
  "shouldnt", "mustnt", "neither", "nor", "longer",
]);

const OPPOSITES: Array<[string, string]> = [
  ["enabled", "disabled"], ["enable", "disable"], ["on", "off"],
  ["true", "false"], ["allow", "deny"], ["allowed", "forbidden"],
  ["accepted", "rejected"], ["accept", "reject"], ["public", "private"],
  ["required", "optional"], ["include", "exclude"], ["before", "after"],
  ["synchronously", "asynchronously"], ["sync", "async"],
];

/** Words that make a sentence depend on the order of what surrounds them. */
const ORDERING = ["before", "after", "over", "than"];

/** Words that carry no fact of their own. */
const FILLER = new Set([
  "a", "an", "the", "this", "that", "these", "those", "it", "its", "we", "our",
  "is", "are", "was", "were", "be", "been", "has", "have", "do", "does",
  "should", "must", "will", "can", "and", "then", "so", "now", "in", "of",
  "for", "to", "by", "with", "where", "which", "when", "there", "use", "uses",
]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}_.\-/@]+/u)
    .map((w) => w.replace(/^[.\-/]+|[.\-/]+$/g, ""))
    .filter(Boolean);
}

function numbers(tokens: string[]): string {
  return [...new Set(tokens.filter((t) => /\d/.test(t)))].sort().join(" ");
}

/** Crude on purpose: enough to match retry/retries/retried. */
function stem(word: string): string {
  return word.length > 4 ? word.replace(/(?:ies|ied|ing|es|ed|s|e|y)$/, "") : word.replace(/s$/, "");
}

/**
 * True when `incoming` adds nothing to `stored`, so dropping it is safe.
 * Not symmetric: a shorter restatement merges, one that adds a detail does not.
 */
export function restatesSameFact(stored: string, incoming: string): boolean {
  const wa = words(stored);
  const wb = words(incoming);
  if (wa.join(" ") === wb.join(" ")) return true;

  if (numbers(wa) !== numbers(wb)) return false;

  const negations = (tokens: string[]) => tokens.filter((t) => NEGATIONS.has(t)).length;
  if (negations(wa) !== negations(wb)) return false;

  const sa = new Set(wa);
  const sb = new Set(wb);
  const flipped = OPPOSITES.some(([x, y]) =>
    (sa.has(x) && !sb.has(x) && sb.has(y) && !sa.has(y)) ||
    (sa.has(y) && !sb.has(y) && sb.has(x) && !sa.has(x))
  );
  if (flipped) return false;

  // Same words, other order: "lint before tests" / "tests before lint".
  const sameWords = [...wa].sort().join(" ") === [...wb].sort().join(" ");
  if (sameWords && ORDERING.some((w) => sa.has(w))) return false;

  // Any new content word may be a new value: "through Braintree" / "through Adyen".
  const known = new Set(wa.map(stem));
  return wb.every((w) => FILLER.has(w) || known.has(stem(w)));
}
