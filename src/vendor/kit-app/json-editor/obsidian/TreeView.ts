// vendored from obsidian-kit@0.172.0, src/apps/json-editor/obsidian/TreeView.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { canHoldInTree, valueAtStrict } from "../../../kit/json-document";
import { type JsonType, JsonEditError, editValue, jsonTypeOf } from "../../../kit/json-edit";
import { parsePathStr, pathToString, findMatches } from "../../../kit/json-path";
import { renderTree } from "../core/render";
import type { JsonPath, JsonValue, MarkerStyle } from "../core/types";
import { t } from "../../../kit/i18n";
import { computeInsertionIndex } from "../../../kit/reorder";
import { createAddAffordance } from "./AddAffordance";
import { addCopyButton } from "./CopyButton";
import { createRowActions } from "./RowActions";
import { openTypeMenu } from "./TypeMenu";
import { activeDoc, elementFactory, makeEl } from "./dom";

export interface TreeViewOptions {
  readonly?: boolean;
  markerStyle?: MarkerStyle;
  autoCollapseDepth?: number;
  /** Fired on an inline value edit with the edited path + new value. The adapter
   *  maps this to the .json (serialize) or .jsonc (source-text) mutation path. */
  onValueEdit?: (path: JsonPath, newVal: JsonValue) => void;
  onPathClick?: (path: JsonPath) => void;
  /** Fired when the user changed the collapsed state of a single container. */
  onCollapseChange?: () => void;
  onValueHover?: (target: HTMLElement, path: JsonPath, value: JsonValue) => void;
  onBeforeRender?: () => void;
  /**
   * Called when the user requests a structural mutation. The callback is
   * responsible for invoking the core edit op, pushing onto history, and
   * (eventually) calling treeView.setValue() with the result. Errors thrown
   * from the core op will be surfaced via the optional onError callback.
   */
  onAddKey?: (parentPath: JsonPath, key: string) => void;
  onAddItem?: (parentPath: JsonPath) => void;
  onDelete?: (path: JsonPath) => void;
  onRenameKey?: (path: JsonPath, newKey: string) => void;
  onMoveItem?: (parentPath: JsonPath, fromIdx: number, toIdx: number) => void;
  onMoveKey?: (parentPath: JsonPath, key: string, toPos: number) => void;
  onChangeType?: (path: JsonPath, newType: JsonType) => void;
  onError?: (err: Error) => void;
  /** Fired by a container row's "Show as root" button. */
  onFocusRequest?: (path: JsonPath) => void;
  /**
   * When true (Obsidian mobile), suppress hover/DnD affordances; actions come
   * from a long-press menu instead. Injected from JsonFileView's Platform.isMobile.
   */
  touchMode?: boolean;
  /**
   * Touch-mode only: fired on long-press (contextmenu) of a row. The host opens
   * the consolidated RowMenu. Receives the originating event and the row path.
   */
  onContextMenu?: (evt: MouseEvent, path: JsonPath) => void;
}

const FLASH_MS = 600;

export class TreeView {
  private current: JsonValue = null;
  /** Document path of the branch shown as the tree root; [] = the whole file. */
  private focusPath: JsonPath = [];
  private editing = false;
  private activeRow: HTMLElement | null = null;
  private dragSourcePath: JsonPath | null = null;
  private validationErrors: Map<string, string> = new Map();
  private matchPaths: string[] = [];
  private matchIndex = -1;
  /** Collapse state as it was before the current search run started. */
  private preFilterCollapsed: string[] | null = null;

  /** Live-Region fuer Ereignisse ohne eigenen Text (Kopieren). */
  private readonly announceEl: HTMLElement;

  constructor(
    private container: HTMLElement,
    private opts: TreeViewOptions,
  ) {
    this.announceEl = makeEl("div", container.ownerDocument);
    this.announceEl.className = "json-a11y-announce";
    this.announceEl.setAttribute("role", "status");
    this.announceEl.setAttribute("aria-live", "polite");
    container.appendChild(this.announceEl);
  }

  setValidationErrors(errors: Map<string, string>): void {
    this.validationErrors = errors;
    const treeRoot = this.container.querySelector<HTMLElement>(".json-tree-root");
    if (treeRoot) this.applyValidationMarkers(treeRoot);
  }

  private applyValidationMarkers(treeRoot: HTMLElement): void {
    treeRoot.querySelectorAll<HTMLElement>(".json-row.json-row-error").forEach((row) => {
      row.classList.remove("json-row-error");
      row.removeAttribute("title");
    });
    if (this.validationErrors.size === 0) return;
    for (const [pathStr, message] of this.validationErrors) {
      const row = treeRoot.querySelector<HTMLElement>(
        `.json-row[data-path="${cssEscapeAttr(pathStr)}"]`,
      );
      if (row) {
        row.classList.add("json-row-error");
        row.setAttribute("title", message);
      }
    }
  }

  setValue(value: JsonValue): void {
    this.current = value;
    // A focused branch that an edit removed (or turned into a scalar) cannot be
    // shown any more: fall back to the whole file instead of an empty tree.
    if (this.focusPath.length > 0 && !isContainer(valueAtStrict(value, this.focusPath))) {
      this.focusPath = [];
    }
    this.render();
  }

  /**
   * Show only the branch at `path` as the tree root ("show as root"). Row paths
   * stay document-relative, so editing, search and the collapse memory keep
   * working unchanged. An empty path returns to the whole file. Returns false,
   * and changes nothing, when `path` is not an object or array.
   */
  setFocus(path: JsonPath): boolean {
    if (path.length > 0 && !isContainer(valueAtStrict(this.current, path))) return false;
    this.focusPath = [...path];
    this.render();
    return true;
  }

