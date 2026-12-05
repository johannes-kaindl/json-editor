---
paths:
  - "src/vendor/kit-app/json-editor/obsidian/SettingsTab.ts"
  - "src/vendor/kit-app/json-editor/core/collapse-state.ts"
  - "src/vendor/kit/settings.ts"
  - "src/vendor/kit-obsidian/settings_walker.ts"
---

# Einstellungen und gespeicherter Zustand — Gotchas

> Der Code liegt seit dem Umzug ins Kit (Welle 42) in obsidian-kit `src/apps/json-editor/`, die Tests in `tests/apps/json-editor/`; hier liegt nur die vendorte Kopie unter `src/vendor/kit-app/json-editor/`. Änderungen entstehen im Kit (Gate dort), dann Tag und Neu-Vendoring. Test-Pfade `tests/…` unten meinen das Kit.


- **`mergeSettings` is open world on purpose:** unknown `data.json` keys survive the load/save cycle (vendored from the kit).
- **The settings tab only implements `getSettingDefinitions()`** (floor 1.15.1, no `display()`); the kit walker draws it in tests. `render` rows run again on every show, so "last request" needs no refresh hook.
- **The per-file collapse state does not live in `settings`** but in a second field that `persist()` writes alongside it (`core/collapse-state.ts`, LRU 50, one shared `data.json` write path). A driver cleanup that resets only `settings` changes nothing on disk.
