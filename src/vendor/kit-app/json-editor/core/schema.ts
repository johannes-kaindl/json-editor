// vendored from obsidian-kit@0.160.0, src/apps/json-editor/core/schema.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Draft-07 validation is the kit's (code-kit `json-schema`); the validator library stays the app's dependency and is handed in here. Pure.
import { Validator } from "@cfworker/json-schema";
import { type SchemaCompileResult, compileSchema as compileWith } from "../../../kit/json-schema";

export type { CompiledSchema, PathError, SchemaCompileResult } from "../../../kit/json-schema";

export function compileSchema(text: string): SchemaCompileResult {
  // `false`: report every error; the constructor's default stops at the first one.
  return compileWith(text, (s) => new Validator(s, "7", false), { now: () => performance.now() });
}
