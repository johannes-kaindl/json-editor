// vendored from obsidian-kit@0.132.0, src/apps/json-editor/core/repair/fence.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Zaun-Suche im Notiztext — obsidian-frei. Der Reparatur-Ablauf ersetzt nur den INHALT eines
 *  Codeblocks, nie die Notiz: dafuer braucht er die Zeilen des Blocks (`start`/`end` sind die
 *  Zaun-Zeilen selbst, wie bei `ctx.getSectionInfo`). Geschrieben wird mit `writeBlockBody` des Kits. */

import { findFenceAt as scanFenceAt } from "../../../../kit/fences";

export type FenceLang = "json" | "jsonc";

export interface Fence {
  lang: FenceLang;
  /** Zeile des oeffnenden Zauns (0-basiert). */
  start: number;
  /** Zeile des schliessenden Zauns. */
  end: number;
  /** Inhalt zwischen den Zaeunen, Zeilen mit "\n" verbunden. */
  content: string;
}

/** Der ```json-/```jsonc-Block, in dem `line` liegt (Zaun-Zeilen eingeschlossen), sonst null.
 *
 *  Die Suche ist der Zaun-Scanner des Kits (code-kit `fences`, CommonMark: Einzug bis drei Spalten). Drei Abweichungen gegen die frühere eigene Fassung, gemessen
 *  am 2026-11-15 (code-kit-Test `fences-scanner`), hier entschieden und in `tests/core/repair/fence.test.ts` festgehalten:
 *  1. Der Rumpf einer CRLF-Notiz kommt LF-verbunden (früher mit `\r` je Zeile); der Palettenbefehl liest den Editor, und der gibt nur `\n`.
 *  2. Ein ```json-Zaun INNERHALB eines anderen Zauns (etwa in einem ```md-Beispiel) ist Inhalt des äußeren, kein Block mehr.
 *  3. Die Sprache ist das erste Wort der Info-Zeile: ```json title="x" gilt als json (Obsidian reicht dem Code-Block-Prozessor ebenfalls das erste Wort). */
export function findFenceAt(text: string, line: number): Fence | null {
  const f = scanFenceAt(text, line, { maxIndent: 3 });
  // Ein nie geschlossener Zaun hat keine verlaesslichen Grenzen — dort wird nichts repariert.
  if (f === null || !f.closed || (f.lang !== "json" && f.lang !== "jsonc")) return null;
  // Seit code-kit 0.78.0 findet der Scanner auch `- ```json`. Dessen Rumpf kommt ohne den Einzug des Listenpunkts und passt nie auf die Zeilen
  // der Notiz; geschrieben wird dort nicht (wie obsidian-kit `panel-accept`), also ist die Zeile des Zauns kein Block für die Reparatur.
  if (!/^[ \t]*[`~]/.test(text.split("\n")[f.openLine] ?? "")) return null;
  return { lang: f.lang, start: f.openLine, end: f.closeLine, content: f.body };
}