  getFocus(): JsonPath {
    return [...this.focusPath];
  }

  getValue(): JsonValue {
    return this.current;
  }

  scrollToPath(path: JsonPath): void {
    const selector = `.json-row[data-path="${cssEscapeAttr(pathToString(path))}"]`;
    const row = this.container.querySelector<HTMLElement>(selector);
    if (!row) return;
    // A collapsed subtree is `display: none` (since 1.10.2), and scrollIntoView
    // does nothing on a hidden element — so scrolling to a row inside a closed
    // branch used to silently do nothing at all. Open the way there first.
    this.expandAncestorsOf(row);
    // Top rather than centre: the flash fades after 600ms and hover highlighting
    // takes over, so the row has to land where the eye looks first. Centring it
    // meant hunting for it again the moment the flash was gone.
    row.scrollIntoView({ block: "start", behavior: "smooth" });
    row.classList.add("json-row-flash");
    window.setTimeout(() => row.classList.remove("json-row-flash"), FLASH_MS);
  }

  /** Expand every container between the tree root and `row`, so the row is
   *  actually visible. Untouched branches stay as they were. */
  private expandAncestorsOf(row: HTMLElement): void {
    let el: HTMLElement | null = row.parentElement;
    while (el && !el.classList.contains("json-tree-root")) {
      if (el.classList.contains("json-container")) this.toggleContainer(el, true);
      el = el.parentElement;
    }
  }

  applyFilter(query: string): { matchCount: number } {
    const treeRoot = this.container.querySelector<HTMLElement>(".json-tree-root");
    if (!treeRoot) return { matchCount: 0 };

    treeRoot.classList.remove("json-filter-active");
    treeRoot.querySelectorAll(".json-match, .json-on-path, .json-match-active").forEach((el) => {
      el.classList.remove("json-match", "json-on-path", "json-match-active");
    });

    if (query.trim() === "") {
      // Give back what the search opened. Without this every search silently
      // costs the user their collapse state — and since 1.11 the stored one too.
      if (this.preFilterCollapsed !== null) {
        this.applyCollapsedPaths(this.preFilterCollapsed);
        this.preFilterCollapsed = null;
      }
      this.matchPaths = [];
      this.matchIndex = -1;
      return { matchCount: 0 };
    }

    // Snapshot once per search run, not per keystroke.
    if (this.preFilterCollapsed === null) this.preFilterCollapsed = this.collapsedPaths();

    const result = findMatches(this.current, query, { matchKeys: true, matchValues: true });

    for (const pathStr of result.matches) {
      if (pathStr === "root") continue;
      const row = treeRoot.querySelector<HTMLElement>(`[data-path="${cssEscapeAttr(pathStr)}"]`);
      row?.classList.add("json-match");
    }

    for (const pathStr of result.onPath) {
      if (pathStr === "root") continue;
      const row = treeRoot.querySelector<HTMLElement>(`[data-path="${cssEscapeAttr(pathStr)}"]`);
      row?.classList.add("json-on-path");
    }

    treeRoot.classList.add("json-filter-active");
    this.openContainersWithMatches(treeRoot);

    // findMatches walks depth-first in document order and a Set keeps insertion
    // order, so this is already the correct jump list — no sorting needed.
    this.matchPaths = [...result.matches].filter((p) => p !== "root");
    this.matchIndex = -1;

    return { matchCount: result.matches.size };
  }

  /**
   * Move to the next (delta 1) or previous (delta -1) match, wrapping around.
   * Returns the new position, or null when there is nothing to jump to.
   */
  focusMatch(delta: 1 | -1): { index: number; total: number } | null {
    const total = this.matchPaths.length;
    if (total === 0) return null;
    // From the "nothing focused yet" state, forward means the first match and
    // backward means the last — the plain modulo would land on total-2 instead.
    this.matchIndex =
      this.matchIndex === -1 && delta === -1
        ? total - 1
        : (this.matchIndex + delta + total) % total;
    const pathStr = this.matchPaths[this.matchIndex];
    const treeRoot = this.container.querySelector<HTMLElement>(".json-tree-root");
    treeRoot?.querySelectorAll(".json-match-active").forEach((el) => {
      el.classList.remove("json-match-active");
    });
    const row = treeRoot?.querySelector<HTMLElement>(
      `.json-row[data-path="${cssEscapeAttr(pathStr!)}"]`,
    );
    row?.classList.add("json-match-active");
    this.scrollToPath(this.parsePathStrSafe(pathStr!));
    return { index: this.matchIndex, total };
  }

  /** Collapse every container in the tree. */
  collapseAll(): void {
    this.eachContainer((c) => this.toggleContainer(c, false));
  }

  /**
   * Collapse everything below the root but keep the root open, so the first
   * level of keys stays visible. A collapsed root is re-opened.
   */
  collapseToFirstLevel(): void {
    this.eachContainer((c) => this.toggleContainer(c, Number(c.dataset.depth ?? 0) === 0));
  }

  /** True while a container below the root is expanded — drives the toolbar toggle. */
  hasExpandedBelowFirstLevel(): boolean {
    let found = false;
    this.eachContainer((c) => {
      if (Number(c.dataset.depth ?? 0) >= 1 && !c.classList.contains("is-collapsed")) found = true;
    });
    return found;
  }

  /** Expand every container in the tree. */
  expandAll(): void {
    this.eachContainer((c) => this.toggleContainer(c, true));
  }

