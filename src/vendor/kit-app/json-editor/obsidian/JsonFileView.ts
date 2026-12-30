// vendored from obsidian-kit@0.171.2, src/apps/json-editor/obsidian/JsonFileView.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import {
  type App,
  Notice,
  Platform,
  Scope,
  type WorkspaceLeaf,
  setIcon,
} from "obsidian";
import {
  type JsonDocument,
  editDocumentValue,
  losesNumbers,
  parseDocument,
  serializeJson,
} from "../../../kit/json-document";
import {
  type JsonType,
  addArrayItem,
  addObjectKey,
  changeType,
  deleteAt,
  jsonTypeOf,
  moveArrayItem,
  moveObjectKey,
  renameKey,
} from "../../../kit/json-edit";
import { json } from "@codemirror/lang-json";
import { jsonc } from "../core/jsonc";
import { applyLfEdit, toLf } from "../../../kit/lf-edit";
import { parsePathStr, pathToString, collectPaths } from "../../../kit/json-path";
import { exceedsRenderBudget } from "../core/render-budget";
import { type CompiledSchema, type PathError, compileSchema } from "../core/schema";
import type { JsonPath, JsonValue, ParseResult } from "../core/types";
import { debounced } from "../../../kit/debounce";
import { History } from "../../../kit/history";
import { carryEdit } from "../../../kit/carry-edit";
import { getLang, t } from "../../../kit/i18n";
import { Breadcrumb } from "./Breadcrumb";
import { makeRepairButton } from "./CodeblockProcessor";
import { pickPath } from "./GoToPathModal";
import { actionNotice } from "../../../kit-obsidian/action-notice";
import { CodeEditor } from "../../../kit-obsidian/code-editor";
import { GuardedTextFileView, withoutBom } from "../../../kit-obsidian/guarded-text-file-view";
import { LargeFileBanner } from "./LargeFileBanner";
import { LossBanner } from "./LossBanner";
import { openRowMenu } from "./RowMenu";
import { SchemaBanner } from "./SchemaBanner";
import { companionSchemaFile } from "./companion-schema";
import { SearchBar } from "./SearchBar";
import type { JsonEditorSettings } from "./SettingsTab";
import { Tooltip, tooltipContentForValue } from "./Tooltip";
import { TreeView } from "./TreeView";
import { closeActiveMenu } from "./TypeMenu";
import { copyJsonPath, copyJsonValue } from "./clipboard";
import { makeEl } from "./dom";
import { errorText, schemaErrorText } from "./error-text";
import type { FileRepairRequest } from "./repair-flow";

/**
 * Storage port for the per-file collapse state. Storage-agnostic on purpose —
 * the plugin wires it to data.json, tests wire it to a Map.
 * Form uebernommen aus obsidian-kit/src/obsidian/collapsible.ts, 2026-08-11
 */
export interface CollapseStore {
  get(filePath: string): string[] | undefined;
  set(filePath: string, collapsedPaths: string[]): void;
}

export const JSON_VIEW_TYPE = "json-editor-view";

type Mode = "tree" | "source";

/** Bewusst nicht die Kit-Ansicht `SourcePreviewView`: deren Vorschau zeigt nur an. Der Baum hier ist selbst ein Editor, jede Änderung an ihm schreibt in den Text zurück, und beide Seiten teilen sich Rückgängig,
 *  Klappzustand und Schemaprüfung. */
export class JsonFileView extends GuardedTextFileView {
  private mode: Mode;
  private treeView: TreeView | null = null;
  private sourceView: CodeEditor | null = null;
  private currentValue: JsonValue | null = null;
  private invalid = false;
  /** Der zuletzt gezeigte Text, mit jeder eigenen Änderung. Bei einer Änderung von außen trägt `data` schon den neuen, wenn Obsidian `setViewData` ruft (`setData`, gelesen an 1.16.2). */
  private shown = "";

  private toolbarEl!: HTMLDivElement;
  private toggleEl!: HTMLDivElement;
  private collapseBtn: HTMLButtonElement | null = null;
  /** Writes the collapse state after 1 s of quiet (code-kit `debounced`); timers through `window` at call time. */
  private readonly collapseSave = debounced(
    () => {
      this.flushCollapseSave();
    },
    1000,
    {
      setTimeout: (fn: () => void, ms: number) => window.setTimeout(fn, ms),
      clearTimeout: (id: number) => {
        window.clearTimeout(id);
      },
    },
  );
  private searchToggleBtn: HTMLButtonElement | null = null;
  private undoBtn: HTMLButtonElement | null = null;
  private redoBtn: HTMLButtonElement | null = null;
  private treePillEl!: HTMLButtonElement;
  private sourcePillEl!: HTMLButtonElement;
  private bodyEl!: HTMLDivElement;
  private bannerEl: HTMLDivElement | null = null;
  private breadcrumb!: Breadcrumb;
  private searchBar!: SearchBar;
  private currentQuery = "";
  private tooltip!: Tooltip;
  private schemaBanner!: SchemaBanner;
  private lossBanner!: LossBanner;
  private lossyRoundtrip = false;
  private largeFileBanner!: LargeFileBanner;
  private largeFile = false;
  private largeFileOverride = false;
  private currentSchema: CompiledSchema | null = null;
  // Bumped on every per-file reset so a fire-and-forget companion-schema load
  // can detect that the file changed while it was awaiting and bail out.
  private fileGeneration = 0;
  private history = new History<string>();
  /** True when the open file is `.jsonc` — routes to the comment-preserving path. */
  private isJsonc = false;

  constructor(
    leaf: WorkspaceLeaf,
    private settings: JsonEditorSettings,
    private collapseStore?: CollapseStore,
    /** Reparieren im Parse-Fehler-Banner; ohne Handler zeigt das Banner keinen Knopf. */
    private onRepair?: (req: FileRepairRequest) => void,
  ) {
    super(leaf);
    this.mode = settings.defaultMode;
    this.buildChrome();
    this.registerKeymap();
  }

