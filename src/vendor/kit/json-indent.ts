// vendored from code-kit@0.112.0, src/ts/pure/json-indent.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** How is this JSON or JSONC text indented? Ask the ORIGINAL text before you write it again, so a file somebody else owns keeps its layout.
 *  Pure: no I/O.
 *
 *  Origin: two predecessors in obsidian-kit, lifted in Welle 42 (the reviewer of the Bibliothek-Gate refused the app-local copy):
 *  json-editor `core/jsonc.ts` `detectIndent` (a width in spaces) and settings-assistant `core/patch.ts` `indentOf` (the string for
 *  `JSON.stringify`). This returns the string; a caller that formats with spaces derives its width from it.
 *
 *  Which line counts: the first indented line that stands ONE level deep (inside the outermost bracket only) and begins with content,
 *  not with a closing bracket or a comment. In a layout written by hand a deeper line may come first; it does not say what one level is.
 *  Without such a line the first indented line counts, whatever its depth.
 *
 *  Where it differs from the predecessors (each pinned in `tests/json-indent.test.ts` against verbatim copies):
 *  - any content counts as an indented line, not only a `"` (`indentOf` missed the indent of a root array of numbers);
 *  - comment lines do not count (`detectIndent` took the ` * ` of a header comment for an indent of 1), neither does a line that begins
 *    with `*` after its indent;
 *  - only a line feed starts a line (`indentOf` also matched behind a U+2028 inside a string).
 *
 *  Limit: a text whose line ends are a lone carriage return counts as one line, as it did before. */

/** Two spaces: what both predecessors fell back to. */
const FALLBACK = "  ";

/** The leading blanks of the first indented line. The class after them excludes blanks, so the match does not backtrack over a long run. */
const INDENTED_LINE = /\n([ \t]+)[^\s*]/;

/** What may begin a line one level deep that tells the indent: no blank, no closing bracket, no comment. */
const CONTENT = /[^\s*/}\]]/;

/** Behind the string that opens at `from`: after its closing quote, or at the line feed that cuts it short. */
function afterString(text: string, from: number): number {
  let i = from + 1;
  while (i < text.length && text[i] !== '"' && text[i] !== "\n") i += text[i] === "\\" && text[i + 1] !== "\n" ? 2 : 1;
  return text[i] === '"' ? i + 1 : i;
}

/** The leading blanks of the line that begins at `from`, when it has some and content follows them; else `null`. */
function indentBeforeContent(text: string, from: number): string | null {
  let i = from;
  while (text[i] === " " || text[i] === "\t") i++;
  return i > from && CONTENT.test(text.charAt(i)) ? text.slice(from, i) : null;
}

/** The indent of the first line one level deep, or `null`. One pass that skips strings and comments and stops at the first hit. */
function firstLevelIndent(text: string): string | null {
  let depth = 0;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') i = afterString(text, i);
    else if (c === "/" && text[i + 1] === "/") {
      const end = text.indexOf("\n", i);
      i = end === -1 ? text.length : end;
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
    } else {
      if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") depth--;
      else if (c === "\n" && depth === 1) {
        const indent = indentBeforeContent(text, i + 1);
        if (indent !== null) return indent;
      }
      i++;
    }
  }
  return null;
}

/** The third argument of `JSON.stringify` that keeps the layout of `text`: `""` when the text stands on one line (compact; trailing blank
 *  lines do not count), else the leading spaces or tabs of the line that shows one level of indent (see the module header), else two spaces.
 *  @example detectJsonIndent('{\n\t"a": 1\n}') // → "\t" */
export function detectJsonIndent(text: string): string {
  if (!text.trimEnd().includes("\n")) return "";
  return firstLevelIndent(text) ?? INDENTED_LINE.exec(text)?.[1] ?? FALLBACK;
}