  /**
   * Restore the state a freshly-rendered tree would have: containers deeper than
   * the configured autoCollapseDepth collapsed, everything else expanded. With no
   * depth configured this expands everything, matching core/render.ts.
   */
  collapseToDefaultDepth(): void {
    const limit = this.opts.autoCollapseDepth;
    this.eachContainer((c) => {
      const depth = Number(c.dataset.depth ?? 0);
      const shouldCollapse = limit !== undefined && depth > limit;
      this.toggleContainer(c, !shouldCollapse);
    });
  }

  /** True while at least one container is expanded — drives the toolbar toggle. */
  hasExpandedContainers(): boolean {
    let found = false;
    this.eachContainer((c) => {
      if (!c.classList.contains("is-collapsed")) found = true;
    });
    return found;
  }

  /** Path strings of all currently collapsed containers, in document order. */
  collapsedPaths(): string[] {
    const treeRoot = this.container.querySelector<HTMLElement>(".json-tree-root");
    if (!treeRoot) return [];
    const out: string[] = [];
    treeRoot.querySelectorAll<HTMLElement>(".json-container.is-collapsed").forEach((c) => {
      out.push(pathToString(this.detectContainerPath(c, treeRoot)));
    });
    return out;
  }

  /** Collapse exactly the listed containers and expand all others. */
  applyCollapsedPaths(paths: string[]): void {
    const wanted = new Set(paths);
    const treeRoot = this.container.querySelector<HTMLElement>(".json-tree-root");
    if (!treeRoot) return;
    treeRoot.querySelectorAll<HTMLElement>(".json-container").forEach((c) => {
      const key = pathToString(this.detectContainerPath(c, treeRoot));
      this.toggleContainer(c, !wanted.has(key));
    });
  }

  /** Visit every container element below the tree root. */
  private eachContainer(fn: (c: HTMLElement) => void): void {
    const treeRoot = this.container.querySelector<HTMLElement>(".json-tree-root");
    if (!treeRoot) return;
    treeRoot.querySelectorAll<HTMLElement>(".json-container").forEach(fn);
  }

  private openContainersWithMatches(treeRoot: HTMLElement): void {
    treeRoot
      .querySelectorAll<HTMLElement>(
        ".json-on-path .json-container.is-collapsed, .json-match .json-container.is-collapsed",
      )
      .forEach((container) => {
        const content = container.querySelector<HTMLElement>(":scope > .json-content");
        const toggle = container.querySelector<HTMLElement>(":scope > .json-collapse-toggle");
        content?.classList.remove("collapsed");
        container.classList.remove("is-collapsed");
        toggle?.classList.add("is-open");
      });
  }

  /**
   * Sagt einer Hilfstechnologie etwas an, das sonst nur sichtbar passiert.
   *
   * Anlass ist der Kopier-Knopf: er meldet Erfolg ueber eine CSS-Klasse, und eine Klasse
   * hoert niemand. Die Region ist `aria-live="polite"`, unterbricht also nicht — und sie
   * wird vor dem Setzen geleert, weil ein identischer Text zweimal hintereinander sonst
   * gar nicht angesagt wird (der Screenreader sieht keine Aenderung).
   */
  announce(message: string): void {
    this.announceEl.textContent = "";
    this.announceEl.textContent = message;
  }

  private render(): void {
    this.opts.onBeforeRender?.();
    // Capture state that the full re-render would otherwise drop (blocker 1.8):
    // the active row, a delete fallback, whether focus was inside the tree,
    // scroll position, and which containers diverge from the depth default.
    // A row that holds the focus is the active one, also when a click or an inline
    // editor put it there: `activeRow` only follows the keyboard.
    const focused = activeDoc().activeElement;
    const hadFocus = this.container.contains(focused);
    const row = (hadFocus ? focused?.closest<HTMLElement>('.json-row[role="treeitem"]') : null) ?? this.activeRow;
    const previousPathStr = row?.getAttribute("data-path") ?? null;
    const fallbackPathStr = this.siblingFallbackPathStr(row);
    const scroller = this.scrollParent();
    const prevScroll = scroller.scrollTop;
    const prevCollapsed = this.collectCollapseState();
    this.container.replaceChildren();
    // Die Ansage-Region ueberlebt jeden Re-Render: sie haengt am Container, den
    // `replaceChildren()` gerade geleert hat, und wird deshalb wieder eingehaengt.
    this.container.appendChild(this.announceEl);
    this.activeRow = null;
    const el = renderTree(valueAtStrict(this.current, this.focusPath) ?? this.current, {
      rootPath: this.focusPath,
      doc: this.container.ownerDocument,
      // Obsidian requires its own element helpers (obsidianmd/prefer-create-el);
      // core/render stays Obsidian-free and takes the factory from here.
      makeEl: elementFactory(this.container.ownerDocument),
      readonly: this.opts.readonly,
      markerStyle: this.opts.markerStyle ?? "modern",
      autoCollapseDepth: this.opts.autoCollapseDepth,
      onValueClick: (path, value) => this.openEditor(path, value),
      onPathClick: (path) => this.opts.onPathClick?.(path),
      onCollapse: () => this.opts.onCollapseChange?.(),
      onValueHover: (target, path, value) => {
        if (this.editing) return;
        this.opts.onValueHover?.(target, path, value);
      },
    });
    this.attachCopyButtons(el);
    this.markPointedRow(el);
    if (!this.opts.readonly) {
      this.attachStructuralActions(el);
    }
    this.container.appendChild(el);
    this.applyValidationMarkers(el);
    this.reapplyCollapseState(el, prevCollapsed);
    scroller.scrollTop = prevScroll;
    this.setupKeyboardNav(el, previousPathStr, fallbackPathStr, hadFocus);
  }