  /**
   * View-local key bindings (audit 2.1). The commands carry NO default
   * hotkeys (which violated the guideline and shadowed user bindings); instead
   * a view Scope handles Mod+F/Mod+E/Mod+Z/Mod+Shift+Z only while this view is
   * focused. Because the Scope is on the keymap stack only for the JSON view,
   * Mod+E toggles Tree/Source here without shadowing the core "Toggle reading
   * view" (Mod+E) in Markdown — no global override. Mod+Z/Mod+Shift+Z fall
   * through (return undefined) when a text input or the CodeMirror editor is
   * focused, so native input undo works.
   */
  private registerKeymap(): void {
    this.scope = new Scope(this.app.scope);
    this.scope.register(["Mod"], "f", () => {
      this.focusSearch();
      return false;
    });
    this.scope.register(["Mod"], "e", () => {
      this.toggleMode();
      return false;
    });
    this.scope.register(["Mod"], "z", () => {
      if (this.isTextInputFocused() || !this.canUndo()) return undefined;
      this.undo();
      return false;
    });
    this.scope.register(["Mod", "Shift"], "z", () => {
      if (this.isTextInputFocused() || !this.canRedo()) return undefined;
      this.redo();
      return false;
    });
  }

  private isTextInputFocused(): boolean {
    const active = this.contentEl.ownerDocument.activeElement as HTMLElement | null;
    if (!active) return false;
    if (active.tagName === "INPUT" || active.tagName === "TEXTAREA") return true;
    // Der Quelltext dieser Ansicht hat keinen eigenen Verlauf (`history: false`), dort gilt der des Dokuments.
    return this.sourceView === null && active.closest(".cm-editor") !== null;
  }

  getViewType(): string {
    return JSON_VIEW_TYPE;
  }

  override getViewData(): string {
    return this.data;
  }

  protected override setText(text: string): void {
    super.setText(text);
    this.shown = this.text;
  }

  override setViewData(data: string, clear: boolean): void {
    // A truthy `clear` flag means Obsidian is loading a *different* file into
    // this reused view (a file switch) — per the TextFileView contract, drop all
    // per-file state. Internal undo/redo restores pass clear=false so the unified
    // history survives those. An external change to the open file also arrives
    // as clear=false (measured on 1.14.4 in 3d-codeblocks): the cursor stays and
    // Obsidian merges the typed and the external text itself.
    if (clear) this.resetPerFileState();
    // The file's extension decides the parser + mutation path. `file` is set by
    // Obsidian's onLoadFile before setViewData; recompute here so leaf reuse
    // (a .json file swapped for a .jsonc one) picks the right path.
    this.isJsonc = this.file?.extension?.toLowerCase() === "jsonc";
    const was = this.shown;
    this.adoptData(data, clear);
    this.shown = this.text;
    if (!clear && this.shown !== was) this.carryHistory(was);
    if (data.trim() === "") {
      this.invalid = false;
      this.currentValue = null;
      this.clearBanner();
      this.updateLossyState();
      this.largeFile = false;
      this.largeFileBanner.hide();
      this.treePillEl.disabled = false;
      this.renderEmptyState();
      this.applyValidation();
      this.refreshUndoButtons();
      return;
    }
    if (!this.recomputeFromData()) this.mode = "source";
    this.largeFile =
      this.currentValue !== null && exceedsRenderBudget(this.text, this.currentValue);
    // Large files open in source mode to stay responsive; this takes
    // precedence over the lossy read-only-tree behavior (audit 4.1).
    if (this.largeFile && !this.largeFileOverride) this.mode = "source";
    this.updateLargeFileBanner();
    if (!clear && this.mode === "source" && this.sourceView !== null) {
      // Kein Neubau: Schreibmarke und Fokus bleiben.
      this.sourceView.applyExternalEdit(this.text);
      this.updateLossyState();
      this.applyValidation();
      this.refreshUndoButtons();
      return;
    }
    this.updateLossyState();
    this.refreshMode();
    this.applyValidation();
    this.refreshUndoButtons();
    void this.tryLoadCompanionSchema();
  }

  private updateLargeFileBanner(): void {
    if (this.largeFile && !this.largeFileOverride) {
      this.largeFileBanner.show(t("large.msg"));
    } else {
      this.largeFileBanner.hide();
    }
  }

  private handleLoadTreeAnyway(): void {
    this.largeFileOverride = true;
    this.largeFileBanner.hide();
    this.switchTo("tree");
  }

  /**
   * Re-parse this.data and refresh currentValue/invalid/parse-banner/tree-pill
   * WITHOUT touching the mode or rebuilding any view. Returns whether the parse
   * succeeded. Shared by setViewData and the source-mode undo/redo path (2.2).
   */
  /** Parse `this.data` with the extension-appropriate parser (.jsonc tolerates comments). */
  private parseData(): ParseResult {
    return parseDocument(this.document(), jsonc);
  }

  private document(): JsonDocument {
    return { text: this.text, jsonc: this.isJsonc };
  }

  private recomputeFromData(): boolean {
    const parsed = this.parseData();
    if (parsed.ok) {
      this.invalid = false;
      this.currentValue = parsed.value;
      this.clearBanner();
      this.treePillEl.disabled = false;
      return true;
    }
    this.invalid = true;
    this.currentValue = null;
    this.showInvalid(parsed);
    this.treePillEl.disabled = true;
    return false;
  }

