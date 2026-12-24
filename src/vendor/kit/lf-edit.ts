// vendored from obsidian-kit@0.167.0, src/pure/lf-edit.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Editing a text in a field that knows only LF (a `<textarea>`), without changing what was not edited: line ends (CRLF, CR, mixed)
 *  and a leading BOM stay. Pure. */

const BOM = "\uFEFF";

/** `text` as the field holds it: without the BOM, every line end as `\n`. */
export function toLf(text: string): string {
  return (text.startsWith(BOM) ? text.slice(1) : text).replace(/\r\n?/g, "\n");
}

/** `edited` (the LF form of `original` after an edit) with the line ends and the BOM of `original`. Lines before and after the
 *  change keep their end; inside it the ends are matched from the back (the rest of a split line keeps the old one), added lines
 *  get CRLF if `original` has one, else its first end. */
export function applyLfEdit(original: string, edited: string): string {
  if (edited === toLf(original)) return original;
  const bom = original.startsWith(BOM) ? BOM : "";
  // Lines and ends alternate: the even parts are the lines, the odd ones their ends.
  const parts = original.slice(bom.length).split(/(\r\n|\r|\n)/);
  const lines = parts.filter((_, i) => i % 2 === 0);
  const ends = parts.filter((_, i) => i % 2 === 1);
  const eol = ends.includes("\r\n") ? "\r\n" : (ends[0] ?? "\n");
  const next = edited.split("\n");
  const max = Math.min(lines.length, next.length);
  let head = 0;
  while (head < max && lines[head] === next[head]) head++;
  let tail = 0;
  while (tail < max - head && lines[lines.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  const shift = lines.length - next.length;
  let previous = "";
  return bom + next.map((line, i) => {
    if (i === next.length - 1) return line;
    let old: string | undefined;
    if (i < head) old = ends[i];
    else if (i + shift >= head) old = ends[i + shift];
    let end = old ?? eol;
    // `\r`, an empty line and `\n` would read as one CRLF.
    if (previous === "\r" && line === "" && end === "\n") end = "\r";
    previous = end;
    return line + end;
  }).join("");
}
