// vendored from obsidian-kit@0.167.0, src/apps/json-editor/core/schema.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Draft-07 validation is the kit's (code-kit `json-schema`); the validator library stays the app's dependency and is handed in here. Pure.
import { Validator } from "@cfworker/json-schema";
import { type SchemaCompileResult, compileSchema as compileWith } from "../../../kit/json-schema";

export type { CompiledSchema, PathError, SchemaCompileResult } from "../../../kit/json-schema";

/** `report: "keyword"`: an error's message is only the schema keyword that failed. The engine's sentence quotes values of the
 *  file and of the schema, which an answer at the command line leaves out. */
export function compileSchema(text: string, report: "message" | "keyword" = "message"): SchemaCompileResult {
  // `false`: report every error; the constructor's default stops at the first one.
  const engine = (s: object | boolean) => {
    const validator = new Validator(s, "7", false);
    if (report === "message") return validator;
    return {
      validate: (value: unknown) => {
        const { valid, errors } = validator.validate(value);
        return { valid, errors: errors.map((e) => ({ ...e, error: e.keyword })) };
      },
    };
  };
  return compileWith(text, engine, { now: () => performance.now() });
}