  /**
   * The element that actually scrolls. In Obsidian the tree's own container is
   * not the scroller — an ancestor (e.g. .view-content) is — so restoring
   * scrollTop on this.container would be a no-op in production. Walk up to the
   * nearest scrollable ancestor; fall back to the container (also the happy-dom
   * test case, where layout has no scroll height).
   */
  private scrollParent(): HTMLElement {
    let el: HTMLElement | null = this.container;
    while (el) {
      const oy = el.ownerDocument?.defaultView?.getComputedStyle(el).overflowY;
      if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight) {
        return el;
      }
      el = el.parentElement;
    }
    return this.container;
  }

  /** Snapshot each container's collapsed flag keyed by its data-path. */
  private collectCollapseState(): Map<string, boolean> {
    const map = new Map<string, boolean>();
    const treeRoot = this.container.querySelector<HTMLElement>(".json-tree-root");
    if (!treeRoot) return map;
    treeRoot.querySelectorAll<HTMLElement>(".json-container").forEach((c) => {
      const key = pathToString(this.detectContainerPath(c, treeRoot));
      map.set(key, c.classList.contains("is-collapsed"));
    });
    return map;
  }

  /** Re-apply a snapshot, flipping only containers that diverge from it. */
  private reapplyCollapseState(treeRoot: HTMLElement, prev: Map<string, boolean>): void {
    treeRoot.querySelectorAll<HTMLElement>(".json-container").forEach((c) => {
      const key = pathToString(this.detectContainerPath(c, treeRoot));
      const wanted = prev.get(key);
      if (wanted === undefined) return; // newly-added container — keep render default
      if (wanted !== c.classList.contains("is-collapsed")) {
        this.toggleContainer(c, !wanted); // expand = not collapsed
      }
    });
  }

  /**
   * The path of the row to focus when the active row no longer exists after a
   * re-render (e.g. it was deleted): next sibling, else previous sibling, else
   * the parent row.
   */
  private siblingFallbackPathStr(row: HTMLElement | null): string | null {
    if (!row) return null;
    const content = row.parentElement;
    if (content) {
      const sibs = Array.from(content.children).filter(
        (c): c is HTMLElement => c.instanceOf(HTMLElement) && c.classList.contains("json-row"),
      );
      const idx = sibs.indexOf(row);
      const sibling = sibs[idx + 1] ?? sibs[idx - 1] ?? null;
      if (sibling) return sibling.getAttribute("data-path");
    }
    return this.parentRowOf(row)?.getAttribute("data-path") ?? null;
  }

  private attachStructuralActions(treeRoot: HTMLElement): void {
    // Attach drag-handle + RowActions to every row.
    const rows = treeRoot.querySelectorAll<HTMLElement>('.json-row[role="treeitem"]');
    rows.forEach((row) => {
      const pathStr = row.getAttribute("data-path");
      if (pathStr === null) return;
      const path = this.parsePathStrSafe(pathStr);
      const lastSeg = path[path.length - 1];
      const canRename = typeof lastSeg === "string";

      if (this.opts.touchMode) {
        // Touch: no hover/DnD affordances — a long-press opens the RowMenu.
        row.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.opts.onContextMenu?.(e, path);
        });
        return;
      }

      const handle = makeEl("span");
      handle.className = "json-drag-handle";
      handle.setAttribute("aria-hidden", "true");
      handle.textContent = "⋮⋮";
      row.insertBefore(handle, row.firstChild);
      row.setAttribute("draggable", "true");
      this.wireDragEvents(row, path);

      const value = locateValueByPathStr(this.current, pathStr);
      const actions = createRowActions({
        canRename,
        onRename: () => this.startRename(row, path, String(lastSeg)),
        onDelete: () => this.opts.onDelete?.(path),
        onChangeType: this.opts.onChangeType
          ? () => this.openTypeMenuFor(row, path, value)
          : undefined,
        onFocus:
          this.opts.onFocusRequest && isContainer(value)
            ? () => this.opts.onFocusRequest?.(path)
            : undefined,
      });
      // The copy button joins the group: the group sticks to the right edge of a narrow leaf and would cover it.
      const copy = Array.from(row.children).find((c) => c.classList.contains("json-copy-btn"));
      if (copy) actions.prepend(copy);
      row.appendChild(actions);
    });

    // Attach AddAffordance to every container's content.
    const containers = treeRoot.querySelectorAll<HTMLElement>(".json-container");
    containers.forEach((container) => {
      const content = this.directChildWithClass(container, "json-content");
      if (!content) return;
      const kind = this.detectContainerKind(container);
      const containerPath = this.detectContainerPath(container, treeRoot);
      const aff = createAddAffordance({
        kind,
        onAdd: (key) => {
          if (kind === "object") {
            if (key !== undefined) this.opts.onAddKey?.(containerPath, key);
          } else {
            this.opts.onAddItem?.(containerPath);
          }
        },
      });
      content.appendChild(aff);
    });
  }

  private openTypeMenuFor(row: HTMLElement, path: JsonPath, value: JsonValue): void {
    if (!this.opts.onChangeType) return;
    const current = jsonTypeOf(value);
    openTypeMenu(row, {
      currentType: current,
      onPick: (newType) => this.opts.onChangeType?.(path, newType),
    });
  }

  private wireDragEvents(row: HTMLElement, path: JsonPath): void {
    row.addEventListener("dragstart", (e) => {
      // Stop the event from bubbling to ancestor row listeners, otherwise they
      // would overwrite `dragSourcePath` with their own path during bubble-phase.
      e.stopPropagation();
      this.dragSourcePath = path;
      row.classList.add("json-dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        try {
          e.dataTransfer.setData("application/x-json-path", pathToString(path));
        } catch {
          // happy-dom may not implement setData for arbitrary types; ignore.
        }
      }
    });

    row.addEventListener("dragend", (e) => {
      e.stopPropagation();
      row.classList.remove("json-dragging");
      this.clearDropTargets();
      this.dragSourcePath = null;
    });

    row.addEventListener("dragover", (e) => {
      if (!this.dragSourcePath) return;
      if (!this.isSameParent(this.dragSourcePath, path)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      this.clearDropTargets();
      const pos = this.dropPosition(row, e.clientY);
      row.classList.add(pos === "before" ? "json-drop-target-before" : "json-drop-target-after");
    });

    row.addEventListener("dragleave", () => {
      row.classList.remove("json-drop-target-before", "json-drop-target-after");
    });

    row.addEventListener("drop", (e) => {
      const src = this.dragSourcePath;
      if (!src) return;
      if (!this.isSameParent(src, path)) return;
      e.preventDefault();
      e.stopPropagation();
      this.clearDropTargets();

      const srcLast = src[src.length - 1];
      const dstLast = path[path.length - 1];
      const parentPath = path.slice(0, -1);

      if (typeof srcLast === "number" && typeof dstLast === "number") {
        const pos = this.dropPosition(row, e.clientY);
        const toIdx = computeInsertionIndex(srcLast, dstLast, pos);
        if (toIdx !== srcLast) {
          this.opts.onMoveItem?.(parentPath, srcLast, toIdx);
        }
      } else if (typeof srcLast === "string" && typeof dstLast === "string") {
        const parentObj = this.getValueAt(parentPath);
        if (parentObj === null || typeof parentObj !== "object" || Array.isArray(parentObj)) {
          return;
        }
        const keys = Object.keys(parentObj);
        const fromPos = keys.indexOf(srcLast);
        const toPosTarget = keys.indexOf(dstLast);
        if (fromPos === -1 || toPosTarget === -1) return;
        const pos = this.dropPosition(row, e.clientY);
        const toPos = computeInsertionIndex(fromPos, toPosTarget, pos);
        if (toPos !== fromPos) {
          this.opts.onMoveKey?.(parentPath, srcLast, toPos);
        }
      }

      this.dragSourcePath = null;
    });
  }

  private isSameParent(a: JsonPath, b: JsonPath): boolean {
    if (a.length !== b.length) return false;
    if (a.length === 0) return false;
    for (let i = 0; i < a.length - 1; i++) {
      if (a[i] !== b[i]) return false;
    }
    // Last segment must be same kind (both numeric or both string).
    const aLast = a[a.length - 1];
    const bLast = b[b.length - 1];
    return typeof aLast === typeof bLast;
  }

  private dropPosition(row: HTMLElement, clientY: number): "before" | "after" {
    const rect = row.getBoundingClientRect();
    return clientY < rect.top + rect.height / 2 ? "before" : "after";
  }

  private clearDropTargets(): void {
    this.container
      .querySelectorAll(".json-drop-target-before, .json-drop-target-after")
      .forEach((el) => el.classList.remove("json-drop-target-before", "json-drop-target-after"));
  }

  private getValueAt(path: JsonPath): JsonValue {
    let cur: JsonValue = this.current;
    for (const seg of path) {
      if (Array.isArray(cur) && typeof seg === "number") {
        cur = cur[seg]!;
      } else if (cur !== null && typeof cur === "object" && typeof seg === "string") {
        cur = (cur as { [k: string]: JsonValue })[seg]!;
      } else {
        return null;
      }
    }
    return cur;
  }

  private detectContainerKind(container: HTMLElement): "object" | "array" {
    const bracket = this.directChildWithClass(container, "json-bracket");
    return bracket?.textContent === "{" ? "object" : "array";
  }

  private detectContainerPath(container: HTMLElement, treeRoot: HTMLElement): JsonPath {
    const parent = container.parentElement;
    if (!parent || parent === treeRoot) return this.focusPath;
    if (parent.classList.contains("json-row")) {
      const ps = parent.getAttribute("data-path");
      return ps ? this.parsePathStrSafe(ps) : [];
    }
    return [];
  }

  private parsePathStrSafe(pathStr: string): JsonPath {
    return parsePathStr(pathStr);
  }

  /**
   * Public seam: start inline rename for the row at `path` (used by the touch
   * RowMenu's "Rename key"). No-op for array indices or missing rows.
   */
  startRenameAt(path: JsonPath): void {
    const lastSeg = path[path.length - 1];
    if (typeof lastSeg !== "string") return;
    const pathStr = pathToString(path);
    const row = this.container.querySelector<HTMLElement>(
      `.json-row[data-path="${cssEscapeAttr(pathStr)}"]`,
    );
    if (row) this.startRename(row, path, lastSeg);
  }

  private startRename(row: HTMLElement, path: JsonPath, currentKey: string): void {
    const keyEl = row.querySelector<HTMLElement>(".json-key");
    if (!keyEl) return;
    this.editing = true;

    const input = makeEl("input");
    input.type = "text";
    input.className = "json-inline-edit json-key-rename";
    input.setAttribute("aria-label", t("tree.renameAria", currentKey));
    input.value = currentKey;
    keyEl.replaceWith(input);
    input.focus();
    input.select();

    let resolved = false;
    const finish = (newKey: string | undefined) => {
      if (resolved) return;
      resolved = true;
      this.editing = false;
      releaseEditorFocus(input);
      if (newKey !== undefined && newKey !== "" && newKey !== currentKey) {
        this.opts.onRenameKey?.(path, newKey);
      } else {
        // No mutation; restore via re-render
        this.render();
      }
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        finish(input.value.trim());
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish(undefined);
      }
    });
    input.addEventListener("blur", () => finish(input.value.trim()));
  }

  private setupKeyboardNav(
    treeRoot: HTMLElement,
    previousPathStr: string | null,
    fallbackPathStr: string | null,
    hadFocus: boolean,
  ): void {
    const rows = Array.from(treeRoot.querySelectorAll<HTMLElement>('.json-row[role="treeitem"]'));
    rows.forEach((r) => r.setAttribute("tabindex", "-1"));

    // Restore the active row by path; if it's gone (deleted), use the sibling
    // fallback; otherwise the first row.
    let restored: HTMLElement | null = null;
    if (previousPathStr) {
      restored = rows.find((r) => r.getAttribute("data-path") === previousPathStr) ?? null;
    }
    if (!restored && fallbackPathStr) {
      restored = rows.find((r) => r.getAttribute("data-path") === fallbackPathStr) ?? null;
    }
    const initial = restored ?? rows[0] ?? null;
    if (initial) {
      initial.setAttribute("tabindex", "0");
      this.activeRow = initial;
      // Only pull focus back into the tree if it was there before the
      // re-render — otherwise we'd steal focus from elsewhere in the app.
      // `focus()` would scroll to the row and undo the scroll position restored just before.
      if (hadFocus) initial.focus({ preventScroll: true });
    }

    treeRoot.addEventListener("keydown", (e) => this.handleKeydown(e));
  }

  private setActiveRow(row: HTMLElement): void {
    if (this.activeRow === row) {
      row.focus();
      return;
    }
    this.activeRow?.setAttribute("tabindex", "-1");
    row.setAttribute("tabindex", "0");
    this.activeRow = row;
    row.focus();
  }

  private isRowVisible(row: HTMLElement): boolean {
    let el: HTMLElement | null = row.parentElement;
    while (el && !el.classList.contains("json-tree-root")) {
      if (el.classList.contains("json-content") && el.classList.contains("collapsed")) {
        return false;
      }
      el = el.parentElement;
    }
    const treeRoot = el;
    if (treeRoot?.classList.contains("json-filter-active")) {
      return row.classList.contains("json-match") || row.classList.contains("json-on-path");
    }
    return true;
  }

  private visibleRows(): HTMLElement[] {
    const treeRoot = this.container.querySelector(".json-tree-root");
    if (!treeRoot) return [];
    return Array.from(treeRoot.querySelectorAll<HTMLElement>('.json-row[role="treeitem"]')).filter(
      (r) => this.isRowVisible(r),
    );
  }

  private directChildWithClass(parent: HTMLElement, cls: string): HTMLElement | null {
    for (const child of Array.from(parent.children)) {
      if (child.instanceOf(HTMLElement) && child.classList.contains(cls)) {
        return child;
      }
    }
    return null;
  }

  private containerInRow(row: HTMLElement): HTMLElement | null {
    return this.directChildWithClass(row, "json-container");
  }

  private parentRowOf(row: HTMLElement): HTMLElement | null {
    let el: HTMLElement | null = row.parentElement;
    while (el && !el.classList.contains("json-tree-root")) {
      if (el.classList.contains("json-row") && el.getAttribute("role") === "treeitem") {
        return el;
      }
      el = el.parentElement;
    }
    return null;
  }

  private firstChildRowOf(row: HTMLElement): HTMLElement | null {
    const container = this.containerInRow(row);
    if (!container) return null;
    const content = this.directChildWithClass(container, "json-content");
    if (!content) return null;
    return this.directChildWithClass(content, "json-row");
  }

  private toggleContainer(container: HTMLElement, expand?: boolean): void {
    const isCollapsed = container.classList.contains("is-collapsed");
    const targetCollapsed = expand !== undefined ? !expand : !isCollapsed;
    if (targetCollapsed === isCollapsed) return;

    const content = this.directChildWithClass(container, "json-content");
    const toggle = this.directChildWithClass(container, "json-collapse-toggle");
    if (targetCollapsed) {
      content?.classList.add("collapsed");
      container.classList.add("is-collapsed");
      toggle?.classList.remove("is-open");
      container.setAttribute("aria-expanded", "false");
    } else {
      content?.classList.remove("collapsed");
      container.classList.remove("is-collapsed");
      toggle?.classList.add("is-open");
      container.setAttribute("aria-expanded", "true");
    }
  }

  /**
   * Reorder the active row within its parent by `dir` (-1 up / +1 down). Shared
   * by Alt+Arrow keyboard reorder (and conceptually mirrors the touch RowMenu's
   * Move up/down). No-op at the bounds or in read-only mode.
   */
  private moveActive(row: HTMLElement, dir: -1 | 1): void {
    if (this.opts.readonly) return;
    const pathStr = row.getAttribute("data-path");
    if (!pathStr) return;
    const path = this.parsePathStrSafe(pathStr);
    const lastSeg = path[path.length - 1];
    const parentPath = path.slice(0, -1);
    const parent = this.getValueAt(parentPath);
    if (typeof lastSeg === "number" && Array.isArray(parent)) {
      const toIdx = lastSeg + dir;
      if (toIdx < 0 || toIdx >= parent.length) return;
      this.opts.onMoveItem?.(parentPath, lastSeg, toIdx);
    } else if (typeof lastSeg === "string" && parent !== null && typeof parent === "object") {
      const keys = Object.keys(parent);
      const pos = keys.indexOf(lastSeg);
      const toPos = pos + dir;
      if (pos === -1 || toPos < 0 || toPos >= keys.length) return;
      this.opts.onMoveKey?.(parentPath, lastSeg, toPos);
    }
  }

  private handleKeydown(e: KeyboardEvent): void {
    if (this.editing) return;
    const active = this.activeRow;
    if (!active) return;
    const rows = this.visibleRows();
    if (rows.length === 0) return;
    const idx = rows.indexOf(active);
    if (idx === -1) {
      // Filter changed and active row is no longer visible — jump to first visible.
      e.preventDefault();
      this.setActiveRow(rows[0]!);
      return;
    }

    switch (e.key) {
      case "ArrowDown": {
        if (e.altKey) {
          e.preventDefault();
          this.moveActive(active, +1);
          return;
        }
        const next = rows[idx + 1];
        if (next) {
          e.preventDefault();
          this.setActiveRow(next);
        }
        return;
      }
      case "ArrowUp": {
        if (e.altKey) {
          e.preventDefault();
          this.moveActive(active, -1);
          return;
        }
        const prev = rows[idx - 1];
        if (prev) {
          e.preventDefault();
          this.setActiveRow(prev);
        }
        return;
      }
      case "ArrowRight": {
        const container = this.containerInRow(active);
        if (!container) return;
        e.preventDefault();
        if (container.classList.contains("is-collapsed")) {
          this.toggleContainer(container, true);
        } else {
          const firstChild = this.firstChildRowOf(active);
          if (firstChild) this.setActiveRow(firstChild);
        }
        return;
      }
      case "ArrowLeft": {
        const container = this.containerInRow(active);
        if (container && !container.classList.contains("is-collapsed")) {
          e.preventDefault();
          this.toggleContainer(container, false);
          return;
        }
        const parent = this.parentRowOf(active);
        if (parent) {
          e.preventDefault();
          this.setActiveRow(parent);
        }
        return;
      }
      case "Home": {
        e.preventDefault();
        this.setActiveRow(rows[0]!);
        return;
      }
      case "End": {
        e.preventDefault();
        this.setActiveRow(rows[rows.length - 1]!);
        return;
      }
      case "Enter":
      case "F2": {
        const editable = this.directChildWithClass(active, "json-editable");
        if (editable) {
          e.preventDefault();
          editable.click();
        }
        return;
      }
      case "Backspace":
      case "Delete": {
        if (this.opts.readonly) return;
        const pathStr = active.getAttribute("data-path");
        if (!pathStr) return;
        e.preventDefault();
        const path = this.parsePathStrSafe(pathStr);
        this.opts.onDelete?.(path);
        return;
      }
    }
  }

  /** Marks the innermost row under the pointer: rows nest, so `:hover` matches all its parents as well, and their buttons would lie on top of each other. */
  private markPointedRow(treeRoot: HTMLElement): void {
    if (this.opts.touchMode) return;
    let pointed: Element | null = null;
    const mark = (row: Element | null): void => {
      if (row === pointed) return;
      pointed?.classList.remove("is-pointed");
      row?.classList.add("is-pointed");
      pointed = row;
    };
    treeRoot.addEventListener("mouseover", (e) => {
      const at = e.target as Node | null;
      mark(at?.instanceOf(Element) ? at.closest(".json-row") : null);
    });
    treeRoot.addEventListener("mouseleave", () => { mark(null); });
  }

  private attachCopyButtons(treeRoot: HTMLElement): void {
    if (this.opts.touchMode) return;
    const rows = treeRoot.querySelectorAll<HTMLElement>(".json-row");
    rows.forEach((row) => {
      const pathStr = row.getAttribute("data-path");
      if (pathStr === null) return;
      const value = locateValueByPathStr(this.current, pathStr);
      const path = parsePathStr(pathStr);
      addCopyButton(row, value, path, (what) =>
        this.announce(what === "path" ? t("copy.pathDone") : t("copy.valueDone")),
      );
    });
  }

  private openEditor(path: JsonPath, value: JsonValue): void {
    if (this.opts.readonly) return;
    if (value === null) return;
    const valueEl = this.findElementForPath(path);
    if (!valueEl) return;

    this.editing = true;
    const finish = (newVal: JsonValue | undefined) => {
      this.editing = false;
      if (newVal !== undefined) {
        // Update the local model optimistically for immediate re-render; the
        // adapter recomputes the authoritative value from its mutation path.
        this.current = editValue(this.current, path, newVal);
        this.opts.onValueEdit?.(path, newVal);
      }
      this.render();
    };

    // Der Name sagt, WAS bearbeitet wird — ohne ihn liest ein Screenreader nur „Eingabefeld".
    const editLabel = t("tree.editAria", pathToString(path));
    if (typeof value === "string") {
      replaceWithInput(valueEl, "text", value, editLabel, (raw, committed) => {
        finish(committed ? raw : undefined);
      });
    } else if (typeof value === "number") {
      replaceWithInput(valueEl, "number", String(value), editLabel, (raw, committed) => {
        if (!committed) return finish(undefined);
        const n = Number(raw);
        if (!Number.isFinite(n)) return finish(undefined);
        // Reject integers JS can't hold exactly rather than silently
        // truncating (e.g. 9007199254740993 -> ...992). Source mode handles
        // big integers losslessly.
        if (!canHoldInTree(n)) {
          this.opts.onError?.(
            new JsonEditError(
              "numberTooLarge",
              "Number too large to edit in tree mode without losing precision — use Source mode.",
            ),
          );
          return finish(undefined);
        }
        finish(n);
      });
    } else if (typeof value === "boolean") {
      replaceWithCheckbox(valueEl, value, editLabel, (newVal, committed) => {
        finish(committed ? newVal : undefined);
      });
    }
  }

  private findElementForPath(path: JsonPath): HTMLElement | null {
    let current: HTMLElement | null = this.container.querySelector(".json-tree-root");
    if (!current) return null;
    for (const seg of path) {
      if (!current) return null;
      current = locateChildForSegment(current, seg);
    }
    if (!current) return null;
    const primitive = current.querySelector<HTMLElement>(
      ".json-string, .json-number, .json-boolean, .json-null",
    );
    return primitive ?? current;
  }
}