  /**
   * Recompute whether the current document holds numbers JSON cannot
   * round-trip (blocker 1.4) and drive the warn banner. Reads this.data /
   * this.currentValue, so call it after both are set. When lossy, the tree is
   * rendered read-only (see refreshMode) so a tree edit cannot silently
   * rewrite the untouched numbers; source mode stays editable.
   */
  private updateLossyState(): void {
    this.lossyRoundtrip = losesNumbers(this.document(), this.currentValue);
    if (this.lossyRoundtrip) {
      this.lossBanner.show(t("loss.msg"));
    } else {
      this.lossBanner.hide();
    }
  }

  override clear(): void {
    this.resetPerFileState();
    this.forgetData();
    this.currentValue = null;
    this.invalid = false;
    this.clearBanner();
    this.bodyEl.replaceChildren();
    this.showLocation([]);
  }

  /**
   * Drop all state that belongs to the previously-open file. Called from
   * clear() (file unload) and from setViewData() when Obsidian flags a
   * different file (clear=true). Bundles the history reset (blocker 1.2) with
   * the schema/query/mode reset (blocker 2.8) in one place.
   */
  private resetPerFileState(): void {
    // Still on the OLD file here — write its pending state before switching.
    this.flushCollapseSave();
    this.fileGeneration++;
    this.history.clear();
    this.currentSchema = null;
    this.currentQuery = "";
    this.searchBar.clear();
    // The breadcrumb is per-file state like everything else here (found while
    // photographing the README, 2026-08-22): after a switch in the same tab it kept
    // showing the previous file's path — one that usually does not exist in the new
    // file, so clicking it silently did nothing.
    this.breadcrumb.setFocusRoot([]);
    this.showLocation([]);
    this.mode = this.settings.defaultMode;
    this.lossyRoundtrip = false;
    this.lossBanner.hide();
    this.largeFile = false;
    this.largeFileOverride = false;
    this.largeFileBanner.hide();
  }

  private buildChrome(): void {
    this.toggleEl = makeEl("div");
    this.toggleEl.className = "json-mode-toggle";
    this.treePillEl = makeEl("button");
    this.treePillEl.className = "json-mode-pill";
    this.treePillEl.textContent = t("view.tree");
    this.treePillEl.addEventListener("click", () => this.switchTo("tree"));
    this.sourcePillEl = makeEl("button");
    this.sourcePillEl.className = "json-mode-pill";
    this.sourcePillEl.textContent = t("view.source");
    this.sourcePillEl.addEventListener("click", () => this.switchTo("source"));
    this.toggleEl.appendChild(this.treePillEl);
    this.toggleEl.appendChild(this.sourcePillEl);

    this.bodyEl = makeEl("div");
    this.bodyEl.className = "json-editor-body";

    this.breadcrumb = new Breadcrumb({
      onSegmentClick: (subPath) => this.onBreadcrumbSegment(subPath),
      onFocusRequest: (path) => this.focusOn(path),
    });

    this.searchBar = new SearchBar({
      onQueryChange: (q) => this.onQueryChange(q),
      onNavigate: (delta) => {
        const pos = this.treeView?.focusMatch(delta);
        if (pos) this.searchBar.setMatchInfo({ matchCount: pos.total, activeIndex: pos.index });
      },
    });

    this.toolbarEl = makeEl("div");
    this.toolbarEl.className = "json-toolbar";
    this.toolbarEl.appendChild(this.breadcrumb.getElement());
    this.toolbarEl.appendChild(this.searchBar.getElement());
    // Am Telefon kostet eine eigene Suchzeile Blatthöhe: sie klappt erst auf Knopfdruck auf (styles).
    if (Platform.isMobile) {
      this.searchToggleBtn = this.makeToolbarIconButton("json-search-toggle", "search", t("tb.search"), () =>
        this.setSearchOpen(!this.toolbarEl.classList.contains("is-search-open")),
      );
      this.searchToggleBtn.setAttribute("aria-pressed", "false");
      this.toolbarEl.appendChild(this.searchToggleBtn);
    }
    this.toolbarEl.appendChild(this.toggleEl);
    // One button, both directions — the idiom of Obsidian's own file explorer.
    this.collapseBtn = this.makeToolbarIconButton(
      "json-collapse-toggle-btn",
      "chevrons-down-up",
      t("cmd.collapseAll"),
      () => this.toggleCollapseAll(),
    );
    this.toolbarEl.appendChild(this.collapseBtn);
    // Mobile has no hardware Mod+Z (audit 4.5): expose undo/redo in the toolbar.
    if (Platform.isMobile) {
      this.undoBtn = this.makeToolbarIconButton("json-undo-btn", "rotate-ccw", t("tb.undo"), () =>
        this.undo(),
      );
      this.redoBtn = this.makeToolbarIconButton("json-redo-btn", "rotate-cw", t("tb.redo"), () =>
        this.redo(),
      );
      this.toolbarEl.appendChild(this.undoBtn);
      this.toolbarEl.appendChild(this.redoBtn);
    }
    this.contentEl.classList.add("json-file-view");
    this.contentEl.appendChild(this.toolbarEl);

    this.schemaBanner = new SchemaBanner();
    this.contentEl.appendChild(this.schemaBanner.getElement());

    this.lossBanner = new LossBanner();
    this.contentEl.appendChild(this.lossBanner.getElement());

    this.largeFileBanner = new LargeFileBanner(() => this.handleLoadTreeAnyway());
    this.contentEl.appendChild(this.largeFileBanner.getElement());

    this.tooltip = new Tooltip(this.contentEl);

    this.contentEl.appendChild(this.bodyEl);
  }

  /** Die Suchzeile am Telefon; zuklappen leert die Anfrage, damit keine unsichtbare Filterung stehen bleibt. */
  private setSearchOpen(open: boolean): void {
    if (!this.searchToggleBtn) return;
    this.toolbarEl.classList.toggle("is-search-open", open);
    this.searchToggleBtn.setAttribute("aria-pressed", String(open));
    if (open) {
      this.searchBar.focus();
      return;
    }
    this.searchBar.clear();
    this.onQueryChange("");
  }

