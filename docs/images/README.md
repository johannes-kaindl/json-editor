# README images — capture contract

These images are documentation assets. The release ships only `main.js`, `manifest.json` and `styles.css`, so nothing here reaches anyone who installs the plugin.

They are **not** taken by hand: `npm run shots` drives a running Obsidian over the Chrome DevTools Protocol, sets up each state, captures it and writes the files below. The recipe lives in [`scripts/shots.ts`](../../scripts/shots.ts), the demo vault in [`fixture/`](fixture/). Anything a reader can see in a picture goes around the world with the repo — the fixture therefore uses invented, generic, English sample data.

## Files

| File | Class | Referenced by | Must show |
|---|---|---|---|
| `hero-clip.webp` | hero-video | `README.md`, `README.de.md` (top) | The README clip from clipwerk (`plugins/json-editor`, built with `bin/plugin-stueck json-editor`), from the recording `jsonc-baum/` (§ Store listing): source, click **Tree**, click the value of `outDir`, type `./build`, Enter. Each action is announced next to its spot before it happens, the rest of the window is dimmed. 12 s, 1280 px wide, animated WebP (loop). Not taken by `npm run shots`. |
| `tree-view.png` | feature | both READMEs | Tree close up: nested object and array blocks, one row hovered so its actions are visible (rename ✎, delete ✕, type switch T, drag handle ⋮⋮), the breadcrumb showing the active path. |
| `source-view.png` | feature | both READMEs | `tsconfig.jsonc` in source mode: CodeMirror with its frame and line numbers, the text in one colour, **the comments visible** (this is what the JSONC path is about), and the mode pills show Source is active. |
| `search.png` | feature | both READMEs | Search active with a live match count, matching rows highlighted, non-matching ones filtered away. |
| `schema-validation.png` | feature | both READMEs | Opt-in companion-schema validation on `deploy.json`: the banner with 3 schema errors above the tree and the offending rows marked inline (`replicas: 12` exceeds the maximum of 8, `timeoutMs: 500` is below the minimum of 1000). The third error is `owner`, which is required and missing and has no row. |
| `codeblock-in-note.png` | feature | both READMEs | A ```` ```json ```` fence inside a Markdown note, rendered read-only as a collapsible tree in reading view — with the note's prose around it, so it is clear this happens *inside* a note. |
| `repair-modal.png` | feature | both READMEs | The LLM repair dialog on a note with one broken block (a Python `None` where JSON wants `null`, in the `signedBy` entry): the parser error on top, the document once as a word-level redline in one column (`None` struck through, `null` underlined, with the legend line above), **Apply** enabled. The proposal comes from a fake endpoint (`node:http`, free port, fixed answer), so the UI is real and no model is loaded. |
| `settings.png` | detail | both READMEs | The plugin's settings tab in full: the help row, then the sections Editor, Schema and Connection with one local endpoint. Embedded as a 380 px preview linked to the full-size file — a settings page is legitimately tall. |

Classes, display widths, size budgets and the embedding form come from the workspace image standard (`_docs/readme/readme-spec.json`); `npm run shots:check` enforces them.

## What the run needs

- A **built** plugin (`npm run build`) — `npm run shots` captures what is installed in the vault, not what is in the working tree. `--deploy` copies the current build in and reloads the plugin; without it you may be photographing the previous version, and nothing in the log would say so.
- `STAGING_VAULTS_DIR` pointing at a directory for recording vaults, and a one-off `npm run shots -- --setup` to build this repo's vault from `fixture/`.
- Obsidian running with `--remote-debugging-port=9222`, that vault open and trusted, and the interface language set to **English** (the driver checks and refuses otherwise).
- ⚠️ **Before restarting Obsidian, check who else is attached:** `lsof -nP -iTCP:9222 -sTCP:LISTEN`. Obsidian is single-instance, so a quit hits whichever session is using it and destroys that state — while your own run still comes out cleanly green. This recipe does need the fresh start (one picture per start), so co-using is not an option: if the port is taken, ask first, then quit.

No servers, no accounts, no network: everything in these pictures is local files.

## Not photographed, on purpose

- **Drag-and-drop reordering.** HTML5 drag events cannot be reproduced honestly over CDP — a picture of it would be staged. `Alt`+`↑`/`↓` does the same thing and is documented in the README text.
- **The mobile long-press menu.** It needs a real phone, not a debug port.
- **Undo across a mode switch.** A still frame cannot show a sequence, and the one thing that would carry it — a GIF — is the single format in this workspace with a known budget trap. The README says it in one sentence instead.

## Store listing

The pictures for the Obsidian store and the README clip are composed in clipwerk from recordings of this repo, made by `scripts/listing.ts` (`npm run listing`). It shares the recipes with `shots.ts` through `scripts/motive.ts` and never touches the images above. The output (`out/listing/`) is not tracked; next to each picture lies a JSON file with its size, the font size of the main spot, commit, versions and date.

State: default theme in dark, no sidebars, no ribbon, no status bar. Desktop at normal zoom with four image pixels per CSS pixel, because the tree font has only 13 px (the sequence uses 150 % zoom and three); phone in Obsidian's mobile emulation, 440 × 956 (iPhone Pro Max), four image pixels per CSS pixel. The emulation is not the device: layout and colours were compared with a real iPhone on 2026-12-22. Up to 1.29.0 the toolbar wrapped in the emulation at 402 × 874; since 1.29.1 it fits on one line even at 390 (336 of 350 points).

The still pictures use shorter versions of some notes, `fixture/listing/`: at a readable size a store picture holds about 20 characters per line. The driver writes them into the staging vault and puts the originals back at the end; the sequence and the README images use the originals.

| Recording | Must show |
|---|---|
| `ergebnis` | `trailhead.json` as a tree. |
| `vorher`, `nachher` | `tsconfig.jsonc` as raw text and as a tree. |
| `bedienung` | The row `version` hovered, its buttons visible, its value open for editing with `2.5.0` typed (never saved). On the phone: the menu after a long press on the same row, because there are no buttons per row. |
| `suche` | The search for `units`, on the phone for `distanceKm`. |
| `schema` | `deploy.json` with the validation message. |
| `codeblock` | The JSON block inside the note **Release notes**. |
| `kommentare` | The comments of `tsconfig.jsonc` in source mode. |
| `<name>-mobil` | The same on the phone, whole screen. |
| `jsonc-baum/` | Sequence: source, click **Tree**, click the value `"./dist"`, type `./build`, Enter, click **Source**. The run fails without a result unless the file then contains `"./build"` and all three comments; the fixture is restored afterwards. |

```bash
npm run build && npm run shots -- --setup
npm run listing -- --port <port>                    # everything; --only ergebnis,ergebnis-mobil,jsonc-baum for a selection
```
