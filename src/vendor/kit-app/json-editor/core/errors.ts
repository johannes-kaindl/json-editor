// vendored from obsidian-kit@0.132.0, src/apps/json-editor/core/errors.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { CodedError } from "../../../kit/coded-error";

/** An error of the editing core or the schema compiler that the UI can show in the user's language.
 *  `message` stays the English text (tests, logs, a plain `catch`); `code` names the case and `args` the
 *  values the text mentions, in the order the translations use them (`{0}`, `{1}`). Pure: no Obsidian import. */
export type CoreErrorCode =
  | "keyEmpty"
  | "keyExists"
  | "parentNotObject"
  | "parentNotArray"
  | "cannotDeleteRoot"
  | "cannotRenameRoot"
  | "cannotRenameIndex"
  | "indexOutOfBounds"
  | "keyNotFound"
  | "expectedIndexAt"
  | "expectedKeyAt"
  | "expectedIndexFor"
  | "expectedKeyFor"
  | "cannotDescend"
  | "cannotDeleteFrom"
  | "unsupportedType"
  | "numberTooLarge";

export class CoreError extends CodedError<CoreErrorCode> {
  constructor(code: CoreErrorCode, message: string, args: readonly string[] = []) {
    super(code, message, args);
    this.name = "CoreError";
  }
}
