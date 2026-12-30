# Changelog

All notable changes to **JSON Editor** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Versions follow Obsidian's plugin convention of no `v` prefix on git tags (e.g. `0.1.1`, not `v0.1.1`).

## [Unreleased]

## [1.31.0] — 2026-12-30

### Added

- A repair answer that drops or changes more lines than the repair needs is shown as a comparison, with **Copy answer** and **Apply anyway**. If a password or key would be lost, it can only be copied.

### Changed

- An API key belongs to the server it was entered for. Endpoints that are already set up keep working. If the address of an entry changes to another server, also through another device, the row names the server of the key and offers **Use it here too**.
- With an LLM Endpoint Manager that has model profiles, the repair request uses the values of the model's profile where this plugin sets none of its own.
- The repair sends a placeholder for values in fields named like a password, token, secret or API key.
- Docs: bugs and questions go to GitHub issues, named the same way in the README, its German version and CONTRIBUTING.

### Fixed

- Undo takes back only your own change. If a sync or another program changed the open file in between, undo used to remove that change as well and save the result.
- `Cmd/Ctrl+Z` and `Cmd/Ctrl+Shift+Z` work in the source text.
- The repair refuses an answer that changes a password or key of the document. Writing the same value differently is accepted, for example a key block with real line breaks inside a string.
- In an embedded section (`![[Note#Section]]`) the repair changes the block that is shown, and nothing when that section stands in the note twice.
- If a repair cannot be written, the dialog says why, keeps the comparison and lets you try again.
- The banner about invalid JSON follows the language of the plugin.
- A repaired code block only brings in text: where the model adds something another plugin would run, it is written so that it stays text.
- Pointing at a deeply nested row shows only the buttons of that row. Before, the buttons of all its parents appeared as well and covered each other.
- The comma follows a short text directly, and in a narrow leaf fewer rows reach past the edge.
- A stored setting that is not one of the allowed values falls back to the default.
- Rare losses of settings: a damaged `data.json` arriving from another device on a device that has none yet is no longer overwritten by your next change, and changes are still saved when the start of the plugin failed after reading its settings.

## [1.30.4] — 2026-12-25

### Changed

- If `data.json` is there but cannot be read (damaged or half synced), the plugin does not start. Until now it started with default settings. The file stays as it is. A notice names it and offers “Start over with default settings”, which keeps the damaged file under another name. As soon as a readable version arrives, for example from Obsidian Sync, the plugin starts by itself.

### Fixed

- A file that is not stored as UTF-8 text, for example in Latin-1, is shown but no longer changed, and a notice says so. Until now one typed character was enough to replace its umlauts and other special characters for good. The command line refuses such a file, too.
- If a note contains the same JSON block twice, a repair changes the block you opened, or nothing. Until now the change could go into the other one.
- If Obsidian saves an open note at the moment the plugin writes into it, for example because you switch to another note, a repaired block is no longer lost. Until now it could be missing from the note although it had been reported as done.
- Repairing a block beside a numbered list no longer changes the numbers of your own lines. Until now `24. December` could become `6. December`.
- A change by the command line, in the source view or by undo no longer overwrites a version of the file that another program has just written in another encoding.
- While the LLM Endpoint Manager is turned on but cannot read its settings, nothing is sent to an older address stored in this plugin.
- A model server that accepts the connection but never answers no longer holds up the first request for minutes.
- If a settings change cannot be saved, for example on a full disk, a notice says so. Until now it was lost without a message when Obsidian closed.
- Command line: a control character in an answer can no longer clear the terminal or cover earlier lines.

### Known limits

- **Check passwords and keys before you press Apply.** The model gets a placeholder instead of a password or key the plugin recognizes. If its answer drops or rewrites the placeholder, the proposal no longer holds your value. The dialog marks the change: close it or press Try again.

## [1.30.3] — 2026-12-25

### Changed

- No change to the plugin itself: `main.js` is identical to 1.30.2. The list of build dependencies was renewed, so that building the plugin from source also works without a special npm setting.

## [1.30.2] — 2026-12-25

### Fixed

- After you open the search in source mode with Ctrl/Cmd+F, what you type goes into the search field. Before, the focus went back to the text, so the search word ended up in the file.
- In dark mode, the text cursor and the search bar of the source editor now follow the theme. Before, the cursor was black on a dark background and the search bar was white. Line numbers and highlighted matches are easier to read in both modes.
- If the plugin's `data.json` is damaged or half written when Obsidian starts, the plugin no longer replaces it with default settings on its own when you close or switch a JSON file. Changing a setting still replaces it, so restore the file first.

## [1.30.1] — 2026-12-24

### Fixed

- Saving keeps a file’s byte order mark, and CRLF line endings when you edit the source text.
- Text typed while another file is still loading is never written into that file, and each file keeps its own collapsed parts.

### Security

- Requests to a model server no longer follow a redirect to another address. Before, your text and the API key could be sent on to that address. A server entered as `http://` that redirects to `https://` is now refused: enter the `https://` address.
- On phones and tablets, a server that needs an API key must now allow CORS. Without a key nothing changes there.

## [1.30.0] — 2026-12-24

### Added

- Command line actions `json-editor:validate` (check a JSON file against a JSON Schema) and `json-editor:repair-file` (preview of a model repair; applying it is only possible in the app).

### Fixed

- Row buttons stay reachable in a narrow panel.

## [1.29.2] — 2026-12-23

### Changed

- Requires Obsidian 1.16.2 or later.

### Fixed

- Docs: the README now says that configured LLM endpoints are asked for their model list at Obsidian start and in the settings tab; no note content is sent before you press Repair.

## [1.29.1] — 2026-12-23

### Fixed

- Repair with an LLM: when the endpoint you chose is switched off, deleted or has no key, the block no longer goes to another endpoint. Nothing is sent and the repair window says why.
- The view stays where it is when you confirm a value with Enter; before, it could scroll and push the toolbar out of sight.
- On phones the toolbar fits on one line again; the buttons keep their size.

## [1.29.0] — 2026-12-22

### Changed

- On phones the search bar now sits behind a magnifier button to save screen space.

### Fixed

- "Repair code block" is also available while a sidebar view of the plugin has focus.

## [1.28.3] — 2026-12-15

### Security

- A JSON schema can no longer slip an unsafe regular expression past the guard (a `pattern` written as an array and reached through `$ref`).

### Fixed

- Deleting the last entry of a list in a `.jsonc` file could corrupt the remaining values (`[1, 2]` became `[12]`).
- A model repair that was cut off, or that loses more than a few lines of the document, is no longer applied. Smaller losses can still pass, so check the diff preview before applying.
- Schema validation no longer treats `{}` as equal to `[]`.

### Changed

- Schema validation has size and time limits; when one is hit, it reports a single error for the whole document. `multipleOf` now compares exact decimals.

## [1.28.2] — 2026-12-13

### Changed

- The copy button uses Obsidian's icon.

## [1.28.1] — 2026-12-13

### Security

- A plaintext API key that is still stored in the settings file now moves to the keychain when the plugin loads, also when LLM Endpoint Manager is installed.

### Fixed

- Searching Obsidian's settings works again while JSON Editor is enabled. A settings row without a name stopped the search with an error, for all plugins.

## [1.28.0] — 2026-12-06

### Changed

- The settings page is now an overview with sections (Editor, Schema, Connection) and a help line on top. Stored values keep working; no keys change.

## [1.27.1] — 2026-12-05

### Fixed

- A repair answer that would close the code block is no longer written, neither by the button on a broken block nor by the command. Versions 1.13.0 to 1.27.0 wrote such an answer, so a manipulated model answer could place text and remote images outside the block. No data was lost.
- Tab-indented JSONC keeps tabs when you edit a value, and a header comment no longer counts as one-space indentation.

### Changed

- The whole code of the plugin now lives in the shared library obsidian-kit (`src/apps/json-editor/`) and is vendored into this repository; the plugin itself only mounts it. `styles.css` is generated from the library (`npm run styles`). No visible change is intended. Kit pins move to obsidian-kit 0.132.0 and code-kit 0.112.0.

## [1.27.0] — 2026-12-05

### Added

- **Commands at the Obsidian command line** (`json-editor:status`, `check`, `search`, `paths`, `set-value`). `check`, `search` and `paths` read one `.json` or `.jsonc` file; `set-value` changes one text, number or true/false value, keeps its type as the value editor of the tree does, and has a dry run. See "Command line" in the README.

### Changed

- Kit pins move to obsidian-kit 0.126.0 and code-kit 0.105.0. The language-model block on the settings tab now keeps the same inner spacing and divider line as the rows next to it. The tree and the command line share the choice of parser, the read-only rule for numbers that would change, and the value edit (`core/document.ts`).

## [1.26.0] — 2026-12-02

### Changed

- **Obsidian 1.15.1 or newer is now required.**
- Kit pins move to obsidian-kit 0.116.0 and code-kit 0.97.0. An embedded `.json` file is resolved by the kit's link resolver, the same way Obsidian resolves the link; the collapse state of the tree is saved through the kit's debounce. No visible change.

### Fixed

