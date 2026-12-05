---
paths:
  - "src/vendor/kit-app/json-editor/core/schema.ts"
  - "src/vendor/kit-app/json-editor/core/draft07-meta-schema.ts"
  - "src/vendor/kit-app/json-editor/obsidian/SchemaBanner.ts"
---

# Schema-Validierung — Gotchas

> Der Code liegt seit dem Umzug ins Kit (Welle 42) in obsidian-kit `src/apps/json-editor/`, die Tests in `tests/apps/json-editor/`; hier liegt nur die vendorte Kopie unter `src/vendor/kit-app/json-editor/`. Änderungen entstehen im Kit (Gate dort), dann Tag und Neu-Vendoring. Test-Pfade `tests/…` unten meinen das Kit.


Gotchas zu `@cfworker/json-schema` und dem Companion-Schema.

- **cfworker is lenient, ajv was not.** `draft07-meta-schema.ts` restores the "malformed schema → error" contract; `reduceErrors()` collapses cfworker's cascading errors back to ajv granularity (a dropped `not`-failure, `additionalProperties: false` duplicates and allOf/`$ref` noise were fixed with 5 regression tests).
- **cfworker enforces `format`** (ajv ran without ajv-formats). Intentional, documented and tested.
- **Schema autoload is opt-in** (`validateAgainstSchema` defaults to `false`) and `compileSchema` carries ReDoS pattern and size guards (the guard once missed brace quantifiers like `(a{1,}){1,}`). Loading the companion schema is async and guarded by a generation counter (a race once let an old schema win).
- **Meta-validation must not over-reject**: a cosmetic non-URI `$id` is accepted (relaxed identifier formats).