  private makeToolbarIconButton(
    cls: string,
    icon: string,
    label: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const btn = makeEl("button");
    // `clickable-icon` is Obsidian's native icon-button class — consistent
    // sizing/hover/theming, and enlarged on mobile for touch.
    btn.className = `clickable-icon json-toolbar-btn ${cls}`;
    btn.type = "button";
    btn.setAttribute("aria-label", label);
    btn.title = label;
    setIcon(btn, icon);
    btn.addEventListener("click", () => onClick());
    return btn;
  }

  private refreshUndoButtons(): void {
    if (this.undoBtn) this.undoBtn.disabled = !this.canUndo();
    if (this.redoBtn) this.redoBtn.disabled = !this.canRedo();
  }

  setSchema(schemaText: string): void {
    if (!this.settings.validateAgainstSchema) return;
    const result = compileSchema(schemaText);
    if (!result.ok) {
      this.currentSchema = null;
      this.schemaBanner.setSchemaParseError(schemaErrorText(result));
      return;
    }
    this.currentSchema = result.schema;
    this.applyValidation();
  }

  private applyValidation(): void {
    if (!this.settings.validateAgainstSchema || !this.currentSchema) {
      this.schemaBanner.hide();
      this.treeView?.setValidationErrors(new Map());
      return;
    }
    if (this.currentValue === null) {
      // Don't surface schema errors when the document doesn't parse — the
      // parse-banner already tells the user.
      this.schemaBanner.hide();
      this.treeView?.setValidationErrors(new Map());
      return;
    }
    const errors = this.currentSchema.validate(this.currentValue);
    this.schemaBanner.setErrors(errors.length);
    this.treeView?.setValidationErrors(pathErrorsToMap(errors));
  }

  private async tryLoadCompanionSchema(): Promise<void> {
    if (!this.settings.validateAgainstSchema) return;
    if (!this.file || !this.app?.vault) return;
    const sibling = companionSchemaFile(this.app, this.file.path, this.settings.companionSchemaSuffix);
    if (sibling !== null) {
      const generation = this.fileGeneration;
      try {
        const schemaText = withoutBom(await this.app.vault.cachedRead(sibling));
        // The view may have switched files while the read was in flight —
        // applying this schema now would validate the new file against the old
        // file's schema (review findings #5/#13).
        if (generation !== this.fileGeneration) return;
        this.setSchema(schemaText);
      } catch {
        // best-effort — ignore vault read errors silently
      }
    }
  }

  private switchTo(target: Mode): void {
    if (this.mode === target) return;
    if (target === "tree" && this.invalid) return;
    // Re-evaluate the render budget at switch time, not only at load: content
    // can grow past budget via in-session source edits / undo-redo (audit 4.1
    // guard bypass). Recompute before entering tree.
    if (target === "tree" && !this.largeFileOverride) {
      this.largeFile =
        this.currentValue !== null && exceedsRenderBudget(this.text, this.currentValue);
      if (this.largeFile) {
        this.updateLargeFileBanner();
        return;
      }
    }
    if (this.mode === "source" && this.sourceView) {
      const parsed = this.parseData();
      if (parsed.ok) {
        this.currentValue = parsed.value;
      } else {
        this.invalid = true;
        this.showInvalid(parsed);
        this.treePillEl.disabled = true;
        return;
      }
    }
    // History persists across mode switches (unified 1.2.0+).
    this.mode = target;
    this.refreshMode();
    this.applyValidation();
  }

  /**
   * Public Tree↔Source toggle (audit 3.1) — the binding target for the
   * toggle-tree-source command and the view's own key binding. A no-op when the
   * target would be tree but the JSON is invalid (switchTo guards that).
   */
  toggleMode(): void {
    this.switchTo(this.mode === "tree" ? "source" : "tree");
  }

  private refreshMode(): void {
    this.sourceView?.destroy();
    this.bodyEl.replaceChildren();
    this.treeView = null;
    this.sourceView = null;

    this.treePillEl.classList.toggle("active", this.mode === "tree");
    this.sourcePillEl.classList.toggle("active", this.mode === "source");
    this.treePillEl.setAttribute("aria-pressed", String(this.mode === "tree"));
    this.sourcePillEl.setAttribute("aria-pressed", String(this.mode === "source"));

    if (this.mode === "tree" && this.currentValue !== null) {
      this.treeView = new TreeView(this.bodyEl, {
        readonly: this.lossyRoundtrip,
        touchMode: Platform.isMobile,
        onCollapseChange: () => this.scheduleCollapseSave(),
        markerStyle: this.settings.markerStyle,
        autoCollapseDepth: this.settings.autoCollapseDepth,
        onValueEdit: (path, newVal) => this.handleValueEdit(path, newVal),
        onContextMenu: (evt, path) => this.openRowMenuFor(evt, path),
        onPathClick: (path) => this.showLocation(path),
        onFocusRequest: (path) => this.focusOn(path),
        onBeforeRender: () => this.tooltip.hide(),
        onValueHover: (target, path, value) => {
          this.tooltip.show(target, tooltipContentForValue(value, path));
          target.addEventListener("mouseleave", () => this.tooltip.hide(), { once: true });
        },
        onAddKey: (parentPath, key) => this.handleAddKey(parentPath, key),
        onAddItem: (parentPath) => this.handleAddItem(parentPath),
        onDelete: (path) => this.handleDelete(path),
        onRenameKey: (path, newKey) => this.handleRename(path, newKey),
        onMoveItem: (parentPath, fromIdx, toIdx) => this.handleMoveItem(parentPath, fromIdx, toIdx),
        onMoveKey: (parentPath, key, toPos) => this.handleMoveKey(parentPath, key, toPos),
        onChangeType: (path, newType) => this.handleChangeType(path, newType),
        onError: (err) => new Notice(errorText(err)),
      });
      this.treeView.setValue(this.currentValue);
      this.breadcrumb.setFocusRoot([]);
      this.restoreCollapseState();
      this.refreshCollapseButton();
    } else {
      this.sourceView = new CodeEditor(this.bodyEl, {
        ariaLabel: t("view.source"),
        onChange: (text) => this.handleSourceChange(text),
        extensions: json(),
        // Rückgängig gilt über Baum und Quelltext hinweg, diese Ansicht führt es selbst (`undo-edit`).
        history: false,
        // Die Einrückung zeigt den Aufbau; umgebrochene Zeilen begännen links außen.
        wrap: false,
        lang: getLang(),
      });
      this.sourceView.setValue(this.text);
    }

    this.searchBar.getElement().hidden = this.mode !== "tree";
    // Same rule for the collapse toggle: source mode has no tree to collapse.
    if (this.collapseBtn) this.collapseBtn.hidden = this.mode !== "tree";
    if (this.mode === "tree" && this.treeView && this.currentQuery !== "") {
      const result = this.treeView.applyFilter(this.currentQuery);
      this.searchBar.setMatchInfo({ matchCount: result.matchCount });
    } else if (this.mode !== "tree") {
      this.searchBar.setMatchInfo(null);
    }
    this.refreshUndoButtons();
  }

