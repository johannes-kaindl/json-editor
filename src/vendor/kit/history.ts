// vendored from code-kit@0.105.0, src/ts/pure/history.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Undo and redo as a snapshot stack: `History<T>`. Mutable, no I/O, no host API.
 *
 *  **Contract.** The caller pushes a snapshot BEFORE it changes its state (`push(before)`), and hands over the CURRENT state when it steps back or forward:
 *  `undo(current)` returns the snapshot to restore and keeps `current` for `redo`; `redo(current)` does the same the other way round. A `push` empties the redo
 *  stack (a new edit after a step back ends the branch you stepped away from). The stack keeps at most `capacity` snapshots (default 100); the OLDEST one drops
 *  first. A snapshot is whatever the caller stores: a string, or, for a drawing, a list of references to immutable strokes (cheap to keep).
 *
 *  **Limits.** `undo` and `redo` return `null` when there is nothing to step to, so `null` and `undefined` are no usable snapshots (an `undefined` snapshot is
 *  read as an empty stack, a `null` one is indistinguishable from the end). Ask `canUndo()`/`canRedo()` first when `T` may be nullable. The stack never copies
 *  a snapshot: pushing an object and then mutating it changes the stored one too, so push values the caller will not mutate. A `capacity` of 0 or less keeps
 *  nothing (every `push` drops at once); a capacity that is not a number (`NaN`) never trims.
 *
 *  **Not this module:** `rounds` (the list of LLM rounds with a selected one, nothing is cut off) and calendar-notes' `planUndoLast` (a plan for a vault
 *  command, not a state stack).
 *
 *  Origin: `json-editor/src/core/history.ts` (49 lines, the only undo stack of the plugins; `/usr/bin/grep -rn "undoStack\|redoStack\|canUndo"` over `obsidian-plugins/`
 *  found no other, `naehte_suche.py history undo redo` 2026-12-02), lifted unchanged in behaviour (Welle 40, ck40c, DrawPad stage 1, task "DrawPad Etappe 1").
 *  `tests/history.test.ts` runs a random sequence of operations against a verbatim copy of the json-editor class. */

const DEFAULT_CAPACITY = 100;

export class History<T> {
  private undoStack: T[] = [];
  private redoStack: T[] = [];

  constructor(private readonly capacity: number = DEFAULT_CAPACITY) {}

  /** Remember the state as it was BEFORE a change; empties the redo stack. */
  push(state: T): void {
    this.undoStack.push(state);
    if (this.undoStack.length > this.capacity) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  /** Step back: returns the last pushed snapshot, or `null` when there is none. `currentState` (the state after the change) goes to the redo stack. */
  undo(currentState: T): T | null {
    const last = this.undoStack.pop();
    if (last === undefined) return null;
    this.redoStack.push(currentState);
    return last;
  }

  /** Step forward again: returns the snapshot the last `undo` stepped away from, or `null`. `currentState` goes back to the undo stack. */
  redo(currentState: T): T | null {
    const next = this.redoStack.pop();
    if (next === undefined) return null;
    this.undoStack.push(currentState);
    return next;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Forget both stacks (a new document was opened, or a save point you cannot step behind). */
  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
