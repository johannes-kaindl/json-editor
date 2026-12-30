# JSON Editor for Obsidian

**View and edit `.json` and `.jsonc` files inside Obsidian, with a Tree↔Source toggle and comments that survive editing.**

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/json-editor/blob/main/LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/json-editor/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/json-editor?label=release)](https://github.com/johannes-kaindl/json-editor/releases) [![Obsidian](https://img.shields.io/badge/obsidian-1.16.2%2B-purple)](https://obsidian.md)

Renders `` ```json `` and `` ```jsonc `` code blocks inside Markdown notes as collapsible, theme-aware trees, too. Every structural edit on a `.jsonc` file is applied as a targeted text edit, so your comments and formatting stay exactly where you put them.

*Auch auf Deutsch verfügbar: [`README.de.md`](https://github.com/johannes-kaindl/json-editor/blob/main/README.de.md).*

**Target platform:** Obsidian 1.16.2+ on desktop and mobile. No external services of its own, no remote resources, no telemetry. The optional LLM repair talks only to the endpoint you configure.

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/hero-clip.webp" width="800" alt="A .jsonc file open as source text in Obsidian; a click on Tree turns it into a colour-coded, collapsible tree, then the value of outDir is clicked, changed from ./dist to ./build and confirmed with Enter"></p>

---

## About

JSON inside Obsidian — without losing the editing affordances you'd expect from a real editor. Open a `.json` file and it opens in a dedicated view with two modes:

- **Tree mode** — fold and inline-edit values, restructure with add/rename/delete/reorder/type-switch, with a breadcrumb that follows the cursor.
- **Source mode** — CodeMirror 6 with line numbers, a parse-error banner, and `Cmd/Ctrl+F` find.
- **Schema-aware (optional)** — opt-in JSON Schema validation flags invalid rows in real time against a companion `*.schema.json` file.

The plugin also renders `` ```json `` fences inside regular Markdown notes as read-only collapsible trees, so your config snippets and API examples stop being unreadable walls of text.

Your files stay in your vault; the optional LLM repair is the one thing that can send part of one outside. The plugin uses Obsidian's own CSS variables, so it follows whichever theme you're using — light, dark, minimal, anything.

---

## Features

- **`.json` and `.jsonc` file view** with a Tree↔Source mode toggle in a unified top toolbar.
- **`.jsonc` comment preservation** — open a JSONC file (comments + trailing commas) and edit it in the tree; every edit is applied as a targeted text edit on the source, so comments and formatting are kept. An unedited open→save is byte-identical. `.json` stays strict (comments are an error). On reorder a comment travels with the element it belongs to — the trailing comment behind it and the comment lines directly above it; a comment set off by a blank line reads as a heading for its position and stays there.
- **Inline editing** of strings, numbers, and booleans in tree mode — click a value, press Enter to commit, Escape to cancel.
- **Structural editing** — add keys to objects (`+ Add key` affordance at the bottom of each container), append items to arrays, rename object keys (✎ hover button), delete any row (✕ hover button or `Backspace` / `Delete` on focused row).
- **Drag-and-drop reorder** — hover a row to reveal a `⋮⋮` handle; drag it up/down within its container (array items or object keys). Same-parent only; undoable.
- **Type-switching** — every row has a `T` button to switch a value's JSON type (string / number / boolean / null / object / array). Destructive but undoable.
- **Undo / redo** — `Cmd/Ctrl+Z` reverts the last edit; `Cmd/Ctrl+Shift+Z` redoes. **Tree and source mode share one history** (up to 100 steps), and it survives a mode switch. The commands *Undo edit*, *Redo edit* and *Focus search* ship with **no default hotkeys**: a view-local keymap handles `Cmd/Ctrl+Z` / `Shift+Z` / `F` while the JSON view is focused; bind your own in Settings if you prefer. While you type in a value field, `Cmd/Ctrl+Z` is left to that field; from there, *Undo edit* steps through the shared history. If a sync or another program changes the open file, undo only takes back your own changes; where both touch the same place, the history ends there.
- **Search & filter** — `Cmd/Ctrl+F` opens a live search that strict-filters the tree to matching keys and primitive values (case-insensitive substring); in source mode it opens CodeMirror's find panel instead. `Enter` / `Shift+Enter` jump to the next / previous match (the counter shows `3/17`), ESC clears or blurs. Clearing the search restores the collapse state it had opened.
- **JSON Schema validation (opt-in)** — enable in settings to auto-load a companion `data.schema.json` next to `data.json`; a banner shows the error count and offending rows get a red outline + hover message. Off by default — auto-loading schema files from a shared vault is a trust decision.
- **Large-file guard** — files past a render budget (~1 MB or ~15k nodes) open in source mode with a *Load tree anyway* banner, so a multi-MB file never freezes the UI on open.
- **Big-integer / lossy-number safety** — files containing integers JSON can't represent exactly (> 2^53) open the tree read-only with a banner; source mode stays editable, so an edit can't silently corrupt 64-bit IDs.
- **Files in another encoding** — a file that is not UTF-8 text (Latin-1, for example) is shown but never changed, and a notice says so.
- **Keyboard navigation** — Tab focuses the tree; `↓` / `↑` walk visible rows; `→` / `←` expand-collapse or jump children / parent; `Home` / `End` jump to first / last visible row; `Enter` / `F2` open inline-edit on a primitive. WAI-ARIA tree roles (`role="tree"`, `role="treeitem"`, `aria-expanded`) for screen-reader support.
- **Collapse all / Expand all** — one toolbar button toggles between them; the commands *Collapse all*, *Expand all* and *Collapse to default depth* are also in the palette. **The collapse state is remembered per file** (50 most recent) and survives closing and reopening.
- **Go to path** — a quick-switcher style picker over every path in the file; choosing one scrolls to that row.
- **Long values are shortened** at 120 characters with a *Show more* chip. Editing and copying always use the full value.
- **Breadcrumb** showing the current path; clicking a segment scrolls back up the tree.
- **Copy buttons** on hover — click copies the value, Alt-click copies the JSON path.
- **Repair broken JSON with an LLM** — an invalid `` ```json `` / `` ```jsonc `` block shows a *Repair* button in its error card (and the command *Repair JSON in the current code block* works at the cursor). The block (of a long one, only the lines around the error) and the parser error go to a language model; you see the change word by word in one column and nothing is written until you press *Apply*. See [Repair with an LLM](#repair-with-an-llm).
- **Theme-aware styling** via Obsidian CSS variables — no hardcoded colors, no theme breakage.
- **Embedded code blocks** — `` ```json `` and `` ```jsonc `` fences in any Markdown note render as a titled card with a collapsible tree (the `` ```jsonc `` variant tolerates comments). Blocks over 20 lines auto-collapse. Invalid JSON renders as a styled error card with line/column info, not a crash.
- **Embedded JSON files** — `![[settings.json]]` (or `.jsonc`) in a note shows the file's content in reading view as a collapsed, read-only tree titled with the file name, instead of a bare file chip. Files over 512 KB, `![[file.json#part]]` and files that fail to parse (error card) are the exceptions; nothing is edited there, open the file for that.
- **Settings** — default mode, indent (2 / 4 / tab), tree marker style (modern / classic), auto-collapse depth, JSON Schema validation (opt-in), companion-schema suffix.
- **No telemetry, no remote resources.** All assets ship with the plugin.

---

## See it in action

<img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/tree-view.png" width="820" alt="Tree mode close up: one row is hovered and shows its per-row actions — copy, change type, rename and delete — with a drag handle on the left, while the breadcrumb above follows the active path.">

<sub>Tree mode: hover a row for rename, delete, type-switch and drag handle; the breadcrumb follows the active path.</sub>

<img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/source-view.png" width="820" alt="Source mode showing a .jsonc file in CodeMirror, framed and with line numbers; the line and block comments are intact and the Source pill is active.">

<sub>Source mode on a <code>.jsonc</code> file — comments and formatting are preserved across tree edits.</sub>

<img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/search.png" width="820" alt="Search in tree mode: the query distanceKm matches three rows, the match counter reads 3 matches, and the tree is filtered down to the matching entries and their parents.">

<sub><code>Cmd/Ctrl+F</code> filters the tree to matches and counts them; <code>Enter</code> steps from match to match.</sub>

<img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/schema-validation.png" width="820" alt="Optional schema validation: a banner reads 3 schema errors and two rows are outlined in red — a replica count above the allowed maximum and a timeout below the required minimum.">

<sub>Opt-in schema validation marks the offending rows and counts them in a banner.</sub>

<img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/codeblock-in-note.png" width="820" alt="A ```json fence inside a Markdown note, rendered in reading view as a read-only collapsible tree with a Copy button in its header.">

<sub>A <code>```json</code> fence in a note, rendered read-only in reading view.</sub>

<a href="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/settings.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/thumbs/settings.png" width="380" alt="The plugin settings tab with its three sections: Editor with default mode, indent, tree marker style and auto-collapse depth; Schema with validation and the companion schema suffix; Connection with the endpoint for the LLM repair."></a>

<sub>Click the preview for the full-size settings tab.</sub>

---

## Requirements

| | |
|---|---|
| **Obsidian** | 1.16.2 or newer (`minAppVersion`). API keys for the LLM repair are stored in Obsidian's keychain (`app.secretStorage`). |
| **Platform** | Desktop and mobile. Not desktop-only; the tree has a dedicated touch interaction model (long-press menu instead of hover buttons, `Alt`+arrow reorder). |
| **Dependencies** | None to install. The two runtime libraries (`@cfworker/json-schema`, `jsonc-parser`) are bundled into `main.js`. |
| **Network** | No telemetry, no remote resources, no schema fetching over the network. Requests go only to your configured LLM endpoints: a model list request at Obsidian start and in the settings tab to see which one is reachable (no note content, the API key goes along if one is set), and, for the optional [LLM repair](#repair-with-an-llm), when you press *Repair*, the broken block (of a long one, the lines around the error) goes to the endpoint you configured — your own machine for a local server, Anthropic if you choose Claude, otherwise the provider you entered. |
| **Building from source** | Node.js 20+ and npm (see [Development](#development)). |

---

## Install

### From Obsidian's Community plugins browser (recommended)

1. **Settings → Community plugins → Browse**, search for **"JSON Editor"**, select **Install**.
2. **Enable** it.

Updates then arrive like any other community plugin update.

### With AnySource Sideloader

[AnySource Sideloader](https://git.jkaindl.de/jkaindl/anysource-sideloader) installs and updates Obsidian plugins from any git forge. Once it is installed, subscribe to this catalog under **Browse catalogs**:

```
https://git.jkaindl.de/jkaindl/anysource-sideloader/raw/branch/main/catalog.json
```

JSON Editor is listed there and installs from its Forgejo release. Updates are then offered like any store update — visible, and never applied without confirmation.

### Manually

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/johannes-kaindl/json-editor/releases/latest). Each release also ships `checksums.sha256`, so you can verify what you downloaded: `shasum -a 256 -c --ignore-missing checksums.sha256`
2. Drop the three files into your vault's `.obsidian/plugins/json-editor/` directory.
3. In Obsidian: **Settings → Community plugins → Installed → Enable "JSON Editor"**.

Already installed it by hand and want updates? AnySource Sideloader recognises plugins that are already in the vault and can adopt them without a reinstall.

### From source

```bash
git clone https://git.jkaindl.de/jkaindl/json-editor.git
cd json-editor
npm install
npm run build
# copy main.js, manifest.json, styles.css to <vault>/.obsidian/plugins/json-editor/
```

---

## Usage

- **Open a `.json` file** — the plugin's view is registered as the default opener for that extension.
- **Switch mode** with the **Tree / Source** pills on the right of the toolbar, or press <kbd>Cmd/Ctrl</kbd>+<kbd>E</kbd> while a JSON file is focused (this only toggles tree/source inside JSON views — the core "Toggle reading view" binding is untouched everywhere else). You can also bind your own key via the *Toggle tree/source view* command.
- **Edit values** in tree mode by clicking them. Strings get an `<input>`, numbers get numeric validation, booleans get a toggle. Press <kbd>Enter</kbd> to commit, <kbd>Esc</kbd> to cancel.
- **Edit structure in tree mode** — `+ Add key` / `+ Add item` at the bottom of each container; hover a row for ✎ (rename key), ✕ (delete), `⋮⋮` (drag to reorder), and `T` (switch JSON type). `Backspace` / `Delete` removes the focused row.
- **Edit free-text in source mode** — full CodeMirror editing with `Cmd/Ctrl+F` find. Switching back to tree re-renders from the current text.
- **Copy** any value with the hover button — plain click = value, <kbd>Alt</kbd>-click = JSON path (e.g. `$.users[2].address.city`).
- **Inside Markdown notes**, write a JSON code block and it renders as a collapsible tree:
  ````markdown
  ```json
  { "feature": "tree-rendered", "collapsible": true }
  ```
  ````
- **Reorder** a row with <kbd>Alt</kbd>+<kbd>↑</kbd> / <kbd>Alt</kbd>+<kbd>↓</kbd> (keyboard), or drag the `⋮⋮` handle (mouse).
- **Collapse or expand the whole tree** with the toolbar button, or via the *Collapse all* / *Expand all* commands. *Collapse to default depth* returns to the state a freshly-opened file has. Where you left the tree is remembered per file.
- **Jump to a path** with the *Go to path* command, then type any part of it.

### On mobile

Hover and drag-and-drop don't exist on touch, so the row actions are consolidated into a menu:

- **Long-press a tree row** to open its action menu: *Copy value · Copy path · Show as root* (objects and lists only) *· Rename key · Change type · Move up · Move down · Delete*.
- **Single-tap** a value to edit it; tap the chevron to collapse/expand.
- **Undo / Redo** buttons appear in the toolbar (no hardware <kbd>Cmd/Ctrl+Z</kbd> on touch).

---

## Command line

The plugin adds commands to Obsidian's command line interface (switch it on in Obsidian's general settings). The commands need Obsidian 1.12.2 or newer, and this plugin needs 1.16.2 anyway. They work against the running desktop app and answer in English. In a vault that is not the default vault they are reached only with `vault=<name>` as the **first** argument; without it the command line answers `Error: Command … not found`. The exit code of the command line is 0 even for an error and nothing goes to stderr: read `ok` in the `format=json` answer, or call through `obsidian-shell run`, which turns an error into exit code 20.

| Command | Parameters | What it does |
|---|---|---|
| `json-editor:status` | | Lists the commands, the settings, whether the plugin holds `.json` and `.jsonc`, and how many repair endpoints are listed (no address, no key) |
| `json-editor:check` | `path=` or `file=` | Reads: whether the file parses (with line and column if not), whether it is empty, whether its numbers would change on rewriting, whether it is too large for the tree |
| `json-editor:search` | `path=` or `file=`, `query=`, `limit=` (50, at most 1000) | Reads: the paths whose key or value matches; values are not listed |
| `json-editor:paths` | `path=` or `file=`, `limit=` (100, at most 5000) | Reads: the paths in the file, in document order |
| `json-editor:set-value` | `path=` or `file=`, `at=`, `value=`, `dry-run` | Writes: one text, number or true/false value |
| `json-editor:validate` | `path=` or `file=`, `target=` | Reads: checks a file against a JSON Schema (`target=`, else its companion schema file if schema validation is on in the settings) and lists the paths that fail |
| `json-editor:repair-file` | `path=` or `file=`, `dry-run` | Preview only: **sends a file that does not parse to the configured endpoint** and reports which lines the repair would change; nothing is written, applying stays in the app |

`path=` is an exact path from the vault root, `file=` is resolved like a wikilink (with the extension, such as `file=notes.jsonc`). Every command except `status` takes one `.json` or `.jsonc` file. `at=` is a path inside the file as `paths` and `search` write it (`name`, `tags[0]`, `["a key"]`). `value=` is JSON text, so a text needs its double quotes inside the shell quotes. Do not pass secrets on a command line; shells keep a history.

```text
$ obsidian vault=<vault> json-editor:search path=data/garden.json query=ro
2 matches for "ro" in data/garden.json.
name
tags[1]

$ obsidian vault=<vault> json-editor:check path=data/broken.json
data/broken.json is not valid JSON (line 1, column 12: Unexpected token 'P').
```

`set-value` does what the value editor of the tree does and no more: it replaces a text, number or true/false value with one of the same type. A dry run writes nothing (answers shortened to the fields that carry the result):

```text
$ obsidian vault=<vault> json-editor:set-value path=data/notes.jsonc at=title 'value="Red tulip, early"' dry-run format=json
{"ok":true,"effect":"none","dry_run":true,"planned":{"effect":"changed","paths":["data/notes.jsonc"]},"data":{"at":"title","type":"string", …}, …}

$ obsidian vault=<vault> json-editor:set-value path=data/notes.jsonc at=title 'value="Red tulip, early"' format=json
{"ok":true,"effect":"changed","paths":["data/notes.jsonc"],"data":{"at":"title","type":"string", …}, …}

$ obsidian vault=<vault> json-editor:set-value path=data/ids.json at=label 'value="b"' format=json
{"ok":false,"error":{"code":"refused","message":"data/ids.json holds numbers that would change on rewriting, so the tree shows it read-only","hint":"Edit it in Source mode in the app."}, …}
```

- **What is written:** a `.jsonc` file changes only at that value, comments stay. A `.json` file is written again with the indentation of the settings, exactly as after an edit in the tree. A command line edit is not on the undo stack of an open view.
- **What is refused:** a file that does not parse, a file that is not UTF-8 text, a file whose numbers would change on rewriting, a `null`, object or list at `at=`, and a value of another type. Changing types, adding, renaming, moving and deleting entries, and applying an LLM repair stay in the app.
- **What an answer contains:** `search` and `paths` list keys as part of the paths, and the parser position of `check` can name the one character it stopped at. `set-value` does not repeat the old value.

---

## Configuration

| Setting | Default | Effect |
|---|---|---|
| Default mode | `Tree` | Mode `.json` files open in (`Tree` / `Source`). |
| Indent | `Two spaces` | Serialization indent (`Two spaces` / `Four spaces` / `Tab`). |
| Tree marker style | `Modern (clean indent)` | Visual style of the tree connectors (`Modern (clean indent)` / `Classic (┐├┘)`). |
| Auto-collapse depth | `2` | Tree nodes deeper than this start collapsed. |
| Validate against JSON schema | `off` | When enabled, auto-loads a companion `*.schema.json` next to the open file and flags validation errors live. Off by default (auto-loading vault files is a trust decision). |
| Companion schema suffix | `.schema.json` | Suffix used to locate the sibling schema (`data.json` → `data.schema.json`). |
| Endpoints (with the LLM Endpoint Manager: Endpoint) | one local endpoint | Where the LLM repair sends its request (see [Repair with an LLM](#repair-with-an-llm)). API keys are kept in Obsidian's keychain, not in `data.json`. |
| Request | model defaults | Sampling values and thinking level of the repair request, per model family. |

Settings live under **Settings → Community plugins → JSON Editor**, in the sections **Editor**, **Schema** and **Connection**.

---

## Repair with an LLM

An invalid `` ```json `` or `` ```jsonc `` code block renders as an error card. That card has a **Repair** button in its title row; the command **Repair JSON in the current code block** does the same for the block under the cursor in the editor. In the file view, a `.json` or `.jsonc` file that does not parse shows the same **Repair** button in its error banner; applying writes into the file as one edit that undo takes back.

1. The block's text and the parser's error message are sent to a language model, with the instruction to change as little as possible and answer with the document only. A text of more than 200 lines goes only in part: the 20 lines before and after the first error. The model answers with just those lines, the plugin puts them back and checks the whole document; if that does not fix it, the window grows (at most three windows), and in the end the whole text is sent as before. When the parser names no spot for its error (a trailing comma before `]`, for example), the whole text is sent right away.
2. The answer is checked with the same parser that rejected the block. Only a valid answer can be applied; an invalid one shows its reason instead.
3. A modal shows the document once, word by word: what the repair removes is struck through, what it adds is underlined (a line above says so; the marks do not depend on red and green). **Apply** replaces only the content of that one code block (the rest of the note stays byte-identical), **Try again** asks the model again, **Discard** writes nothing. The model gets a placeholder instead of a password or key the plugin recognizes; if its answer drops or rewrites that placeholder, the repair is refused and the dialog says so. If the answer drops or changes more lines of the document than the repair needs, it is not applied: the dialog shows the comparison and offers **Copy answer** and **Apply anyway** (only **Copy answer** if a password or key would be lost). If the note or file cannot be written, the dialog names the reason and *Apply* stays available.

<img src="https://raw.githubusercontent.com/johannes-kaindl/json-editor/main/docs/images/repair-modal.png" width="820" alt="The repair dialog: the parser error on top, the repaired document once in one column with the word None struck through and null underlined in the signedBy entry, a line above explaining the marks, and Discard, Try again and Apply at the bottom.">

<sub>One column on purpose, so it fits a phone; nothing is written until you press <em>Apply</em>.</sub>

If the code block (in the file view: the file) changed before you press *Apply*, or its place in the note is no longer certain, nothing is written and the modal says so.

**Endpoint.** Under *Settings → JSON Editor → Connection*. With the *LLM Endpoint Manager* plugin installed, the endpoint, its API key and the model come from there; without it you list your own OpenAI-compatible endpoints (LM Studio, Ollama, a hosted provider). With the manager, Claude (native Messages API) works as an endpoint too; the plugin then sends the block to Anthropic, so it leaves your machine. If the endpoint you chose there is switched off, deleted or has no key, nothing is sent and the repair window says why; only *automatic* takes the first reachable one. Nothing is sent either while the manager is turned on but cannot read its own settings file. The *Request* section shows the model family and backend the plugin recognised, the exact values sent in the last request and any deviation in the answer; every value can be overridden per model family. The repair uses the *structured* profile (low temperature, thinking off); Claude takes no temperature, and "off" there means the lowest thinking effort. The request waits up to 15 minutes for the answer; there is no timeout setting. Secrets in a known form (such as common API key formats, `Bearer` tokens, private-key blocks, and values in fields named like a password, token, secret or API key) are replaced by placeholders before the request leaves your machine and put back into the proposal you see. Anything else is sent as it stands, so check the block first if the endpoint is not your own machine.

No note or file content is sent until you press *Repair* or run `json-editor:repair-file` on the command line — nothing is ever uploaded in the background. The only earlier requests are the model list checks of your configured endpoints at Obsidian start and in the settings tab.

---

## How it works

**Two layers.** The code lives as an app in [obsidian-kit](https://git.jkaindl.de/jkaindl/obsidian-kit) (`src/apps/json-editor/`, vendored here): the rendering and editing logic is plain TypeScript with no Obsidian imports (`core/`); a thin adapter (`obsidian/`) binds it to the Obsidian API. That boundary is why the core is unit-testable in isolation — and why the same tree renderer serves both the file view and the code blocks in your notes.

**Opening a file.** The text is parsed into a plain JavaScript value and rendered as a DOM tree — no virtual DOM, no framework. Before that, two guards run: a render budget (very large files open in source mode with a *Load tree anyway* banner) and a lossy-number scan (a file with integers beyond 2^53 opens read-only, so an edit cannot silently corrupt 64-bit IDs).

**Editing.** Every structural operation — edit a value, add, delete, rename, change type, reorder — is a pure, immutable function on the parsed value. Which route the result takes back to disk depends on the file type:

- **`.json`** — the edited value is re-serialized with your indent setting. Clean and total, but it rewrites the whole document (see the object-key-order caveat below).
- **`.jsonc`** — re-serializing would throw your comments away, so nothing is re-serialized. The edit is translated into a **targeted text edit on the source** via [`jsonc-parser`](https://github.com/microsoft/node-jsonc-parser), leaving every byte you didn't touch alone. Comments and formatting survive; an unedited open→save is byte-identical.

**Undo.** Both modes push the pre-edit *text* onto one shared 100-deep stack, so undo works across a mode switch: edit in the tree, switch to source, and `Cmd/Ctrl+Z` still steps back through what you did.

**Schema validation** (off by default) looks for a sibling `data.schema.json` next to `data.json` and validates with the eval-free `@cfworker/json-schema` — a tree-walking validator, no `new Function`, no `eval`. It is opt-in because auto-loading a schema file from a shared vault is a trust decision, and a hostile regex inside one is a denial-of-service vector; pattern and size guards cover the rest.

---

## Known conflicts / Compatibility

This plugin registers itself as the editor for the `.json` file extension. Obsidian allows only **one** plugin to own a given extension, so installing it alongside another plugin that also claims `.json` will conflict. Known examples: **JSON Viewer** (read-only viewer), **JSON Collapsible**, and **Data Files Editor**.

**What happens on conflict (since 1.5.0):** whichever plugin loads second fails to claim the extension. Rather than crashing, JSON Editor catches the error and shows a notice: *"JSON editor: another plugin already handles .json — file view disabled, code-block rendering still active."* The dedicated `.json` **file view is disabled**, but everything else keeps working: settings, the toggle / undo / redo / search commands, and `` ```json `` **code-block rendering inside Markdown notes**.

**To use JSON Editor as your `.json` editor:** disable the other `.json` plugin and reload Obsidian. Load order is not user-controllable, so two `.json` editors enabled at once is unsupported by design.

**Tree-edit limitation — object key order:** a tree edit re-serializes the whole document, and JavaScript reorders integer-like object keys (e.g. `"10"` before `"2"`). So editing an object whose keys are numeric strings may reorder them on save. Files with **big integers** (> 2^53) are already protected — they open read-only (edit them in source mode). For numeric-string *keys* where order matters, prefer source mode.

---

## Development

```bash
npm install                                # use --legacy-peer-deps if needed; .npmrc handles it
npm test                                   # shell tests (wiring, stylesheet, smoke doc)
npm run styles                             # regenerate styles.css after re-vendoring
npm run dev                                # esbuild watch mode
npm run build                              # production build (tsc-check + esbuild)
npm run lint                               # eslint incl. eslint-plugin-obsidianmd (store scanner mirror)
npm run lint:biome                         # Biome (format + general lint)
npm run gate                               # typecheck + tests + both linters + build
npx vitest                                 # watch mode
```

The codebase is strict TDD — every change to the app is backed by a failing test first, in obsidian-kit. See [`CONTRIBUTING.md`](https://github.com/johannes-kaindl/json-editor/blob/main/CONTRIBUTING.md) for the workflow.

---

## Project layout

The plugin code lives in [obsidian-kit](https://git.jkaindl.de/jkaindl/obsidian-kit) under `src/apps/json-editor/`; this repository holds the entry point, a vendored copy of that code and the release files.

```
json-editor/
├── src/
│   ├── main.ts                plugin entry — mounts the app
│   └── vendor/                vendored from obsidian-kit and code-kit, never edited by hand
├── tests/                     tests of the shell; the app's tests live in obsidian-kit
├── scripts/                   release, GUI smoke test, README screenshots
├── styles.css                 generated from the app's styles (`npm run styles`)
├── manifest.json              Obsidian plugin manifest
├── CHANGELOG.md               release notes
└── SECURITY.md                security-reporting policy
```

**TypeScript configs:** `tsconfig.json` (IDE and the community-portal lint scan), `tsconfig.build.json` (production type check), `tsconfig.test.json` (tests).

---

## Documentation

- [Documentation index](https://github.com/johannes-kaindl/json-editor/blob/main/docs/README.md) — the guides, organised after Diátaxis.
- [Getting started](https://github.com/johannes-kaindl/json-editor/blob/main/docs/getting-started.md) — from the install to your first edited file.
- [Troubleshooting](https://github.com/johannes-kaindl/json-editor/blob/main/docs/troubleshooting.md) — the exact message you see, what it means, what to do.
- [`README.de.md`](https://github.com/johannes-kaindl/json-editor/blob/main/README.de.md) — German version of this file (the English README is authoritative).
- [`CHANGELOG.md`](https://github.com/johannes-kaindl/json-editor/blob/main/CHANGELOG.md) — per-release notes (Keep-A-Changelog format).
- [`CONTRIBUTING.md`](https://github.com/johannes-kaindl/json-editor/blob/main/CONTRIBUTING.md) — bug reports, pull requests, commit conventions, TDD workflow.
- [`SECURITY.md`](https://github.com/johannes-kaindl/json-editor/blob/main/SECURITY.md) — how to report a security issue.

---

## Hosting

The canonical repository is on Forgejo; GitHub carries the releases the Community plugins browser installs from.

| Remote | URL | Role |
|---|---|---|
| Forgejo | <https://git.jkaindl.de/jkaindl/json-editor> | **Canonical** — source development |
| GitHub | <https://github.com/johannes-kaindl/json-editor> | Releases (Community plugins browser), issues and pull requests, mirror of the released state |

Please report bugs and ask questions on [GitHub](https://github.com/johannes-kaindl/json-editor/issues); releases are published from the Forgejo repository to both.

---

## Contributing

Bug reports and pull requests are welcome on [GitHub](https://github.com/johannes-kaindl/json-editor/issues). For larger changes, please open an issue first to discuss the approach. See [`CONTRIBUTING.md`](https://github.com/johannes-kaindl/json-editor/blob/main/CONTRIBUTING.md) for the full workflow — commit conventions, branch naming, TDD requirements, and review notes.

---

## Project status

Actively maintained by a single maintainer ([@jkaindl](https://git.jkaindl.de/jkaindl) / [@johannes-kaindl](https://github.com/johannes-kaindl)). Built for personal use, released because it might be useful to others.

Listed in the Obsidian Community plugins browser (since 12 July 2026; the listing was interrupted in September 2026 and is live again — see [Install](#install)). Its review is an automated check; no Obsidian staff review is implied.

**Shipped** (see [`CHANGELOG.md`](https://github.com/johannes-kaindl/json-editor/blob/main/CHANGELOG.md)): structural tree editing & undo/redo (1.0.0), drag-and-drop reorder + type-switching (1.1.0), unified cross-mode undo/redo (1.2.0), JSON Schema validation (1.3.0, opt-in since 1.5.0), data-integrity & crash hardening (1.5.0), guideline alignment + large-file guard + source-mode search (1.6.0), submission-prep + plugin rename to `json-editor` (1.7.0), mobile interaction model + toolbar polish (1.8.0), pop-out window correctness + community-review cleanup (1.8.1–1.8.2), eval-free schema validation with a ~52% smaller bundle (1.9.0), `.jsonc` support with comment-preserving tree editing (1.10.0–1.10.1), tree-rendering polish (1.10.2), storefront description (1.10.3), tree navigation & comfort — collapse-all, remembered collapse state, match-to-match search, go-to-path, shortened long values (1.11.0), portal-review hygiene: zero reviewer warnings, declarative settings (1.11.1).

**Roadmap (rough, 2.x idea):** schema-aware autocompletion, with key and enum suggestions when a companion schema is loaded.

---

## License

- **Open source (default):** GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later) — see [LICENSE](https://github.com/johannes-kaindl/json-editor/blob/main/LICENSE). This applies to everyone by default.
- **Commercial license (on request):** If the AGPL's copyleft does not fit your use case — for example a **proprietary/closed-source product or an Apple App Store build** (App Store terms are incompatible with the AGPL) — a separate commercial license is available. See [`LICENSING.md`](https://github.com/johannes-kaindl/json-editor/blob/main/LICENSING.md).
- **Contributing:** external contributions are accepted under the [Contributor License Agreement](https://github.com/johannes-kaindl/json-editor/blob/main/CLA.md), which keeps the dual-licensing model possible.
- **Documentation/text:** Creative Commons Attribution-ShareAlike 4.0 (CC BY-SA 4.0) — see [`LICENSE-DOCS`](https://github.com/johannes-kaindl/json-editor/blob/main/LICENSE-DOCS).

**Dependency licenses (bundled in `main.js`):** This plugin statically bundles [@cfworker/json-schema](https://github.com/cfworker/cfworker) (MIT) for JSON Schema validation and [jsonc-parser](https://github.com/microsoft/node-jsonc-parser) (MIT) for comment-preserving `.jsonc` editing, plus the source-mode JSON grammar [@codemirror/lang-json](https://github.com/codemirror/lang-json) (MIT) and [@lezer/json](https://github.com/lezer-parser/json) (MIT). All are AGPL-3.0-compatible. Full license texts and copyright notices are in [`THIRD-PARTY-NOTICES.md`](https://github.com/johannes-kaindl/json-editor/blob/main/THIRD-PARTY-NOTICES.md). The remaining `@codemirror/*` and `@lezer/{common,highlight,lr}` packages, and the Obsidian plugin API, are **not bundled** — they are provided by Obsidian at runtime (marked `external` in `esbuild.config.mjs`).

---

Copyright © 2026 Johannes Kaindl. Code: AGPL-3.0-or-later · Docs: CC BY-SA 4.0.