  private onQueryChange(query: string): void {
    this.currentQuery = query;
    if (this.treeView) {
      const result = this.treeView.applyFilter(query);
      this.searchBar.setMatchInfo(query.trim() === "" ? null : { matchCount: result.matchCount });
    }
  }

  collapseAll(): void {
    this.treeView?.collapseAll();
    this.refreshCollapseButton();
    this.scheduleCollapseSave();
  }

  expandAll(): void {
    this.treeView?.expandAll();
    this.refreshCollapseButton();
    this.scheduleCollapseSave();
  }

  collapseToFirstLevel(): void {
    this.treeView?.collapseToFirstLevel();
    this.refreshCollapseButton();
    this.scheduleCollapseSave();
  }

  collapseToDefaultDepth(): void {
    this.treeView?.collapseToDefaultDepth();
    this.refreshCollapseButton();
    this.scheduleCollapseSave();
  }

  // --- Focus on a branch ("Show as root") ------------------------------------

  private isFocused(): boolean {
    return (this.treeView?.getFocus().length ?? 0) > 0;
  }

  private isInsideFocus(path: JsonPath): boolean {
    const focus = this.treeView?.getFocus() ?? [];
    return focus.every((seg, i) => path[i] === seg);
  }

  /** Show the branch at `path` as the tree root. Containers only. */
  focusOn(path: JsonPath): void {
    if (!this.treeView || path.length === 0) return;
    // Persist the whole-file state first: it is not written while focused, and
    // clearFocus() restores it.
    if (!this.isFocused()) this.flushCollapseSave();
    if (!this.treeView.setFocus(path)) return;
    this.syncFocusRoot();
    this.showLocation(path);
    this.refreshCollapseButton();
  }

  /** Back to the whole file, with the collapse state remembered for it. */
  clearFocus(): void {
    if (!this.treeView || !this.isFocused()) return;
    this.treeView.setFocus([]);
    this.restoreCollapseState();
    this.syncFocusRoot();
    this.refreshCollapseButton();
  }

  private syncFocusRoot(): void {
    this.breadcrumb.setFocusRoot(this.treeView?.getFocus() ?? []);
  }

  /** Breadcrumb segment: above the focused root it widens the focus, below it jumps. */
  private onBreadcrumbSegment(subPath: JsonPath): void {
    const focus = this.treeView?.getFocus() ?? [];
    if (subPath.length < focus.length) {
      if (subPath.length === 0) this.clearFocus();
      else this.focusOn(subPath);
      return;
    }
    this.treeView?.scrollToPath(subPath);
  }

  /** Breadcrumb location, and whether that location can become the root. */
  private showLocation(path: JsonPath): void {
    this.breadcrumb.setPath(path);
    const v = path.length > 0 ? this.valueAt(path) : null;
    const isContainer = v !== null && typeof v === "object";
    const alreadyRoot = path.length === (this.treeView?.getFocus().length ?? 0);
    this.breadcrumb.setCanFocus(isContainer && !alreadyRoot);
  }

  /** One button, both directions — the idiom of Obsidian's own file explorer. */
  toggleCollapseAll(): void {
    if (this.treeView?.hasExpandedBelowFirstLevel()) this.collapseToFirstLevel();
    else this.expandAll();
  }

  /** Apply the state remembered for this file, if any. Never records — this IS
   *  the restore, and recording it back would be a no-op write per file open. */
  private restoreCollapseState(): void {
    const path = this.file?.path;
    if (!path || !this.collapseStore || !this.treeView) return;
    const stored = this.collapseStore.get(path);
    if (stored) this.treeView.applyCollapsedPaths(stored);
  }

  private scheduleCollapseSave(): void {
    if (!this.collapseStore || !this.file || this.isFocused()) return;
    this.collapseSave.schedule();
  }

  /** Write now, cancelling any pending debounce. Called on unload and before a
   *  file switch — otherwise the last change of a session is lost. */
  private flushCollapseSave(): void {
    this.collapseSave.cancel();
    // Beim Wechsel zeigt `this.file` schon die neue Datei, der Baum noch die alte.
    const path = (this.dataFile ?? this.file)?.path;
    if (!path || !this.collapseStore || !this.treeView) return;
    // A focused view only holds the containers of one branch; writing that would
    // erase the remembered state of the rest of the file.
    if (this.isFocused()) return;
    this.collapseStore.set(path, this.treeView.collapsedPaths());
  }

