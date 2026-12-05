// vendored from code-kit@0.112.0, src/ts/pure/json-roundtrip.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Would writing parsed JSON back change a number? `JSON.parse` turns every number into a double and `JSON.stringify` prints that double,
 *  so a rewrite of a file somebody else owns silently changes 64-bit ids beyond 2^53 and turns overflowing literals into `null`.
 *  Ask this about the ORIGINAL text before you serialize it again.
 *
 *  Origin: json-editor `core/roundtrip.ts` (obsidian-kit `src/apps/json-editor`, Welle 42; the reviewer of the Bibliothek-Gate refused the
 *  app-local copy). Second consumer: settings-assistant, which writes other plugins' `data.json`. */

const isDigit = (c: string | undefined): boolean => c !== undefined && c >= "0" && c <= "9";

/** The magnitude a number literal writes, as significant digits (no leading or trailing zeros, "" for zero) times 10^exp. `null` for text
 *  that is not a number literal. One pass over the literal. */
function decimalOf(literal: string): { digits: string; exp: number } | null {
  const m = /^-?([0-9]*)(?:\.([0-9]*))?(?:[eE]([+-]?[0-9]*))?$/.exec(literal);
  if (m === null) return null;
  const fraction = m[2] ?? "";
  const all = (m[1] ?? "") + fraction;
  let from = 0;
  while (from < all.length && all[from] === "0") from++;
  let to = all.length;
  while (to > from && all[to - 1] === "0") to--;
  return { digits: all.slice(from, to), exp: Number(m[3] ?? "0") - fraction.length + (all.length - to) };
}

/**
 * Does this number literal lose VALUE (not just formatting) when parsed into a
 * JS number and serialized back? Judged against what the rewrite prints:
 *
 * - A literal that overflows to ±Infinity, or a non-zero one that underflows to
 *   0, is lossy.
 * - An integer VALUE, however it is written (`9007199254740993`,
 *   `9007199254740993.0`, `9007199254740993e0`), is lossy iff it is not the
 *   value `JSON.stringify` prints for the double. So 64-bit ids beyond 2^53 are
 *   caught, while what a JavaScript writer stored itself (`18446744073709552000`
 *   for 2^64) is not. The exact value of a double (`18446744073709551616`) is
 *   caught too: the rewrite prints other digits, and a reader outside JavaScript
 *   gets another integer.
 * - A fraction is treated as value-preserving: `1.0` → `1`, `2.50` → `2.5` change
 *   only the format. (Trade-off: an over-precise decimal like
 *   0.123456789012345678 is NOT flagged — rare in real configs, and worth it to
 *   avoid false positives on common files.)
 */
function literalLosesValue(literal: string): boolean {
  if (!/[0-9]/.test(literal)) return false; // no digit → not a real number literal (e.g. a lone "-")
  const n = Number(literal);
  if (!Number.isFinite(n)) return true; // overflow to ±Infinity
  const written = decimalOf(literal);
  if (written === null || written.digits === "") return false; // zero
  if (n === 0) return true; // underflow
  if (written.exp < 0) return false; // a fraction: format-only (see above)
  const printed = decimalOf(String(Math.abs(n)));
  return printed === null || printed.digits !== written.digits || printed.exp !== written.exp;
}

/**
 * Detect whether parsing `text` as JSON and re-serializing it would silently
 * change a number's VALUE — integers beyond 2^53 (typical 64-bit IDs) lose
 * precision, and overflowing literals collapse to Infinity.
 *
 * Works on the ORIGINAL text and compares number TOKENS only: it scans the
 * document, skips string contents (so numeric-looking text inside strings or
 * keys never triggers) and skips `//` / block comments (so a hyphen or a big
 * number inside a .jsonc comment never triggers), and tests each bare number
 * literal with literalLosesValue. Whitespace/indent and value-preserving format
 * normalization are inherently ignored.
 *
 * Pure — no Obsidian imports. Returns true on the FIRST lossy literal found.
 */
export function hasNumberRoundtripLoss(text: string): boolean {
  const n = text.length;
  let i = 0;
  let inString = false;

  while (i < n) {
    const c = text[i];

    if (inString) {
      if (c === "\\") {
        i += 2; // skip the escaped character
        continue;
      }
      if (c === '"') inString = false;
      i++;
      continue;
    }

    if (c === '"') {
      inString = true;
      i++;
      continue;
    }

    // Skip comments (.jsonc). Comment bodies contain prose — a hyphenated word
    // like "App-Konfiguration" or a big number in a note must never be scanned
    // as a value literal. In strict .json these sequences can't appear outside
    // strings, so this is a no-op there.
    if (c === "/" && text[i + 1] === "/") {
      i += 2;
      while (i < n && text[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      i += 2;
      while (i < n && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i += 2; // skip the closing */
      continue;
    }

    // Outside a string, JSON keys are always quoted, so any bare number is a
    // value. A number literal starts with '-' or a digit.
    if (c === "-" || isDigit(c)) {
      const start = i;
      if (text[i] === "-") i++;
      while (i < n && isDigit(text[i])) i++;
      if (text[i] === ".") {
        i++;
        while (i < n && isDigit(text[i])) i++;
      }
      if (text[i] === "e" || text[i] === "E") {
        i++;
        if (text[i] === "+" || text[i] === "-") i++;
        while (i < n && isDigit(text[i])) i++;
      }
      const literal = text.slice(start, i);
      if (literalLosesValue(literal)) return true;
      continue;
    }

    i++;
  }

  return false;
}
