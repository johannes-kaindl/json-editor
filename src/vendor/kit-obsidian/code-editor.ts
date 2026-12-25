// vendored from obsidian-kit@0.171.0, src/obsidian/code-editor.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Texteditor (CodeMirror) in einer eigenen Ansicht, mit Obsidians Farben. Zusammengelegt aus `SourceView` (JSON Editor) und deren Kopie
 * `SourceEditor` (3D Codeblocks), Welle 50.
 *
 * **Nicht im Barrel, direkt importieren** (wie `critic-editor`): das Modul zieht `@codemirror/*`. `CODE_EDITOR_CSS` gehört in die `styles.css`
 * des Plugins; ohne sie gilt CodeMirrors helles Standardbild, im dunklen Design ist die Schreibmarke dann nicht zu sehen.
 *
 * - Der Text ist LF, wie CodeMirror ihn führt. Zeilenenden und BOM der Datei hält der Aufrufer (`source-preview-view`, `applyLfEdit`).
 * - `setValue` ist ein neues Dokument: Rückgängig holt keinen Text der vorigen Datei. `applyExternalEdit` ist eine Änderung am selben
 *   Dokument von außen (Sync): nur die geänderte Spanne, Schreibmarke und eigener Verlauf bleiben. Beide rufen `onChange` nicht.
 */
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { highlightSelectionMatches, openSearchPanel, searchKeymap } from "@codemirror/search";
import { EditorState, Transaction, type Extension, type StateEffect } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { toLf } from "../kit/lf-edit";
import { diffReplaceSpan } from "../kit/replace-span";

/** Die Texte der Suchleiste und der Ansagen dazu; CodeMirror bringt sie nur auf Englisch mit. */
export const CODE_EDITOR_PHRASES_DE: Readonly<Record<string, string>> = {
  "Find": "Suchen",
  "Replace": "Ersetzen durch",
  "next": "Weiter",
  "previous": "Zurück",
  "all": "Alle markieren",
  "match case": "Groß-/Kleinschreibung",
  "regexp": "Regulärer Ausdruck",
  "by word": "Ganze Wörter",
  "replace": "Ersetzen",
  "replace all": "Alle ersetzen",
  "close": "Schließen",
  "current match": "Aktueller Treffer",
  "on line": "in Zeile",
  "replaced match on line $": "Treffer in Zeile $ ersetzt",
  "replaced $ matches": "$ Treffer ersetzt",
  "Go to line": "Gehe zu Zeile",
  "go": "Los",
};

export interface CodeEditorOptions {
  /** Name des Felds für Vorleseprogramme. */
  ariaLabel: string;
  /** Eingaben des Nutzers, nicht die eigenen Schreibwege. */
  onChange?: (text: string) => void;
  /** Sprache, Zeilenmarken und was die App sonst braucht. */
  extensions?: Extension;
  /** Standard `true`. `false`, wenn die Ansicht selbst einen Verlauf führt, der über den Text hinausgeht. */
  history?: boolean;
  /** Lange Zeilen umbrechen, Standard `true`. `false`, wo die Einrückung den Aufbau zeigt. */
  wrap?: boolean;
  /** Sprache der Suchleiste, Standard Englisch. */
  lang?: "en" | "de";
}

export class CodeEditor {
  /** `null` nach `destroy()`. */
  protected view: EditorView | null;
  private silent = false;
  private readonly extensions: Extension;