function locateChildForSegment(parent: HTMLElement, segment: string | number): HTMLElement | null {
  const content = parent.querySelector<HTMLElement>(".json-content");
  if (!content) return null;
  const rows = Array.from(content.children).filter(
    (el): el is HTMLElement => el.instanceOf(HTMLElement) && el.classList.contains("json-row"),
  );
  if (typeof segment === "string") {
    for (const row of rows) {
      const key = row.querySelector(".json-key");
      if (key && key.textContent === `"${segment}"`) return row;
    }
    return null;
  }
  return rows[segment] ?? null;
}

function isContainer(v: JsonValue | undefined): boolean {
  return v !== undefined && v !== null && typeof v === "object";
}

function locateValueByPathStr(root: JsonValue, pathStr: string): JsonValue {
  const path = parsePathStr(pathStr);
  let current: JsonValue = root;
  for (const seg of path) {
    if (current === null) return null;
    if (Array.isArray(current) && typeof seg === "number") {
      current = current[seg]!;
    } else if (typeof current === "object" && typeof seg === "string") {
      current = (current as { [k: string]: JsonValue })[seg]!;
    } else {
      return null;
    }
  }
  return current;
}

function cssEscapeAttr(v: string): string {
  return v.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * Hand the focus back into the tree before an inline editor's element leaves the
 * document.
 *
 * Found by the GUI smoke test (2026-08-22), invisible to the unit suite: with the
 * focus still on the detached `<input>`, the next rebuild of the view body
 * (`bodyEl.replaceChildren()` in JsonFileView.refreshMode) fires a blur on a node
 * that is no longer in the document, and Chromium aborts the whole call —
 * "The node to be removed is no longer a child of this node. Perhaps it was moved
 * in a 'blur' event handler?". The user-visible consequence was that the FIRST
 * Ctrl/Cmd+Z after a tree edit did nothing: the command caught the exception and
 * reported itself as not applicable, so only the second undo worked.
 *
 * The focus goes to the enclosing row rather than to `document.body`, because
 * `TreeView.render()` restores keyboard focus only if it was inside the tree
 * before the re-render — blurring to the body would silently drop the caret out
 * of the tree on every commit. It must not scroll: a row is as tall as its whole
 * subtree, and the view would move under the reader (measured 2026-12-23: 92 px).
 */
function releaseEditorFocus(editor: HTMLElement): void {
  const row = editor.closest<HTMLElement>(".json-row");
  if (row) {
    if (!row.hasAttribute("tabindex")) row.setAttribute("tabindex", "-1");
    row.focus({ preventScroll: true });
  }
  // Even with a row present the editor can keep the focus (a row that is not
  // focusable in this environment); blur explicitly rather than assume.
  if (editor.ownerDocument.activeElement === editor) editor.blur();
}

function replaceWithInput(
  target: HTMLElement,
  type: "text" | "number",
  initial: string,
  label: string,
  onDone: (rawValue: string, committed: boolean) => void,
): void {
  const input = makeEl("input");
  input.type = type;
  input.value = initial;
  input.className = "json-inline-edit";
  input.setAttribute("aria-label", label);
  target.replaceWith(input);
  input.focus();
  input.select();
  let resolved = false;
  const commit = () => {
    if (resolved) return;
    resolved = true;
    releaseEditorFocus(input);
    onDone(input.value, true);
  };
  const cancel = () => {
    if (resolved) return;
    resolved = true;
    releaseEditorFocus(input);
    onDone(input.value, false);
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      // Stop, do not just prevent: the tree's own keydown handler treats Enter on
      // the active row as "open the editor". Once the commit hands the focus back
      // to that row (see releaseEditorFocus), the very keystroke that closed the
      // editor would bubble up and immediately reopen it.
      e.preventDefault();
      e.stopPropagation();
      commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }
  });
  input.addEventListener("blur", () => commit());
}

function replaceWithCheckbox(
  target: HTMLElement,
  initial: boolean,
  label: string,
  onDone: (newValue: boolean, committed: boolean) => void,
): void {
  const input = makeEl("input");
  input.type = "checkbox";
  input.checked = initial;
  input.className = "json-inline-edit";
  input.setAttribute("aria-label", label);
  target.replaceWith(input);
  input.focus();
  let resolved = false;
  const commit = () => {
    if (resolved) return;
    resolved = true;
    releaseEditorFocus(input);
    onDone(input.checked, true);
  };
  const cancel = () => {
    if (resolved) return;
    resolved = true;
    releaseEditorFocus(input);
    onDone(input.checked, false);
  };
  input.addEventListener("change", () => commit());
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }
  });
  input.addEventListener("blur", () => commit());
}