  private refreshCollapseButton(): void {
    if (!this.collapseBtn) return;
    const expanded = this.treeView?.hasExpandedBelowFirstLevel() ?? false;
    const label = expanded ? t("cmd.collapseAll") : t("cmd.expandAll");
    this.collapseBtn.setAttribute("aria-label", label);
    this.collapseBtn.title = label;
    setIcon(this.collapseBtn, expanded ? "chevrons-down-up" : "chevrons-up-down");
  }

  /** Open the path picker. The app comes from the plugin, which owns it. */
  openGoToPath(app: App): void {
    if (this.mode !== "tree" || this.currentValue === null) return;
    const { paths, truncated } = collectPaths(this.currentValue);
    if (paths.length === 0) return;
    void pickPath(app, paths, truncated).then((pathStr) => {
      if (pathStr === null) return;
      const path = parsePathStr(pathStr);
      // A target outside the focused branch cannot be shown: widen back to the whole file first.
      if (this.treeView && !this.isInsideFocus(path)) this.clearFocus();
      this.treeView?.scrollToPath(path);
      this.showLocation(path);
    });
  }

  focusSearch(): void {
    // Mode-aware (audit 3.2): in source mode open CodeMirror's own search
    // panel rather than force-switching to tree (which destroyed the editor)
    // or focusing a hidden SearchBar on invalid JSON.
    if (this.mode === "source" && this.sourceView) {
      this.sourceView.openSearch();
      return;
    }
    if (this.mode !== "tree") {
      this.switchTo("tree");
    }
    this.setSearchOpen(true);
    this.searchBar.focus();
  }

  private renderEmptyState(): void {
    this.sourceView?.destroy();
    this.bodyEl.replaceChildren();
    this.treeView = null;
    this.sourceView = null;
    this.searchBar.getElement().hidden = true;
    this.searchBar.setMatchInfo(null);
    const wrap = makeEl("div");
    wrap.className = "json-empty-state";
    const title = makeEl("div");
    title.className = "json-empty-state-title";
    title.textContent = t("empty.title");
    const hint = makeEl("div");
    hint.className = "json-empty-state-hint";
    hint.textContent = t("empty.hint");
    const btn = makeEl("button");
    btn.className = "json-empty-state-init";
    btn.textContent = t("empty.create");
    btn.addEventListener("click", () => {
      if (!this.isDataCurrent() || this.refusesEdits()) return;
      this.setText("{}");
      this.setViewData(this.data, false);
      this.markTyped();
    });
    wrap.appendChild(title);
    wrap.appendChild(hint);
    wrap.appendChild(btn);
    this.bodyEl.appendChild(wrap);
  }

  // Each structural handler branches once on isJsonc: the .json path runs the
  // pure edit.ts op on the value + serializes; the .jsonc path runs the
  // comment-preserving jsonc op on the source text. Both converge in commit*.

  private handleValueEdit(path: JsonPath, newVal: JsonValue): void {
    try {
      const doc = this.document();
      const next = editDocumentValue(doc, this.currentValue, path, newVal, this.settings.indent, jsonc);
      if (doc.jsonc && next.text === doc.text) return;
      this.commitSource(next.text, next.value);
    } catch (e) {
      new Notice(errorText(e));
    }
  }

  private handleAddKey(parentPath: JsonPath, key: string): void {
    try {
      if (this.isJsonc) this.commitJsonc(jsonc.addObjectKey(this.text, parentPath, key, null));
      else
        this.applyMutation(
          addObjectKey(this.currentValue, parentPath, key, null),
          `Add key "${key}"`,
        );
    } catch (e) {
      new Notice(errorText(e));
    }
  }

  private handleAddItem(parentPath: JsonPath): void {
    try {
      if (this.isJsonc) this.commitJsonc(jsonc.addArrayItem(this.text, parentPath, null));
      else this.applyMutation(addArrayItem(this.currentValue, parentPath, null), "Add item");
    } catch (e) {
      new Notice(errorText(e));
    }
  }

  private handleDelete(path: JsonPath): void {
    try {
      const before = this.text;
      const children = this.childCountAt(path);
      if (this.isJsonc) this.commitJsonc(jsonc.deleteAt(this.text, path));
      else this.applyMutation(deleteAt(this.currentValue, path), "Delete row");
      // Keine Rueckfrage, aber ein Objekt oder eine Liste mit Inhalt faellt nicht still weg: die Meldung nennt, was fehlt,
      // und bietet das Rueckgaengig an derselben Stelle an (Entscheidung Johannes 2026-10-15).
      if (children > 0 && this.isDataCurrent() && this.text !== before) this.noticeDeleted(path, children);
    } catch (e) {
      new Notice(errorText(e));
    }
  }

  /** Zahl der Kinder des Werts an `path` (0 fuer Skalare und leere Container, auch bei ungueltigem Pfad). */
  private childCountAt(path: JsonPath): number {
    let cur: unknown = this.currentValue;
    for (const seg of path) {
      if (cur === null || typeof cur !== "object") return 0;
      cur = (cur as Record<string | number, unknown>)[seg];
    }
    if (Array.isArray(cur)) return cur.length;
    if (cur !== null && typeof cur === "object") return Object.keys(cur).length;
    return 0;
  }

  private noticeDeleted(path: JsonPath, children: number): void {
    const last = path[path.length - 1];
    const name = typeof last === "number" ? `[${last}]` : (last ?? "");
    actionNotice(
      t("delete.done", name, String(children)),
      [{ label: t("delete.undo"), run: () => this.undo() }],
      { duration: 8000 },
    );
  }

