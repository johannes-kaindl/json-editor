// vendored from obsidian-kit@0.157.1, src/apps/json-editor/core/jsonc.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The `.jsonc` engine is the kit's (code-kit `jsonc-edit`); `jsonc-parser` stays the app's dependency and is handed in here. Pure.
import * as jsoncParser from "jsonc-parser";
import { createJsoncEditor } from "../../../kit/jsonc-edit";

export const jsonc = createJsoncEditor(jsoncParser);