  constructor(parent: HTMLElement, opts: CodeEditorOptions) {
    const own = opts.history ?? true;
    this.extensions = [
      EditorView.editorAttributes.of({ class: "okit-code-editor" }),
      EditorView.contentAttributes.of({ "aria-label": opts.ariaLabel }),
      lineNumbers(),
      own ? history() : [],
      highlightSelectionMatches(),
      // Die Suche zuerst, damit ihre Tasten im Feld gelten.
      keymap.of([...searchKeymap, ...(own ? historyKeymap : []), ...defaultKeymap]),
      opts.wrap ?? true ? EditorView.lineWrapping : [],
      opts.lang === "de" ? EditorState.phrases.of(CODE_EDITOR_PHRASES_DE) : [],
      opts.extensions ?? [],
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !this.silent) opts.onChange?.(update.state.doc.toString());
      }),
    ];
    this.view = new EditorView({ state: this.fresh(""), parent });
  }

  private fresh(text: string): EditorState {
    return EditorState.create({ doc: toLf(text), extensions: this.extensions });
  }

  /** Neues Dokument: erstes Laden, Dateiwechsel. */
  setValue(text: string): void {
    this.view?.setState(this.fresh(text));
  }

  /** Änderung von außen am offenen Dokument, als kleinste Spanne. */
  applyExternalEdit(text: string): void {
    if (!this.view) return;
    const { from, to, insert } = diffReplaceSpan(this.getValue(), toLf(text));
    this.silent = true;
    try {
      this.view.dispatch({ changes: { from, to, insert }, annotations: Transaction.addToHistory.of(false) });
    } finally {
      // Wirft `dispatch`, bliebe `onChange` sonst für immer stumm.
      this.silent = false;
    }
  }

  /** Für Zeilenmarken und Ähnliches aus `extensions`. */
  protected effect(effects: StateEffect<unknown>): void {
    this.view?.dispatch({ effects });
  }

  /** Obsidian fängt Mod+F ab: die Ansicht belegt die Taste in ihrem `scope` und ruft das hier. Der Fokus bleibt im Suchfeld, sonst landete das Suchwort im Text. */
  openSearch(): void {
    if (this.view) openSearchPanel(this.view);
  }

  getValue(): string {
    return this.view?.state.doc.toString() ?? "";
  }

  focus(): void {
    this.view?.focus();
  }

  hasFocus(): boolean {
    return this.view?.hasFocus ?? false;
  }

  destroy(): void {
    this.view?.destroy();
    this.view = null;
  }
}

/** Gehört in die `styles.css` des Consumers. */
export const CODE_EDITOR_CSS = `
/* CodeMirror zeichnet hell, auch im dunklen Design: gemessen stand die Schreibmarke schwarz auf dunklem Grund (Kontrast 1,23), Nummernspalte und Suchleiste waren weiß (Obsidian 1.16.2).
   Darum kommt jede Farbe von Obsidian. Zwei Klassen am Editor, damit die Regeln über CodeMirrors eigenen stehen. */
.okit-code-editor.cm-editor { box-sizing: border-box; border: var(--border-width) solid var(--background-modifier-border); border-radius: var(--radius-s); background-color: var(--background-primary); color: var(--text-normal); }
/* Statt CodeMirrors gepunktetem Rahmen zeigt der Rand den Fokus. */
.okit-code-editor.cm-editor.cm-focused { outline: none; border-color: var(--interactive-accent); }
.okit-code-editor.cm-editor .cm-content { caret-color: var(--caret-color, var(--text-normal)); }
/* Fehlermeldungen nennen Zeilennummern, sie müssen lesbar sein: --text-faint kam auf 2,3 zu 1. */
.okit-code-editor.cm-editor .cm-gutters { background-color: transparent; border-right: var(--border-width) solid var(--background-modifier-border); color: var(--text-muted); }
/* Gleiche Wörter wie das markierte: unterstrichen, damit auf einer farbigen Fehlerzeile der Text lesbar bleibt. */
.okit-code-editor.cm-editor .cm-selectionMatch { background-color: transparent; box-shadow: inset 0 -2px 0 var(--text-accent); }
.okit-code-editor.cm-editor .cm-searchMatch { background-color: var(--background-modifier-active-hover); box-shadow: inset 0 0 0 1px var(--text-muted); }
.okit-code-editor.cm-editor .cm-searchMatch.cm-searchMatch-selected { box-shadow: inset 0 0 0 2px var(--text-accent); }
.okit-code-editor.cm-editor .cm-panels { background-color: var(--background-secondary); border-color: var(--background-modifier-border); color: var(--text-normal); }
.okit-code-editor.cm-editor .cm-textfield { background-color: var(--background-modifier-form-field); border: var(--input-border-width) solid var(--background-modifier-border); color: var(--text-normal); }
.okit-code-editor.cm-editor .cm-button { background-image: none; background-color: var(--interactive-normal); border: var(--input-border-width) solid var(--background-modifier-border); color: var(--text-normal); }
.okit-code-editor.cm-editor .cm-button:hover { background-color: var(--interactive-hover); }
.okit-code-editor.cm-editor .cm-panel.cm-search label { display: inline-flex; align-items: center; vertical-align: middle; }
.okit-code-editor.cm-editor .cm-panel.cm-search [name="close"] { color: var(--text-muted); }
`;