  private handleRename(path: JsonPath, newKey: string): void {
    try {
      if (this.isJsonc) this.commitJsonc(jsonc.renameKey(this.text, path, newKey));
      else this.applyMutation(renameKey(this.currentValue, path, newKey), `Rename to "${newKey}"`);
    } catch (e) {
      new Notice(errorText(e));
    }
  }

  private handleMoveItem(parentPath: JsonPath, fromIdx: number, toIdx: number): void {
    try {
      if (this.isJsonc) {
        this.commitJsonc(jsonc.moveArrayItem(this.text, parentPath, fromIdx, toIdx));
        return;
      }
      const next = moveArrayItem(this.currentValue, parentPath, fromIdx, toIdx);
      if (next === this.currentValue) return;
      this.applyMutation(next, "Reorder item");
    } catch (e) {
      new Notice(errorText(e));
    }
  }

  private handleMoveKey(parentPath: JsonPath, key: string, toPos: number): void {
    try {
      if (this.isJsonc) {
        this.commitJsonc(jsonc.moveObjectKey(this.text, parentPath, key, toPos));
        return;
      }
      const next = moveObjectKey(this.currentValue, parentPath, key, toPos);
      if (next === this.currentValue) return;
      this.applyMutation(next, `Reorder key "${key}"`);
    } catch (e) {
      new Notice(errorText(e));
    }
  }

  private handleChangeType(path: JsonPath, newType: JsonType): void {
    try {
      if (this.isJsonc) {
        this.commitJsonc(jsonc.changeType(this.text, path, newType));
        return;
      }
      const next = changeType(this.currentValue, path, newType);
      if (next === this.currentValue) return;
      this.applyMutation(next, `Change type to ${newType}`);
    } catch (e) {
      new Notice(errorText(e));
    }
  }

  /**
   * Reorder the value at `path` within its parent by dir (-1 up / +1 down).
   * Shared seam for the touch RowMenu's Move up/down. No-op at the bounds.
   */
  moveRow(path: JsonPath, dir: -1 | 1): void {
    const lastSeg = path[path.length - 1];
    const parentPath = path.slice(0, -1);
    const parent = this.valueAt(parentPath);
    if (typeof lastSeg === "number" && Array.isArray(parent)) {
      const toIdx = lastSeg + dir;
      if (toIdx < 0 || toIdx >= parent.length) return;
      this.handleMoveItem(parentPath, lastSeg, toIdx);
    } else if (typeof lastSeg === "string" && parent !== null && typeof parent === "object") {
      const keys = Object.keys(parent);
      const pos = keys.indexOf(lastSeg);
      const toPos = pos + dir;
      if (pos === -1 || toPos < 0 || toPos >= keys.length) return;
      this.handleMoveKey(parentPath, lastSeg, toPos);
    }
  }

  private valueAt(path: JsonPath): JsonValue {
    let cur: JsonValue = this.currentValue;
    for (const seg of path) {
      if (Array.isArray(cur) && typeof seg === "number") cur = cur[seg]!;
      else if (cur !== null && typeof cur === "object" && typeof seg === "string")
        cur = (cur as { [k: string]: JsonValue })[seg]!;
      else return null;
    }
    return cur;
  }

  private openRowMenuFor(evt: MouseEvent, path: JsonPath): void {
    const value = this.valueAt(path);
    const lastSeg = path[path.length - 1];
    const parentPath = path.slice(0, -1);
    const parent = this.valueAt(parentPath);
    let pos = -1;
    let siblingCount = 0;
    if (typeof lastSeg === "number" && Array.isArray(parent)) {
      pos = lastSeg;
      siblingCount = parent.length;
    } else if (typeof lastSeg === "string" && parent !== null && typeof parent === "object") {
      const keys = Object.keys(parent);
      pos = keys.indexOf(lastSeg);
      siblingCount = keys.length;
    }
    const errMap =
      this.settings.validateAgainstSchema && this.currentSchema && this.currentValue !== null
        ? pathErrorsToMap(this.currentSchema.validate(this.currentValue))
        : new Map<string, string>();
    const key = path.length === 0 ? "root" : pathToString(path);
    openRowMenu(evt, {
      value,
      path,
      canRename: typeof lastSeg === "string",
      currentType: jsonTypeOf(value),
      readonly: this.lossyRoundtrip,
      validationError: errMap.get(key),
      moveUpEnabled: pos > 0,
      moveDownEnabled: pos >= 0 && pos < siblingCount - 1,
      onCopyValue: () => copyJsonValue(value),
      onCopyPath: () => copyJsonPath(path),
      onRename: () => this.treeView?.startRenameAt(path),
      onChangeType: (t) => this.handleChangeType(path, t),
      onMoveUp: () => this.moveRow(path, -1),
      onMoveDown: () => this.moveRow(path, +1),
      onDelete: () => this.handleDelete(path),
      onFocus: path.length > 0 ? () => this.focusOn(path) : undefined,
    });
  }

  /**
   * Commit a new document string + its value: push pre-edit text to the unified
   * history (1.2.0), swap data/value, save, re-render. The shared tail of both
   * mutation paths (.json serialize + .jsonc source-edit).
   */
  private commitSource(newText: string, newValue: JsonValue): void {
    if (!this.isDataCurrent()) return;
    if (this.refusesEdits()) { this.setViewData(this.data, false); return; }
    this.history.push(this.text);
    this.setText(newText);
    this.currentValue = newValue;
    this.markTyped();
    if (this.treeView) {
      this.treeView.setValue(newValue);
      this.syncFocusRoot();
      this.refreshCollapseButton();
      if (this.currentQuery !== "") {
        const result = this.treeView.applyFilter(this.currentQuery);
        this.searchBar.setMatchInfo({ matchCount: result.matchCount });
      }
    }
    this.applyValidation();
    this.refreshUndoButtons();
  }

  private applyMutation(newValue: JsonValue, _description: string): void {
    this.commitSource(serializeJson(newValue, this.settings.indent), newValue);
  }