- A broken entry in the saved endpoint list of the LLM repair is now dropped and counted in the notice about discarded settings, instead of disappearing silently.

## [1.25.1] — 2026-11-25

### Security
- **A secret glued to a word is now redacted before a repair request is sent** (shared library code-kit 0.87.0): `key_sk-proj-…`, `my_AKIA…` and `x_Bearer …` stayed in clear text before, and an IBAN behind `_` was not read as an IBAN.

### Fixed
- **An unclosed code fence inside a list item ends with its list item, as in Obsidian** (code-kit 0.88.0): before, it ran on to the end of the note, so a JSON block further down could be read as part of it.

## [1.25.0] — 2026-11-19

### Changed
- A schema `pattern` is now checked with the shared guard of the kit (`assessRegexRisk`). It still refuses every nested repetition such as `(a+)+`, and it additionally refuses the same item twice in a row with open repetitions (`a*a*`), which is slow on long text. A group followed by a space and then `+` (`(a+) +`) is no longer taken for a nested repetition, because the `+` applies to the space.
- Codeblocks that start inside a list item (`- ```json`) are no longer offered for repair; the repair would not find their text again.

## [1.24.1] — 2026-11-19

### Fixed
- **A schema with a long `pattern` of nested brackets no longer freezes Obsidian while it is checked.** The guard against catastrophic regexes was itself slow on such a text (2 000 repetitions of `(+` took 7 s); it now reads the pattern in one pass and reports the same patterns as unsafe as before.
- **A path text with an unclosed `[` no longer loops forever, and a long reply from the model that ends in blanks is trimmed in linear time.**

## [1.24.0] — 2026-11-15

### Changed
- **Error messages of the editing core and the schema compiler now follow Obsidian's language.** "Key cannot be empty", "Parent is not an array", "Cannot delete root", a key that already exists, the too-large-number notice and the schema banner's own findings (too large, not JSON, unsafe pattern, not draft-07) appear in German with a German interface. The validator library's own messages for a value that breaks the schema stay English (technical text from the library).
- **The repair dialog shows the change in one column, word by word, instead of two side-by-side columns.** On a phone each of the two columns was about 160 px wide, so the line with the missing comma was cut off. Now the whole text stands once: what the repair removes is struck through, what it adds is underlined (and a line above says so), so the marks do not depend on red and green. Measured on an iPhone at 402 px width: the dialog is 370 px wide, the change column 320 px, nothing overflows, and removed and added words differ by strikethrough and underline, not only by colour.
- **Less CSS: the unused styles of the model row and the thinking level are removed.**
- **Error messages come from the shared building block `coded-error` (code-kit 0.74.0); when a translation is missing, the English message stands instead of an internal key.**
- **The *Repair broken block at cursor* command finds its block with the shared fence scanner (code-kit `fences`, CommonMark).** Three behaviours differ from before: a `json` fence nested inside another fence (a `md` example, say) is that fence's content and no longer a block of its own; a fence line indented four or more columns is code, not a fence (before, any indent counted, and the repair then wrote the block back un-indented); and the language is the first word of the info string, so a fence opened as `json title="x"` is a `json` block like Obsidian itself reads it.

## [1.23.0] — 2026-11-12

### Changed
- **The whole interface is now available in German, not only the repair and the command names:** tree rows and their menus, search bar, breadcrumb, banners, empty-file page, code-block cards, tooltips and the settings tab follow Obsidian's language (English stays the fallback). Error messages of the editing core (for example "Key cannot be empty") and the schema validator's own messages stay English.
- **Repairing a broken code block from its rendered error bar now goes through the open editor when the note is in editing mode, so Ctrl/Cmd+Z takes the repair back; a note with Windows line endings keeps them.** The write also checks that the fence still opens a `json` or `jsonc` block before it replaces anything (kit `block-writer`).

## [1.22.2] — 2026-11-10

### Fixed
- **On a phone the ⤢ (*Show as root*) button no longer drops into a second row under the breadcrumb.** With 1.22.1's 44 px tap targets, root, … and three segments no longer fitted one row on an iPhone whose theme font is wider than the default (the breadcrumb grew from 44 to 92 px and the toolbar from 185 to 233 px). A folded path now always stays in one row: root, the … fold and the ⤢ button keep their size, the segments in between shrink with an ellipsis down to 44 px wide, so every tap target stays 44 px. Unfolding the path with … still wraps over several rows.

## [1.22.1] — 2026-11-10

### Fixed
- **On a phone the breadcrumb's … segment is now easy to hit.** The fold in a long path was only as wide as its three dots, about 20 px; every breadcrumb segment, *root* and short keys included, is now at least 44 px wide, as tall as it already was.
- **On a phone the ⤢ (*Show as root*) button at the end of the breadcrumb is now easy to hit.** It was about 21 px wide; it is now 44 px wide and tall, like the segments.

## [1.22.0] — 2026-11-09

### Fixed
- **On a phone the toolbar no longer squeezes the breadcrumb and the search field to 14 px.** The toolbar wraps: the buttons keep one row, the breadcrumb and the search field get a row each. A long path folds in the middle (root › … › last three segments); the … shows the full path. This also tidies the breadcrumb on desktop, where a 14-level path used to wrap onto three lines. "root" always stays reachable.
- **On a phone nested levels cost about 16 px instead of about 100 px.** The children of a branch now sit on their own line instead of beside the key, so a branch seven levels deep fits without sideways scrolling. Desktop is unchanged.
- **A long string in a deeply nested file no longer wraps into a column of single characters.** A nested block sits beside its key, so every level costs the key's width plus its indent; four levels down, a 90-character API key kept 38 px. Strings now keep at least 32 characters of width and the view scrolls sideways when a deep tree needs more room, instead of clipping; the toolbar stays in place while it does.

### Changed
- **The collapse button in the toolbar now keeps the first level visible.** It used to close every block including the root, so you had to expand again just to see which keys a file has. Now the root stays open and everything below it closes; the second click opens everything. The *Collapse all* command still closes the root too.

### Added
- **Show a branch as the root.** A deeply nested file goes wide: every level costs its key's width plus an indent. Hover a container row and press the new ⤢ button (on a phone: long-press the row, *Show as root*) to see only that branch, with its own indent starting from zero. In the breadcrumb, the focused branch is underlined, the segments above it lead back out one step at a time, and *root* returns to the whole file; a ⤢ button at the end of the breadcrumb focuses the location you are on. Editing, search and the collapse button work inside the branch. The collapse state remembered for the file is not touched while a branch is focused and comes back when you leave it.

## [1.21.0] — 2026-11-01

### Changed
- **The command palette now shows German names in a German Obsidian.** All nine commands take their names from the plugin's language files (UI-STANDARD §11): *Focus search* is *Suche fokussieren*, *Undo edit* *Bearbeitung rückgängig machen*, *Redo edit* *Bearbeitung wiederholen*, *Toggle tree/source view* *Baum- und Quellansicht umschalten*, *Collapse all* *Alles einklappen*, *Expand all* *Alles ausklappen*, *Collapse to default depth* *Auf Standardtiefe einklappen* and *Go to path* *Zu Pfad springen*. The English names are unchanged. Hotkeys you bound stay, because they hang on the command id, which did not change.

## [1.20.1] — 2026-10-25

### Fixed
- **The settings tab is rebuilt every time it is opened, not only the first time.** Closing the tab removed the kit's open-refresh hook, so from the second opening on "Last request" and the deviations showed the state of the first one (measured: one rebuild for four openings; now one per opening). The hook is removed when the plugin unloads.
- **A secret that is already escaped in the file comes back unchanged after the LLM repair.** A PEM key written in a JSON string (line breaks as backslash and `n`) used to return from the repair with a doubled backslash: still valid JSON, but a different key. The restore of masked values (kit `restoreContent: "json"`) now puts such a value back byte for byte.

### Changed
- Kit pin `obsidian-kit` 0.69.1 → 0.70.0 and `code-kit` 0.37.0 → 0.37.5. Besides the fix above nothing looks different: the new link guard, the chat window options and the Claude context limit are not used by this plugin.

## [1.20.0] — 2026-10-25

### Fixed
- **Repairing a big file no longer fails because the answer does not fit.** Above about 32,000 characters the whole document no longer fitted into the answer budget, the answer broke off and the repair failed. A long file now goes in part (see below), so the budget is no longer the limit as long as the parser names the spot of its error.

### Changed
- **The LLM repair of a long file sends only the lines around the error.** A text of more than 200 lines no longer goes to the model as a whole: it gets the 20 lines before and after the first parser error and answers with just those lines; the plugin puts them back and checks the whole document before it shows the proposal. Everything outside the window stays byte-identical (also in files with Windows line endings), and the dialog still shows the whole file with the repair in place. If the window does not fix it, the next one is twice as big (at most three windows), and in the end the whole text is sent as before, so a repair costs at most four requests. When the parser names no spot for its error (a trailing comma before `]` or a missing value, for example), the whole text is sent right away, as before. Fewer tokens, less rewriting of lines nobody asked to touch. The README and SECURITY.md now say that a long file goes in part.
- Kit pin `code-kit` 0.36.0 → 0.37.0. Nothing looks different: the new Anthropic branch of the model-context module is an option this plugin does not set, and the link-guard and index-guard additions are not vendored here. Three small modules are new (`json-error-position`, `text-window`, `llm-answer`); the repair uses them (see below).

## [1.19.0] — 2026-10-24

### Added
- **Claude can be used as an endpoint of the LLM Endpoint Manager; the repair asks it for the proposal.** With the manager installed and a Claude API endpoint set up there, the repair works with it like with any other endpoint (native Messages API). Claude takes no temperature, so the structured profile sends none, and "thinking off" means the lowest effort. The content of the block then goes to Anthropic instead of a local server.

### Changed
- **README, SECURITY.md and the German README now say what the network line left out:** the plugin makes no request of its own, but the optional LLM repair sends the block to the endpoint you configured (a hosted provider or Claude included).
- **The Request section of the LLM repair shows the thinking field of a Claude endpoint as "Thinking effort (effort)"** instead of "(reasoning_effort)", and the hint "model family detected" has a button "Set family in the manager" that opens the settings of the LLM Endpoint Manager (obsidian-kit 0.63.0).
- **LM Studio models: thinking and image support now come from the model's metadata** instead of the name alone, so the thinking button can show up for more models. The Request section also warns when the model sent is not loaded but others are: the request loads it on demand and can unload one that is still running (obsidian-kit 0.63.0, code-kit 0.31.0).
- Claude models count as image-capable and as thinking models without an off switch (code-kit 0.33.0); where "off" is not possible the thinking button reads "Thinking: lowest level" (obsidian-kit 0.63.0).
- Kit pin `obsidian-kit` 0.61.0 → 0.69.1 and `code-kit` 0.28.0 → 0.36.0. Four modules are newly vendored for the Claude transport (`anthropic-transport`, `anthropic-wire`, `override-guard`, `plugin-api`); `styles.css` carries the new `.okit-request-deviation-action` rule. A fixed value of a single call that a model family does not accept is now dropped and reported under "Last request" (`override-dropped`); the repair sets no such value.

## [1.18.0] — 2026-10-16

### Added
- **Deleting an object or list that has contents shows what is gone, with an Undo button.** There is still no confirmation question: the row disappears at once, and a message ("Deleted \"liste\" with 2 entries.") offers *Undo* for eight seconds. Scalars and empty containers delete silently as before; the undo history is unchanged.
- **`![[file.json]]` in reading view shows the file's content as a collapsed, read-only tree.** Until now Obsidian showed only a file chip. The tree has the same look as a code block, with the file name in the title row; it works for `.json` and `.jsonc`. The tree reads from the left like a code block (Obsidian's file-embed style would otherwise centre the root brackets). Files over 512 KB and embeds with a heading or block part (`![[file.json#part]]`) keep the chip, and a file that does not parse shows the error card.

### Changed
- **The LLM repair no longer shows Gemma 4's thinking as part of the proposal.** Gemma 4 on LM Studio writes its reasoning into the answer text and ends it with `<channel|>`; the repair now drops that part and proposes only the JSON that follows (obsidian-kit 0.61.0, code-kit 0.28.0).
- Gemma 4 on LM Studio thinks a little even with "Thinking off" (LM Studio ignores the off value for this model, so the lowest level is sent); the Request section says so. A backend or model family this version does not know no longer breaks a repair.
- Kit pin `obsidian-kit` 0.60.1 → 0.61.0 and `code-kit` 0.27.1 → 0.28.0; `lib` in `tsconfig.json`, `tsconfig.build.json` and `tsconfig.test.json` raised to ES2022 (types only).

## [1.17.0] — 2026-10-14

### Added
- **A "Repair" button in the parse-error banner of the file view.** For a `.json` or `.jsonc` file that does not parse, the banner now offers the same LLM repair as the code block: you see the diff first, and applying it writes into the file as one edit that undo takes back. Without a reachable endpoint the dialog says so, as for code blocks.

### Fixed
- The Tree and Source buttons announce their state to screen readers (pressed or not) and follow the mode.
- A failing write into the source editor can no longer leave it deaf to later typing.

### Changed
- Kit pins raised to obsidian-kit 0.60.1 / code-kit 0.27.1 (from 0.59.1 / 0.24.0). With the LLM Endpoint Manager installed, the repair dialog now says what is wrong when the manager has no usable endpoint: a missing API key or a switched-off endpoint is named instead of "no reachable endpoint". A warning about discarded request settings lists them sorted. Nothing else changes for you.
- The "change type" popover and the row menu share one type list internally; nothing looks different.

## [1.16.1] — 2026-10-12

### Changed
- **The endpoint rows keep their buttons together.** The "move up" and "remove endpoint" buttons stay together, and the address and the model ID stay fully visible at normal width; in a narrow window the block of model and buttons moves as a whole to a second line, right-aligned, so the trash can no longer end up alone (obsidian-kit 0.59.1).
- **The Request section words an unknown model family kindly.** For an endpoint whose family is not known yet it now says "Family: not detected yet · Backend: not detected yet" with a note that this is normal and the LLM Endpoint Manager records family and backend; the fields read "not sent yet — waiting for the model family". Before it read "unknown" (obsidian-kit 0.59.0).
- Shared kit updated to obsidian-kit 0.59.1 and code-kit 0.24.0 (from 0.56.0 and 0.23.0). Apart from the two changes above, nothing changes for you: the new kit modules (busy guard, shortcut-failure classification, file-name helper, a linearity fuzz for tests) are not part of this plugin.
- The saved endpoint choice (endpoint and model of the LLM repair) is cleaned by the shared kit instead of a local copy; an empty or non-text value is dropped exactly as before.

## [1.16.0] — 2026-10-12

### Fixed
- Stripping the Markdown code fence from a repair answer no longer slows down quadratically on an answer that opens a fence and then continues with very many blank lines without ever closing it (50,000 of them took about 0.6 seconds); it is now linear.
- The check of an LLM repair answer for a hidden `<think>` block is linear now: an answer with tens of thousands of unclosed `<think>` tags took seconds to check and takes under a millisecond.

### Changed
- **Settings, endpoint list:** under a reachable endpoint row that has a model, the row now shows the model's context length ("Context: loaded N · max M tokens", or only "max M" when the model is not loaded; nothing when the server does not report a number). Asking the server for it times out after 5 seconds. The model drop-down of a row offers "— (server picks)" again: choosing it clears the row's model, and the server answers with the model it has loaded.
- The status and warning texts of the endpoint row (the tooltips of the status icons and of the input hints) come from the kit's wording now, in English and German.
- Shared kit updated to obsidian-kit 0.56.0 and code-kit 0.23.0 (from 0.53.0 and 0.21.1).

## [1.15.2] — 2026-10-11

### Fixed
- Removing a model's `<think>` block from a repair answer no longer slows down quadratically on an answer with very many unclosed `<think>` tags (50,000 of them took about 2.6 seconds); it is now linear.

### Changed
- The redaction of secrets before an LLM repair now masks `Bearer` tokens more broadly (from 8 characters on, in any letter case, `=` allowed inside the token). A block containing `"Authorization": "Bearer abcdefgh"` therefore goes to the model as `Bearer [redacted-token]`; the proposal still comes back with the original text, so the diff you confirm shows the real document. Prose such as "Bearer authentication" in a string value is masked the same way on the wire.
- The source view's cursor-preserving external edit (`diffReplaceSpan`) now comes from the shared kit instead of a local copy. Behaviour is unchanged.

## [1.15.1] — 2026-10-10

### Documentation
- Re-captured the settings screenshot to show the shared endpoint list and request section.

## [1.15.0] — 2026-10-09

### Changed
- **Minimum Obsidian version is now 1.11.4** (was 1.6.6, a large jump). API keys for the LLM repair move into Obsidian's keychain, which exists from 1.11.4 on.
- **API keys are no longer stored in `data.json`.** Keys you entered before are moved into the keychain the first time the plugin looks up an endpoint (at startup or when you open the settings); `data.json` then carries only a reference. Endpoint rows show *saved · change · remove* instead of the key.
- **The LLM repair now uses the shared connection of the kit.** The endpoint list, the *Request* section and the endpoint choice look and behave as in the other plugins of this family. Visible differences: the settings rows use the kit's wording (for example *Test connection*, *Try this endpoint first*, status *Timed out*); the endpoint choice applies only while the LLM Endpoint Manager is installed (without it the local list decides); the endpoint found reachable is remembered until you change the list or the choice, while the Manager is asked on every request; an HTTP error shows more of the server's own message, and a prompt that exceeds the model's context is reported as an endpoint error.
- **Secrets in the block are redacted before the request is sent.** API keys, `Bearer` tokens and private-key blocks go to the model as placeholders and come back into the proposal as the original text, as valid JSON, so the diff you confirm shows the real document.

### Removed
- The *Timeout (seconds)* setting. The request now waits up to 15 minutes for the answer; the message *The model did not answer in time.* replaces the one that named a number of seconds. An old `timeoutSec` value in `data.json` is ignored.
- The *Level picker in chat* switch in the *Request* section: this plugin has no chat, so the switch never did anything.

## [1.14.2] — 2026-10-03

### Added
- The GitHub release now also carries a ready-to-unpack `json-editor.zip` (the plugin folder with `main.js`, `manifest.json` and `styles.css`) and a `checksums.sha256` file. For a manual install, download the zip and unpack it into `.obsidian/plugins/` instead of creating the folder and saving three files by hand.

### Changed

- Internal design notes moved out of the repository; the user documentation is unchanged.

## [1.14.1] — 2026-09-26

### Changed
- Kit modules updated from `obsidian-kit` 0.41.1 to 0.43.0 (full re-vendoring; apart from the endpoint list only the provenance stamps changed). The endpoint list's CSS now uses child selectors (`.okit-ep-row > .setting-item-control`), so a setting nested inside an endpoint row no longer loses its label. This plugin has no such nested row, so nothing changes visibly in the settings; the `styles.css` copy follows the same rule set.

## [1.14.0] — 2026-09-26

### Added
- Help row at the top of the settings with links to the documentation and the issue tracker (English only, like the settings tab), from `obsidian-kit` 0.43.0 (`help-setting.ts` vendored on its own).

## [1.13.1] — 2026-09-26

### Fixed
- The screen-reader announcement region no longer uses `clip-path` (the Community Store scan reported it as only partially supported by Obsidian 1.6.5); it stays visually hidden through a 1 px box with `overflow: hidden` and remains readable to assistive technology.

### Changed
- README: dropped the "Status: 1.11.2 released" line, which had fallen behind; the release badge carries the version.

## [1.13.0] — 2026-09-25

### Added
- **Repair broken JSON with an LLM.** An invalid `json`/`jsonc` code block gets a *Repair* button in its error card, and the command *Repair JSON in the current code block* works at the cursor. The block and the parser error go to a language model; a modal shows original and proposal side by side with the changed lines marked. Nothing is written until *Apply*, which replaces only that block's content (the rest of the note stays byte-identical) and refuses if the note changed in the meantime. The answer is validated with the same parser that rejected the block, so an invalid answer cannot be applied. *Try again* re-asks; *Discard* writes nothing.
- **Endpoint and request settings for the repair.** With the *LLM Endpoint Manager* plugin the endpoint, key and model come from there; otherwise a local endpoint list with connection check. A *Request* section shows the recognised model family and backend, the exact values of the last request and deviations in the answer, and allows overrides per family (profile *structured*). New settings: endpoints, endpoint choice, request overrides, timeout. All new texts exist in English and German; the rest of the interface stays English.
- **The tree now speaks to screen readers.** Four banners that appear without the user doing anything (parse error, schema errors, lossy numbers, large file) and the search match count are live regions, so they are announced instead of only shown. The copy button — which reported success through a CSS class and a glyph, neither of which a screen reader conveys — now announces "Value copied" / "Path copied" through a visually hidden region.
- **The three text inputs have accessible names**: the value editor announces which path it edits, the rename editor which key, and the search field says what it searches. Previously a screen reader read all three as an unnamed "edit field".

### Changed
- **Requires Obsidian 1.6.6, was 1.5.7** — the folder suggest that the shared kit's settings walker uses relies on `Vault.getAllFolders`.
- Vendored `obsidian-kit` 0.30.0 → 0.41.1 and `code-kit` 0.5.0 → 0.7.0. The settings walker is now the kit's own (the earlier copy had its folder branch removed and lacked the tab-refresh hook); clipboard and settings modules are unchanged apart from the header stamp.

## [1.12.0] — 2026-09-02

### Changed
- **Reordering a `.jsonc` row now takes the row's comments with it.** Until now a free-standing comment line kept its absolute position: nothing was lost, but after a move the explanation could sit above a different key than the one it described. A comment block directly above an element now travels with that element, as its same-line trailing comment already did.

  A blank line still severs that bond — a comment set off by an empty line reads as a heading for the position rather than as a note on the element below it, and stays where it is. That is the same rule `gofmt` and `prettier` use, and it is what people already mean when they leave the blank line in. A block comment spanning several lines is treated conservatively and stays with the position.

  This closes the one documented boundary of the `.jsonc` support introduced in 1.10.0. `.json` files are untouched — they have no comments and take a different mutation path.

## [1.11.3] — 2026-08-22

### Fixed
- **The breadcrumb kept showing the previous file's path** after switching files in the same tab — a path that usually does not exist in the newly opened file, and clicking it silently did nothing. It is per-file state like the search query and the schema, and is now reset with them. (Found while photographing the README.)
- **The first Ctrl/Cmd+Z after editing a value in the tree did nothing.** An inline editor left the keyboard focus on its own `<input>` after that element had already been taken out of the document. The next rebuild of the view body then fired a blur on a detached node, and Chromium aborted the whole `replaceChildren()` call — the undo command caught the resulting exception and reported itself as "not applicable", so only the second undo actually undid anything. Inline editors now hand the focus back to their row before the commit tears them out, and they stop their own Enter/Escape from bubbling into the tree's key handling (which would otherwise reopen the editor they just closed).

### Added
- **The READMEs have pictures.** Seven of them — hero, tree mode with its per-row actions, source mode on a `.jsonc` file with comments intact, search, schema validation, a code block inside a note, and the settings tab. They are not taken by hand: `npm run shots` drives a running Obsidian over the DevTools Protocol against a tracked demo vault (`docs/images/fixture/`), so they can be re-taken after any UI change. The capture contract is in `docs/images/README.md`.
- `npm run smoke:gui` — a tracked GUI smoke driver that runs the checklist in `docs/SMOKE.md` against a **running** Obsidian over the Chrome DevTools Protocol (18 checks: host claim, layout geometry, theme variables, navigation, editing and the code-block path). It is what found the undo defect above, which 726 green unit tests did not: happy-dom computes no layout and does not reproduce the focus case. Closes the workspace convention CORE-TEST-02 (b) for this repo.

## [1.11.2] — 2026-08-22

### Fixed
- **A failed copy is now reported in every way it can fail, not just the one this plugin happened to guard.** The local guard tested `navigator.clipboard` for falsiness and stopped there. Copying now also survives a `navigator` whose property *read* throws (non-secure contexts, older Android WebViews — the very case the guard was written for), a `clipboard` object without a callable `writeText`, and shims that hand back something other than a promise. Each of those used to escape the click handler as an uncaught error; they now end in the same `Copy failed` notice as a rejected write.
- **The copy button on `json` / `jsonc` code blocks in notes had no guard at all.** It read `navigator.clipboard` bare and threw on platforms without the API. It now takes the same path as the tree-view copy buttons, so it fails with a notice instead of throwing.

### Changed
- **Clipboard writing comes from `obsidian-kit` 0.27.0 instead of a local copy.** This plugin wrote that guard first; the kit lifted it into `pure/clipboard.ts` + `obsidian/clipboard.ts`, and both modules are now vendored under `src/vendor/` and refreshed by `tools/sync-kit.sh`. The JSON-specific wrappers `copyJsonValue` / `copyJsonPath` stay here — they know `JsonValue` / `JsonPath` and have no counterpart in the kit — and their signatures are unchanged, so nothing that calls them had to move. No message text changed: the kit's default failure notice is the same `Copy failed` this plugin already showed.

## [1.11.1] — 2026-08-12

### Fixed
- **The portal-review guard was blind in two independent ways, and both are closed.** `npm run lint:portal` exists to mirror what the community.obsidian.md reviewer sees, and it reported zero problems while the reviewer reported 66 warnings. First, eslint exits 0 on warnings, so a green exit code said nothing — the script now runs with `--max-warnings 0`. Second, the guard mirrors whichever version of `eslint-plugin-obsidianmd` happens to be installed, and ours sat on 0.3.0 while the reviewer had 0.4.1; it is now current. A stale mirror is worse than no mirror, because it manufactures confidence.

### Changed
- **All DOM creation now goes through Obsidian's own element helpers** (`obsidianmd/prefer-create-el`, 65 sites). The adapter layer builds through a small `makeEl` helper bound to the owning document, which keeps pop-out windows correct. `src/core/render.ts` cannot use them — it must stay free of Obsidian — so it receives an element factory through `RenderOptions.makeEl` instead: the core no longer calls `document.createElement` at all, and the two-layer boundary is intact. A test asserts both halves of that.
- **Settings are now declared as data and consumed twice.** `JsonEditorSettingsTab` implements `getSettingDefinitions()`, which is what makes each setting findable in Obsidian 1.13's settings search; `display()` draws the same declaration through the shared kit walker for older versions. The walker is vendored from `obsidian-kit` (itself lifted from nine independent copies across the plugin family) rather than written again. No setting changed its meaning, and input validation — negative depths, path separators in the companion suffix — still rejects rather than stores.
- `obsidian` type definitions raised to 1.13.1, which is where the declarative settings types live. `minAppVersion` stays at 1.5.7: nothing new is *called*, only implemented for hosts that ask.

## [1.11.0] — 2026-08-12

### Added
- **Collapse all / Expand all.** One toolbar button toggles between the two (the idiom of Obsidian's own file explorer), plus the commands *Collapse all*, *Expand all* and *Collapse to default depth* — the last one restores the state a freshly-opened file would have, per the `autoCollapseDepth` setting. No default hotkeys; bind your own if you want them.
- **The collapse state now survives closing a file.** It is remembered per file path for the 50 most recently opened files, written debounced, and beats the depth default on reopen.
- **Jump between search matches.** <kbd>Enter</kbd> goes to the next hit, <kbd>Shift</kbd>+<kbd>Enter</kbd> to the previous, wrapping around; the active hit is outlined and scrolled into view, and the counter shows the position (`3/17`) instead of just the total.
- **Go to path.** A new command opens a quick-switcher style picker over every path in the file; choosing one scrolls to that row and updates the breadcrumb. Deliberately a picker rather than an editable breadcrumb — you cannot type a path you do not know exists. Very large files are capped at 5000 paths, and the picker says so instead of pretending the list is complete.
- **Very long string values are shortened** at 120 characters with a *Show more* chip. The truncation affects the display only: editing and copying still operate on the full value, which two regression tests hold shut.

### Fixed
- **Source mode no longer shows a bright grey gutter.** CodeMirror ships its own light gutter styling, which ignored the vault theme and read as a harsh white stripe in dark themes. The gutter now takes its colours from Obsidian's variables, so it follows whatever theme is active.
- **Scrolling to a path inside a collapsed branch now opens the way there.** `scrollToPath` only called `scrollIntoView`, which does nothing on a hidden element — and since 1.10.2 made a collapsed subtree `display: none` rather than `max-height: 0`, that turned into a complete no-op. The visible consequence was a **breadcrumb whose segments appeared to do nothing** whenever the target branch was closed. Every caller benefits: breadcrumb, "Go to path", and search-match navigation.
- **Clearing the search gives the collapse state back.** Searching opens every container holding a match, and that used to be permanent — the tree stayed expanded after the search was cleared. The state from before the search is now snapshotted once per search run and restored when the query is emptied.

### Changed
- `parsePathStr` moved from `src/obsidian/TreeView.ts` (module-private) to `src/core/path.ts`, next to its counterpart `pathToString`. It is pure, it belongs there, and it gained the inverse-property test it never had while it was a private helper. No behaviour change.

## [1.10.3] — 2026-08-11

### Changed
- **Plugin description now mentions `.jsonc`.** The `manifest.json` description is the line shown under the plugin name in the Community Plugin Directory, and it still described JSON only — comment-preserving `.jsonc` editing, shipped in 1.10.0, was missing from it entirely. It now reads *"View and edit JSON and JSONC files in a tree or source view. Comments and formatting in JSONC survive editing. Renders JSON code blocks in Markdown notes."* The `/` in the old wording is also gone: `eslint-plugin-obsidianmd`'s `validate-manifest` rule restricts the description to `[A-Za-z0-9\s.,!?'"-]`, which excludes slashes. (That rule does not appear to run against `manifest.json` in the reviewer's default configuration — this is precaution, not a fix for an active finding.)

## [1.10.2] — 2026-08-11

### Fixed
- **Separator commas no longer float away from their value in the tree.** The trailing `,` of a non-last entry was a bare text node in the flex row, placed after the value's entire box — and a collapsed container still reserved the full width of its hidden children, so the comma drifted an arbitrary distance to the right of the collapse chip, at a different offset on every row. The comma is now a `.json-comma` element docked to the value itself (inside the container, so it follows the collapse chip when collapsed and the closing bracket when expanded), and a collapsed subtree is removed from layout entirely rather than merely flattened. Commas are also rendered in the muted foreground colour so they read as syntax rather than data.

## [1.10.1] — 2026-07-11

### Fixed
- **`.jsonc` files no longer falsely trigger the lossy-number guard.** The big-integer detector scanned the raw text and skipped string contents but not comments, so a hyphenated word in a comment (e.g. `App-Konfiguration`) was read as the literal `-` (`Number("-")` = `NaN`) and mis-flagged as an unrepresentable number — disabling tree editing on perfectly safe files. The detector now skips `//` and `/* */` comments and ignores any literal without a digit. `.json` behavior is unchanged.

## [1.10.0] — 2026-07-11

### Added
- **`.jsonc` file support with comment-preserving tree editing.** JSONC files (JSON with `//` and `/* */` comments and trailing commas) now open in the same Tree/Source editor. Every structural edit in the tree — edit value, add/delete, rename, change type, reorder — is applied as a targeted text edit on the source (via Microsoft's [`jsonc-parser`](https://github.com/microsoft/node-jsonc-parser)), so **comments and formatting survive editing and saving**. Opening and saving an unedited `.jsonc` file is byte-for-byte identical. `.json` files are unchanged — they stay strict (a comment is still a parse error).
- **`` ```jsonc `` code blocks** in Markdown notes render as a read-only tree, tolerating comments (analogous to the existing `` ```json `` block).

### Known limitations
- Reordering rows in a `.jsonc` file moves each element with its same-line trailing comment; a free-standing comment line keeps its absolute position, so after a reorder it may sit next to a different element. No comment is ever lost — full positional fidelity on reorder is a future improvement.

## [1.9.1] — 2026-07-11

**Maintenance release.** No user-facing behavior changes — internal robustness and release tooling only.

### Changed
- Settings are now loaded through a small shared `mergeSettings` helper (vendored from `obsidian-kit`). It shallow-merges stored settings over the defaults exactly as before, with added reference-safety (default array/object values are cloned so a later mutation can't reach back into the defaults). Every setting in this plugin is a primitive, so the observable behavior is identical; this is a maintenance alignment with the other Obsidian plugins in the family.

### Internal
- Adopted the unified one-command release toolkit (`npm run release` / `scripts/release.mjs`): version bump → CHANGELOG → tag → Codeberg release → GitHub dual-push mirror, replacing the retired Woodpecker mirror config.
- Documentation path/reference updates for the `obsidian-plugins/` umbrella repository layout.

## [1.9.0] — 2026-06-16

**Eval-free JSON Schema validation + a clean community-review report.** Replaces the Ajv validator with the eval-free [`@cfworker/json-schema`](https://github.com/cfworker/cfworker), and drives the type-aware ESLint findings from the `community.obsidian.md` review to zero. The plugin bundle is ~52% smaller.

### Changed
- **JSON Schema validation now uses `@cfworker/json-schema` instead of Ajv.** It is an eval-free, tree-walking validator (no `new Function` / no `eval`), so the automated review's "dynamic code execution" disclosure no longer applies. The bundle drops from ~176 KB to ~85 KB. Supported drafts are a superset of before (draft-04/07/2019-09/2020-12 vs. draft-07-only); the public validation contract (inline row errors + the error-count banner) is unchanged.
- **`format` keywords are now enforced.** The previous Ajv build ran without `ajv-formats`, so `format` (`email`, `uri`, `date-time`, …) was a no-op annotation. The new validator enforces formats in draft-07 mode, so a value that violates a `format` constraint in an (opt-in) companion schema now reports an error. A structurally malformed companion schema (e.g. `{"type": 123}`) is still rejected via draft-07 meta-validation; a merely cosmetic, non-URI `$id` no longer disables validation for the whole file.

### Fixed
- **The community-review ESLint warnings are now zero.** The review's type-aware linter resolved `obsidian` to the Vitest mock (via a `tsconfig.json` `paths` alias), so every Obsidian-typed expression was flagged as `no-unsafe-*` and one assertion as `no-unnecessary-type-assertion`. The mock alias is gone from `tsconfig.json` (real Obsidian types now resolve), the Vitest mock moved to `tests/__mocks__/`, and the redundant assertions were removed. None of this changes runtime behavior. A committed `npm run lint:portal` guard now mirrors the review so the warnings cannot silently come back.

### Internal
- Added `tsconfig.test.json` (editor typing of tests against the mock), `eslint.portal.config.mjs` + `npm run lint:portal`, and `src/core/draft07-meta-schema.ts`. The Vitest suite (601 tests) pins the new validator's error granularity and format behavior.

## [1.8.2] — 2026-06-16

**Lint follow-up.** Fixes a regression in 1.8.1's review cleanup.

### Fixed
- 1.8.1 silenced the `prefer-active-doc` warnings by using the `activeDocument` global, but the community-review's type-aware linter sees `activeDocument` as `any` (it doesn't load Obsidian's ambient global declarations), which cascaded into many `no-unsafe-*` warnings across the UI components. DOM access now goes through a typed `activeDoc(): Document` helper, so call sites stay type-safe (`prefer-active-doc` remains satisfied). Functionally identical; our own `tsc` against the real Obsidian types was clean throughout.

## [1.8.1] — 2026-06-16

**Review cleanup.** Addresses the recommendations and warnings from the Obsidian Community automated review (which had passed with no errors). No user-facing behavior changes — pop-out windows aside.

### Fixed
- **Pop-out window correctness (audit §2.11).** All DOM creation now uses Obsidian's `activeDocument` (or, in the pure `core/render`, a `Document` injected by the adapter) instead of the global `document`, and element type checks use Obsidian's cross-window-safe `Node.instanceOf`. Rendering a JSON view in a detached window now works correctly. (Resolves ~70 `prefer-active-doc` + 3 `instanceof` review warnings.)

### Changed
- Replaced the `builtin-modules` build dependency with Node's built-in `module.builtinModules` (one fewer dependency).
- Removed `!important` from the stylesheet (uses selector specificity instead); made Settings `onChange` handlers non-async (`no-misused-promises`); dropped redundant type assertions.

### Added
- **Build-provenance attestations** for the release assets (`actions/attest-build-provenance`), so users can cryptographically verify the assets were built from this repo.

### Documentation
- `SECURITY.md` discloses Ajv's `new Function` schema-compilation (opt-in only; no plugin code uses `eval`/`new Function`) and the clipboard copy behavior.

## [1.8.0] — 2026-06-15

**Mobile interaction model.** Tree-mode editing is now fully usable on touch devices, with no dead or invisible affordances. No desktop behavior changes beyond two additive improvements (keyboard reorder, focus-revealed copy button).

### Added
- **<kbd>Cmd/Ctrl</kbd>+<kbd>E</kbd> toggles Tree/Source** while a JSON view is focused. It's handled by the view-local keymap scope (not a global command hotkey), so it never shadows the core "Toggle reading view" binding in Markdown — and the *Toggle tree/source view* command remains for custom rebinding. (Same scope mechanism that already powers <kbd>Cmd/Ctrl</kbd>+<kbd>F</kbd>/<kbd>Z</kbd>/<kbd>Shift</kbd>+<kbd>Z</kbd> inside JSON views.)
- **Long-press action menu (mobile).** On Obsidian mobile, long-pressing a tree row opens a consolidated menu with *Copy value · Copy path · Rename key · Change type · Move up/down · Delete* — replacing the hover-only inline buttons and drag-and-drop, which don't work on touch (audit §4.2, §4.3, §6.10).
- **`Alt+ArrowUp` / `Alt+ArrowDown` reorder** the focused row within its parent — a keyboard path for reordering on every platform (previously only mouse drag-and-drop; audit §4.2).
- **Undo/Redo toolbar buttons on mobile**, with a live disabled state, since there is no hardware `Mod+Z` on touch (audit §4.5).

### Changed
- On mobile, the hover-revealed inline row actions, copy button and drag handle are no longer rendered (they were invisible-but-tappable — a stray tap could fire an unconfirmed delete) and rows are not marked `draggable` (which collided with touch scroll/long-press); all actions come from the long-press menu instead (audit §4.3, §4.4, §4.8).
- ≥44px touch targets on mobile across the UI (audit §4.4): the collapse toggle, toolbar icon buttons (undo/redo), search-clear, mode pills, and the value-editing controls (inline text/number/key-rename field, the boolean checkbox, and the "+ Add key/item" button). The undo/redo buttons use Obsidian's native `clickable-icon` class for consistent sizing/theming.

### Fixed
- The copy button is now revealed on `:focus-within`, not just `:hover` (keyboard / touch-laptop access; audit §4.3.1).
- The type-change menu now also closes on `pointerdown` outside, not only `mousedown`, so it can't get stuck open on touch.
- **`hidden`-toggled elements stayed visible.** The large-file banner, schema banner, search bar, match-count and search-clear (×) set a `display` value on their class, which overrode the UA `[hidden] { display: none }` (equal specificity) — so `el.hidden = true` didn't hide them (the "Load tree anyway" button showed on every file, including small ones; the × showed with an empty query). Added explicit `[hidden]` overrides (the fix already present for the tooltip).
- The large-file banner's "Load tree anyway" button rendered in the wrong (UA-default) font because it set no `font-family`, and read as unstyled/unclear; it now uses the interface font + native Obsidian button styling (comfortable label padding + button shadow), carries an explanatory tooltip, and the banner wraps gracefully on narrow screens. The `+ Add` affordance gained matching padding.

### Toolbar polish (audit §6.1)
- Removed the redundant Tree/Source **view-header action** — the labeled toolbar toggle and the `toggle-tree-source` command remain the toggle paths.
- The breadcrumb's current segment is now emphasized by font weight instead of a filled accent chip, so it reads as a path location rather than a button.

### Accessibility & polish (pre-publish pass)
- Breadcrumb segments are now real `<button>`s — Tab-focusable and Enter/Space-operable with a visible focus ring (WCAG 2.1.1); previously they were `<span>`s with click-only handlers.
- The copy button and tree row-action buttons now use the interface font (parity with the rest of the chrome), and the copy button gained an `aria-label`.

### Notes
- `isDesktopOnly` stays `false` (the plugin uses no Node/Electron APIs). Real pointer-events touch-drag and the broader mobile/perf items (virtualization, source-mode debounce) remain deferred to a later release.

## [1.7.0] — 2026-06-13

**Rename & submission-prep release.** No functional changes to the editor — this renames the plugin for the Community Plugin Directory and completes the documentation/attribution pass.

### Changed
- **Plugin ID renamed `obsidian-json-editor` → `json-editor`.** The Obsidian guidelines disallow an `obsidian-`-prefixed plugin id; the manifest `id` and the on-disk plugin folder change accordingly. The internal view type is unchanged, so existing layouts are unaffected. **After updating, move/rename your plugin folder to `.obsidian/plugins/json-editor/`.**
- Manifest/package description tightened to *"View and edit JSON files with a Tree/Source toggle. Renders JSON code blocks in Markdown notes."*

### Added
- `THIRD-PARTY-NOTICES.md` — full license texts for the bundled dependencies (ajv + transitive fast-uri **(BSD-3-Clause)** / fast-deep-equal / json-schema-traverse, plus @codemirror/lang-json and @lezer/json, all MIT). Attribution is also carried in the `main.js` banner.

### Documentation
- README aligned to the actual 1.6.0 feature set (status, unified undo, tree-mode structural editing, schema validation, drag-drop, type-switching, large-file guard, all six settings, a *Known conflicts* section, shipped-vs-2.x roadmap), the dependency-license note corrected, and a documented tree-edit limitation (numeric-string object keys may reorder on save — audit 1.4).
- SECURITY.md threat model updated — prototype-pollution fixed; ReDoS opt-in + heuristic guard + honest residual surface.
- AGENTS.md submission path rewritten to the `community.obsidian.md` portal flow.

## [1.6.0] — 2026-06-13

**Guideline & UX release.** Aligns with the Obsidian plugin guidelines and ships the high-value editing/UX gaps from the pre-submission audit.

> **Heads-up:** `minAppVersion` is now **1.5.7** (the new view-scoped keymap needs it).

### Added
- **Tree/Source toggle command** (`Toggle tree/source view`) plus a view-header icon — the mode toggle is now keyboard- and command-bindable (bind your own hotkey; no default is set to avoid clashing with the core *Toggle reading view*).
- **Search in Source mode** — `Cmd/Ctrl+F` (focus-search) now opens CodeMirror's find panel when you're in source mode instead of yanking you to tree; tree mode still focuses the tree search bar.
- **Large-file guard** — files above a render budget (~1 MB or ~15k nodes) open in Source mode with a *Load tree anyway* banner, so a multi-MB file no longer freezes the UI on open.

### Changed
- **No more default hotkeys on commands.** `Focus search`, `Undo edit`, `Redo edit` (renamed, sentence-case) carry no default hotkey, per the guidelines; a view-local keymap still handles `Mod+F/Mod+Z/Mod+Shift+Z` while the JSON view is focused — and now correctly falls through to native input undo while you're typing in an inline editor.
- `minAppVersion` raised to **1.5.7** for the view-scoped keymap and view-header action APIs.
- Various UI strings corrected to sentence case.

### Fixed
- **Source-mode undo/redo** no longer destroys and rebuilds the CodeMirror editor on every step — it dispatches a minimal change, preserving cursor, scroll, and focus.
- **Silent data loss / prototype reassignment** when an object had a `__proto__` (or other prototype-name) key and you deleted/renamed/reordered another key. Such keys are now preserved (and addable).
- **Pop-out windows**: tooltips and the type-switch menu now resolve their document/window correctly instead of binding to the main window.
- **Lifecycle leaks**: the Source editor and the type menu are now torn down on view unload.
- Clipboard copy no longer throws (and now reports failure) on platforms without `navigator.clipboard`; companion-schema paths are normalized; window-bound timers; no hard-coded inline styles.

### Internal
- Added the official `eslint-plugin-obsidianmd` as a CI guideline gate (`npm run lint:obsidian`); Biome stays the formatter. Test count 478 → 537.

## [1.5.0] — 2026-06-13

**Stability & data-integrity release.** Fixes the data-loss and crash blockers found in a pre-submission audit. No new user-facing features — every change here protects your files.

### Fixed
- **Cross-file undo data loss (critical).** The undo history was not reset when you switched files in the same pane, so `Cmd/Ctrl+Z` in file B could restore — and save — file A's content over it. The same path silently reverted external/sync changes. History (and the schema, search query, and forced source mode) is now reset per file.
- **Large trees were clipped.** A `.json-content { max-height: 5000px }` cap hid everything past roughly 200–250 expanded rows with no scrollbar. Removed.
- **Plugin death on `.json` conflict.** If another plugin already handled `.json`, `registerExtensions` threw and the whole plugin failed to load (losing code-block rendering, settings, and commands). The claim is now guarded; on conflict you get a notice and code-block rendering keeps working.
- **Lost place after every edit.** Re-rendering the tree reset manual expand/collapse, scroll position, and keyboard focus. These are now preserved across edits; after a delete, focus moves to the next sibling.
- **Big-integer corruption.** Editing a number to a value beyond 2^53 silently truncated it; the tree editor now rejects such input (use source mode for big integers).

### Changed
- **Schema validation is now opt-in** (`validateAgainstSchema` defaults to `false`). A companion `*.schema.json` was previously auto-loaded and compiled on every file open; a malicious schema in a shared/synced vault could freeze Obsidian via a catastrophic-backtracking regex (ReDoS). Enable it explicitly if you trust your schema files. `compileSchema` now also rejects oversized schemas and obvious nested-quantifier patterns, and a stale companion-schema load can no longer apply to the wrong file.

### Added
- **Lossy-number warning.** When a file contains integers JSON can't represent exactly (e.g. 64-bit IDs > 2^53), a banner appears and the tree opens read-only so a tree edit can't silently rewrite them; source mode stays editable.

### Internal
- All `innerHTML = ""` DOM clears replaced with `replaceChildren()` (Community-Hub submission-gate requirement); a regression test enforces it across the source tree.
- Test count 402 → 478 (+76), all green; build and Biome lint clean.

## [1.4.0] — 2026-06-07

### Changed
- **Relicensed from GPL-3.0-or-later to AGPL-3.0-or-later.** Documentation is now licensed separately under CC BY-SA 4.0 (see `LICENSE-DOCS`). Part of adopting the shared workspace conventions.
- Adopted **Biome** for linting/formatting; added `lint` and `typecheck` npm scripts.
- Convention alignment: shields.io badge row, `AGENTS.md` now committed with the standard section skeleton, `.claude/` gitignored.

## [1.3.0] — 2026-05-27

**JSON Schema validation in real time.** Drop a companion schema file next to any `.json` you edit, and the plugin highlights validation errors as you type. Closes the 1.x roadmap.

### Added
- **JSON Schema validation** via [Ajv](https://ajv.js.org/) (v8). Default behavior: when you open `data.json`, the plugin looks for `data.schema.json` in the same folder; if found, every change in tree or source mode is validated against the schema.
- **Schema banner** above the editor body shows the current error count (`"3 schema errors — hover the red rows for details"`). Hidden when the document is valid; switches to a yellow "schema not loaded" variant if the schema file itself is malformed.
- **Inline row markers** — every tree row corresponding to a validation error gets a red outline + a hover-tooltip with the human-readable message.
- **Two new settings**:
  - `validateAgainstSchema` (default `true`) — master switch.
  - `companionSchemaSuffix` (default `.schema.json`) — change to e.g. `.json-schema` if your conventions differ.
- **New runtime dependency**: `ajv@8`.

### Internal
- New pure module `src/core/schema.ts` — `compileSchema(text)` returns a discriminated union (`{ok, schema}` | `{ok: false, error}`); the compiled schema has a `validate(value): PathError[]` that converts Ajv's `instancePath` JSON-Pointer to our `JsonPath` segment array (including `~0`/`~1` decoding).
- New `src/obsidian/SchemaBanner.ts` UI component with `setErrors(n)` + `setSchemaParseError(msg)` + `hide()`.
- `TreeView.setValidationErrors(map)` adds `.json-row-error` class + `title` attribute on offending rows; persists across re-renders.
- `JsonFileView` gains `setSchema(text)` (public for tests/manual) and an async `tryLoadCompanionSchema()` that reads the sibling via `app.vault.cachedRead` on file open. Best-effort: silent failure if the vault is unavailable.
- 33 new tests (12 schema core, 6 SchemaBanner, 5 TreeView row-marker, 6 JsonFileView integration, +4 settings extension). Total: 373 → 402.

### Notes
- **Bundle size**: `main.js` grows from ~37 KB to ~163 KB. The vast majority is Ajv; that is the cost of "real" JSON Schema. If you prefer the older lightweight bundle and don't need validation, turn the setting off — the validator code is still bundled but never runs.
- **`$schema` URL fetching is out of scope.** The plugin treats `$schema` inside your data as metadata; it does not fetch remote schemas. Companion-file pattern is the canonical wire-up.

## [1.2.0] — 2026-05-27

**Unified cross-mode undo/redo.** Tree mode and source mode now share a single 100-deep text-based history. `Cmd/Ctrl+Z` and `Cmd/Ctrl+Shift+Z` work in both modes; switching between tree and source no longer wipes the undo stack.

### Changed
- **Unified history**: every change — tree-mode mutation or source-mode text edit — pushes the pre-state TEXT onto a single shared stack. Undo/redo restore that text and refresh the active mode.
- Mode-switch no longer clears the undo history.
- Source mode no longer keeps a separate CodeMirror-local undo stack; the unified history captures every doc change. Trade-off: `Cmd+Z` in source mode now undoes per `onChange` event (roughly per keystroke) rather than via CodeMirror's character-grouping heuristic. In practice this is similar granularity.

### Internal
- `History` is now generic (`History<T>`). `JsonFileView` uses `History<string>` instead of the previous tree-only `History<HistoryState>`. The old `HistoryState` interface is gone; the new API takes and returns the raw `T`.
- Plugin command IDs renamed: `undo-tree-edit` → `undo-edit`, `redo-tree-edit` → `redo-edit`. Hotkey bindings are unchanged.
- 4 new integration tests in `JsonFileView.undo.test.ts` covering source-mode undo, source→tree cross-mode undo, tree→source cross-mode undo, and the canUndo / canRedo mode-independence guarantee.
- Test count: 369 → 373 (existing tree-history tests reused as-is via generic typing).

## [1.1.0] — 2026-05-27

**Reorder and retype.** 1.0.0 made tree mode CRUD-capable. 1.1.0 closes the polish gap: drag any row to a new position in its container, and switch any value to a different JSON type from a single button.

### Added
- **Drag-and-drop reorder** — hover any row to reveal a `⋮⋮` drag-handle. Drag the row up or down within the same container; a colored line indicates the drop position. Works for both array items and object keys. Cross-container moves are intentionally out of scope.
- **Type-switching** — every row gets a `T` action button (alongside ✎ + ✕). Click → small inline menu lists all six JSON types (`String`, `Number`, `Boolean`, `Null`, `Object`, `Array`). The current type is shown disabled; picking another type replaces the value with a sensible default (`""`, `0`, `false`, `null`, `{}`, `[]`). Type changes are destructive but undoable — use `Cmd/Ctrl+Z` to revert.
- **Pure-core ops** — `moveArrayItem`, `moveObjectKey`, `changeType`, and `computeInsertionIndex` in `src/core/edit.ts`, plus the `JsonType` export. All fully unit-tested in isolation.

### Changed
- Test count: 262 → 369 (+107: 79 core edit, 8 TypeMenu, 4 RowActions extension, 11 TreeView dragdrop, 5 JsonFileView reorder integration).

### Notes
- Drag-drop is **same-parent only** by design — moving a row from one container into another is deferred (it raises path-validation and type-mismatch questions that warrant a separate spec).
- Type changes do not preserve content across the change. Converting `{a: 1, b: 2}` to `array` produces `[]`, not `[1, 2]`. This is intentional and consistent: the type-menu is a destructive shortcut, not a data-migration tool.

## [1.0.0] — 2026-05-27

**1.0.0 marks the point where the tree view becomes a real editor.** You can now do every basic structural edit (add / delete / rename keys, add / delete items) directly in tree mode, with full undo/redo support — no round-trip through source mode required for routine work.

### Added
- **Add object keys** — every container has a "+ Add key" affordance at the bottom of its content. Click → inline input → Enter to commit (empty value `null`).
- **Add array items** — same affordance, labeled "+ Add item" for arrays; click immediately appends a `null`.
- **Delete rows** — hover any row to reveal a ✕ button (also `Backspace` / `Delete` on the focused row). Undo restores it.
- **Rename keys** — hover any object-key row to reveal a ✎ button. Click → key span becomes an inline input → Enter commits, Esc cancels. Validates against empty + duplicate keys (shown as a Notice).
- **Undo / Redo** — `Cmd/Ctrl+Z` undoes the last structural or value edit; `Cmd/Ctrl+Shift+Z` redoes. Tree-mode only — source mode keeps CodeMirror's native history (cross-mode unified undo is deferred to 1.2.0). Capacity 100 entries.
- **Pure-core mutation API** — `addObjectKey`, `addArrayItem`, `deleteAt`, `renameKey` in `src/core/edit.ts` and a `History` class in `src/core/history.ts`, both fully unit-tested without DOM.
- **Empty containers now render with full container scaffolding** (toggle + brackets + chip + content slot + close) instead of a single `{}` / `[]` span. Lets you `+ Add` to an empty container without first switching to source.

### Changed
- Switching mode (tree ⇄ source) clears the tree-mode undo history. The source mode has its own CodeMirror history; mixing the two would be confusing in this iteration.
- `RenderOptions` gains nothing — render.ts stays pure. All structural actions are attached post-render in `TreeView.attachStructuralActions()` (same pattern as `attachCopyButtons`).
- Test count: 205 → 262 (+57: 24 core edit, 10 history, 6 RowActions, 7 AddAffordance, 10 undo integration; existing tests stay green).

### Notes — explicitly NOT in 1.0.0 (deferred)
- **Drag-and-drop reorder** → 1.1.0
- **Type-switching** (string ↔ number ↔ boolean ↔ null ↔ object ↔ array) → 1.1.0
- **Cross-mode unified undo/redo** (Source + Tree shared stack) → 1.2.0
- **JSON Schema validation** via ajv → 1.3.0 (or could ship as a separate plugin)

The original 1.0.0 roadmap conflated all five into one release. Scope-decomposed into focused milestones; each gets its own spec when picked up.

## [0.3.0] — 2026-05-27

### Added
- **Keyboard navigation** through the tree (WAI-ARIA tree pattern):
  - `Tab` focuses the active row (roving tabindex).
  - `↓` / `↑` move between visible rows.
  - `→` expands a collapsed container, or jumps to the first child row inside an expanded one.
  - `←` collapses an expanded container, or jumps to the parent row.
  - `Home` / `End` jump to the first / last visible row.
  - `Enter` / `F2` trigger inline-edit on a row's primitive value.
- **ARIA roles**: tree-root carries `role="tree"` + `aria-label="JSON content"`; containers carry `role="treeitem"` + `aria-expanded` synced with collapse state; child wrappers carry `role="group"`; every row carries `role="treeitem"`.
- **Coverage tooling**: `@vitest/coverage-v8` and a new `npm run test:coverage` script. Baseline: 92.9% statements, 87.1% branches, 91.8% functions.

### Changed
- **Render refactor**: `renderObject` and `renderArray` collapsed into a single `renderContainer(parent, items, path, depth, opts, kind)` plus three small helpers (`bracketsFor`, `keyOrIndexElement`, `collapseChipLabel`). `src/core/render.ts` lost ~50 LOC of duplicated scaffolding; structural parity verified by a new test.
- Tree filter skipping is now keyboard-aware: arrow nav walks only visible rows (honours `.json-filter-active` and ancestor `.collapsed`).
- Test count: 181 → 205 (+24: 9 ARIA, 14 keyboard nav, +1 render parity).

### Notes
- No visible UX change for mouse users. The only thing they may notice is that the tree now gets a Tab stop.
- Out of scope (deferred): screen-reader-specific `aria-live` announcements, multi-select, type-ahead key-search, keyboard-shortcut help overlay.

## [0.2.0] — 2026-05-27

### Added
- **Search & Filter** — live search bar in the tree-view toolbar that strict-filters the tree to keys and primitive values matching the query (case-insensitive substring). Ancestors of matches stay visible; non-matching siblings are hidden. Auto-expands collapsed containers that contain a match. Match count displayed next to the input ("3 matches" / "no matches").
- **`Cmd/Ctrl+F` hotkey** in any JSON view focuses the search bar (switches to tree mode first if you're in source).
- **ESC behavior** in the search input: clears the query if non-empty; blurs the input if already empty.
- **Clear button (×)** in the search input.
- **`findMatches()`** pure function in `src/core/search.ts` — value-walks the tree and returns match + on-path path sets with key/value counts.
- **`TreeView.applyFilter(query)`** API — applies CSS classes to the existing DOM via `data-path` attribute lookup; renderer is not touched.

### Changed
- Toolbar layout now hosts `Breadcrumb | SearchBar | mode toggle`. Breadcrumb stops claiming all flex space; SearchBar grows to fill (capped at 32em).
- `--jv-match-bg` and `--jv-match-fg` design tokens added, theme-aware via `--text-highlight-bg`.
- Test count: 133 → 181 (+48: 22 in `core/search`, 12 in `SearchBar`, 7 in `TreeView.applyFilter`, 6 in `JsonFileView` SearchBar integration, +1 selector hygiene fix).

### Notes
- Out of scope for this release (deferred to later): regex/case-toggle, substring highlighting inside matched text, match navigation (Cmd+G next/prev), filter inside code-block embeds, filter in source mode (CodeMirror has native Cmd+F), persistent query across file switches.

## [0.1.2] — 2026-05-27

### Added
- **Visual redesign (Direction B)** — full token-based theme-aware stylesheet (`--jv-*` CSS variables), nested tinted blocks for object/array depth, collapse chips with item counts, SVG chevron icons, and a unified top toolbar combining the breadcrumb and mode toggle.
- **Embedded code-block polish** — `` ```json `` blocks in Markdown notes render as a titled card; blocks over 20 lines auto-collapse; invalid JSON renders as a styled error card with line/column info instead of crashing.
- **Empty-state title and hint** for the `.json` file view when the file is empty.
- **Public documentation surface** — full README rewrite, CHANGELOG (Keep-A-Changelog), CONTRIBUTING, SECURITY, issue + PR templates for Codeberg (`.forgejo/`) and GitHub (`.github/ISSUE_TEMPLATE/`), `.editorconfig`, `versions.json`.
- **CI: PR-time test workflow** (`npm ci → npm test → npm run build` on every push to `main` and every PR).
- **package.json metadata** — `repository`, `bugs`, `homepage`, expanded `keywords`, GPL-3.0-or-later SPDX.

### Changed
- Stylesheet rewritten from scratch around design tokens; no hardcoded colors anywhere, theme-aware end to end.
- Test count: 122 → 133.
- Release workflow now extracts release notes from the matching `## [<tag>]` section in `CHANGELOG.md` instead of using a placeholder.

### Fixed
- Release notes are now passed to `gh release create` via env var rather than direct shell interpolation, so notes containing backticks or other shell-special characters no longer break the release job.

## [0.1.1] — 2026-05-21

### Added
- **Breadcrumb** showing the current JSON path; clicking a segment scrolls back up the tree.
- **Copy buttons** on hover — click copies the value, Alt-click copies the JSON path.
- **Tooltips** with a 500 ms hover delay (above/below position-flip based on viewport).
- **Animated collapse** transitions for tree nodes.
- **Typography polish** — consistent font sizing, spacing, and weight across tree and source modes.

## [0.1.0] — 2026-05-20

### Added
- Initial public release.
- **`.json` file view** with a Tree↔Source mode toggle.
- **Tree mode** with inline editing of strings, numbers, and booleans.
- **Source mode** built on CodeMirror 6 with `@codemirror/lang-json` syntax highlighting.
- **Code-block processor** — read-only tree rendering for `` ```json `` blocks inside Markdown notes.
- **Parse-error banner** with line/column info on invalid JSON.
- **Settings tab** — default open mode, indent style (2 / 4 / tab), tree marker style (modern / classic), auto-collapse depth.
- **GitHub Actions release workflow** — tag push triggers build, test, and GitHub release with `main.js`, `manifest.json`, and `styles.css` as assets.

[Unreleased]: https://git.jkaindl.de/jkaindl/json-editor/compare/1.28.1...HEAD
[1.28.1]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.28.1
[1.28.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.28.0
[1.27.1]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.27.1
[1.27.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.27.0
[1.26.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.26.0
[1.25.1]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.25.1
[1.25.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.25.0
[1.24.1]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.24.1
[1.24.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.24.0
[1.23.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.23.0
[1.22.2]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.22.2
[1.22.1]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.22.1
[1.22.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.22.0
[1.21.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.21.0
[1.20.1]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.20.1
[1.20.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.20.0
[1.19.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.19.0
[1.18.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.18.0
[1.17.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.17.0
[1.16.1]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.16.1
[1.16.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.16.0
[1.15.2]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.15.2
[1.15.1]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.15.1
[1.15.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.15.0
[1.14.2]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.14.2
[1.14.1]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.14.1
[1.14.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.14.0
[1.13.1]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.13.1
[1.13.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.13.0
[1.12.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.12.0
[1.11.3]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.11.3
[1.11.2]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.11.2
[1.11.1]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.11.1
[1.11.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.11.0
[1.10.3]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.10.3
[1.10.2]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.10.2
[1.10.1]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.10.1
[1.10.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.10.0
[1.9.1]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.9.1
[1.9.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.9.0
[1.8.2]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.8.2
[1.8.1]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.8.1
[1.8.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.8.0
[1.7.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.7.0
[1.6.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.6.0
[1.5.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.5.0
[1.4.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.4.0
[1.3.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.3.0
[1.2.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.2.0
[1.1.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.1.0
[1.0.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/1.0.0
[0.3.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/0.3.0
[0.2.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/0.2.0
[0.1.2]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/0.1.2
[0.1.1]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/0.1.1
[0.1.0]: https://git.jkaindl.de/jkaindl/json-editor/releases/tag/0.1.0
