// vendored from obsidian-kit@0.172.0, src/pure/quiet-json.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Fremder Text in einem JSON-Codeblock einer Notiz. Rein, ein zweiter Durchgang ändert nichts. */
import { quietNewMarks } from "./quiet-code";

const HOLD = "\u2060";

/** `json` ohne ein neues `<%`: Es steht als `\u003c%` da, gelesen ist es derselbe Wert. Das unsichtbare Zeichen von `quietMarks` käme dagegen im gelesenen Wert mit an.
 *  Was in `before` (dem Block, den `json` ersetzt) im ganzen Wortlaut stand, bleibt. */
export function quietJson(json: string, before = ""): string {
  const quiet = quietNewMarks(json, before);
  let out = "", from = 0;
  // Bis `at` ist `quiet` um die schon gefundenen Zeichen länger als `json`.
  for (let at = quiet.indexOf(HOLD), added = 0; at >= 0; at = quiet.indexOf(HOLD, at + 1)) {
    if (json.charAt(at - added) === HOLD) continue;
    const cut = at - added++;
    // Vor oder hinter der Stelle kann statt des Zeichens seine HTML-Schreibweise stehen (`&lt;`): Dann steht das `&` umschrieben da.
    const entity = /&[a-z0-9#]+;?$/i.exec(json.slice(Math.max(from, cut - 12), cut));
    const start = json.charAt(cut - 1) === "<" ? cut - 1 : entity !== null ? cut - entity[0].length : json.charAt(cut) === "&" ? cut : -1;
    if (start < from) continue;
    out += `${json.slice(from, start)}${json.charAt(start) === "<" ? "\\u003c" : "\\u0026"}`;
    from = start + 1;
  }
  return out + json.slice(from);
}