  /** .jsonc path: a source-text op produced `newText`; derive the value + commit. */
  private commitJsonc(newText: string): void {
    if (newText === this.text) return;
    const parsed = jsonc.parse(newText);
    this.commitSource(newText, parsed.ok ? parsed.value : this.currentValue);
  }

  undo(): void {
    if (!this.isDataCurrent() || this.refusesEdits()) return;
    const prev = this.history.undo(this.text);
    if (prev === null) return;
    this.restoreText(prev);
    this.refreshUndoButtons();
  }

  redo(): void {
    if (!this.isDataCurrent() || this.refusesEdits()) return;
    const next = this.history.redo(this.text);
    if (next === null) return;
    this.restoreText(next);
    this.refreshUndoButtons();
  }

  private restoreText(text: string): void {
    // In source mode, patch the existing CodeMirror editor with a minimal
    // change instead of rebuilding it via setViewData->refreshMode (audit
    // 2.2) — preserves the editor instance, cursor, scroll, and focus.
    if (this.mode === "source" && this.sourceView !== null) {
      this.setText(text);
      this.recomputeFromData(); // source renders regardless of validity; don't change mode
      this.sourceView.applyExternalEdit(text);
      this.updateLossyState();
      this.applyValidation();
      this.markTyped();
      return;
    }
    // Tree mode (or no live source view): reuse the full parse + refresh path
    // so an undone state that is invalid JSON snaps back to source with a banner.
    this.setText(text);
    this.setViewData(this.data, false);
    this.markTyped();
  }

  /** Eine Änderung von außen gehört danach auch zu jedem gemerkten Stand, sonst nähme „Rückgängig“ sie mit zurück. Betrifft sie dieselbe Stelle wie eine eigene, endet der Verlauf dort. */
  private carryHistory(was: string): void {
    const kept: string[] = [];
    for (let old = this.history.undo(was); old !== null; old = this.history.undo(old)) {
      const carried = carryEdit(old, was, this.text);
      if (carried === null) break;
      kept.push(carried);
    }
    this.history.clear();
    for (const text of kept.reverse()) this.history.push(text);
  }

  canUndo(): boolean {
    return this.history.canUndo();
  }

  canRedo(): boolean {
    return this.history.canRedo();
  }

  private handleSourceChange(text: string): void {
    // Push pre-state TEXT before applying the new text — keeps the unified
    // stack capturing source-mode edits the same way it captures tree edits.
    if (!this.isDataCurrent()) return;
    if (this.refusesEdits()) { this.sourceView?.applyExternalEdit(this.text); return; }
    // Der Quelltext-Editor kennt nur LF; die Zeilenenden kommen aus der Datei.
    text = applyLfEdit(this.text, toLf(text));
    if (text !== this.text) {
      this.history.push(this.text);
    }
    this.setText(text);
    const parsed = this.parseData();
    if (parsed.ok) {
      this.currentValue = parsed.value;
      this.invalid = false;
      this.clearBanner();
      this.treePillEl.disabled = false;
    } else {
      this.currentValue = null;
      this.invalid = true;
      this.showInvalid(parsed);
      this.treePillEl.disabled = true;
    }
    this.updateLossyState();
    this.markTyped();
    this.applyValidation();
    // A source-mode edit grows the unified history, so the mobile undo button
    // must reflect it immediately (not wait for the next refresh).
    this.refreshUndoButtons();
  }

  private showInvalid(at: { line: number; col: number; error: string }): void {
    this.showBanner(t("view.invalid", at.line, at.col, at.error));
  }

  private showBanner(message: string): void {
    if (!this.bannerEl) {
      this.bannerEl = makeEl("div");
      this.bannerEl.className = "json-error-banner";
      // Der Parse-Fehler erscheint beim Oeffnen und erzwingt den Source-Modus — die
      // wichtigste unaufgeforderte Meldung des Plugins, und bisher eine rein visuelle.
      this.bannerEl.setAttribute("role", "status");
      this.bannerEl.setAttribute("aria-live", "polite");
      this.contentEl.insertBefore(this.bannerEl, this.bodyEl);
    }
    this.bannerEl.textContent = message;
    if (this.onRepair) {
      const onRepair = this.onRepair;
      this.bannerEl.appendChild(
        makeRepairButton(this.bannerEl.ownerDocument, () => {
          const source = this.text;
          onRepair({
            source,
            errorMessage: message,
            lang: this.isJsonc ? "jsonc" : "json",
            apply: (text) => Promise.resolve(this.applyRepair(source, text)),
          });
        }),
      );
    }
  }

  /** Schreibt einen bestätigten Reparaturvorschlag in die Datei — nur, wenn der Text noch der ist, den das Modell sah.
   *  Läuft wie eine Source-Eingabe (Verlauf, Banner, Speichern), damit Rückgängig den alten Text zurückholt. */
  private applyRepair(source: string, text: string): "ok" | "stale" {
    if (!this.isDataCurrent() || this.refusesEdits() || this.text !== source || !this.sourceView) return "stale";
    this.sourceView.applyExternalEdit(text);
    this.handleSourceChange(text);
    return "ok";
  }

  private clearBanner(): void {
    this.bannerEl?.remove();
    this.bannerEl = null;
  }

  onunload(): void {
    this.flushCollapseSave();
    this.tooltip.destroy();
    this.searchBar.destroy();
    this.sourceView?.destroy();
    this.sourceView = null;
    closeActiveMenu();
  }
}

function pathErrorsToMap(errors: PathError[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const err of errors) {
    const key = err.path.length === 0 ? "root" : pathToString(err.path);
    const existing = map.get(key);
    map.set(key, existing ? `${existing}; ${err.message}` : err.message);
  }
  return map;
}
