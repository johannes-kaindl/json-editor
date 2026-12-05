// vendored from code-kit@0.112.0, src/ts/pure/reorder.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Where a dragged entry of a list goes. Pure: no I/O, no DOM.
 *
 *  Origin: json-editor `core/edit.ts` `computeInsertionIndex` (obsidian-kit `src/apps/json-editor`, Welle 42; the reviewer of the
 *  Bibliothek-Gate refused the app-local copy: two indices and a side, nothing of JSON in it). Taken over unchanged; consumer json-editor,
 *  for array items and object keys. */

/** The half of the target row the drop landed on. */
export type DropPosition = "before" | "after";

/** The splice index for the dragged entry AFTER it has been taken out of its old position: `list.splice(from, 1)`, then
 *  `list.splice(computeInsertionIndex(from, to, side), 0, item)` puts it directly before or after the entry that stood at `to`.
 *  Returns `fromIdx` for a drop that changes nothing (onto itself, or onto the near side of a neighbour). The indices are not validated. */
export function computeInsertionIndex(fromIdx: number, toIdx: number, dropPosition: DropPosition): number {
  if (fromIdx === toIdx) return fromIdx;
  const adjustedTarget = toIdx > fromIdx ? toIdx - 1 : toIdx;
  return dropPosition === "after" ? adjustedTarget + 1 : adjustedTarget;
}
