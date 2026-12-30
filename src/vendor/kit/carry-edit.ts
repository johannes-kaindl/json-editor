// vendored from obsidian-kit@0.172.0, src/pure/carry-edit.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Einen gemerkten Stand eines Textes um eine Änderung ergänzen, die inzwischen von außen kam (Abgleich, anderes Programm). Damit nimmt „Rückgängig“ nur die eigene Änderung zurück und nicht auch die fremde. Rein. */

/** Das Stück von `was`, das in `now` anders ist: von `from` bis `to` steht dort jetzt `text`. */
function span(was: string, now: string): { from: number; to: number; text: string } {
  const most = Math.min(was.length, now.length);
  let head = 0, tail = 0;
  while (head < most && was[head] === now[head]) head++;
  while (tail < most - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  return { from: head, to: was.length - tail, text: now.slice(head, now.length - tail) };
}

/** `other`, ein anderer Stand von `was`, mit der Änderung, die aus `was` `now` machte. `null`, wenn beide dieselbe Stelle betreffen oder direkt aneinander liegen: Dann weiß niemand, was gemeint ist. */
export function carryEdit(other: string, was: string, now: string): string | null {
  if (was === now) return other;
  if (other === was) return now;
  const theirs = span(was, now), mine = span(was, other);
  if (theirs.to < mine.from) return other.slice(0, theirs.from) + theirs.text + other.slice(theirs.to);
  if (theirs.from <= mine.to) return null;
  const moved = other.length - was.length;
  return other.slice(0, theirs.from + moved) + theirs.text + other.slice(theirs.to + moved);
}
