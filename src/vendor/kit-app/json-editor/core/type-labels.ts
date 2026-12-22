// vendored from obsidian-kit@0.161.0, src/apps/json-editor/core/type-labels.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { t } from "../../../kit/i18n";
import type { JsonType } from "../../../kit/json-edit";

/** The six JSON types in menu order — shared by the type popover (`TypeMenu`) and the row menu (`RowMenu`). */
export const JSON_TYPES: readonly JsonType[] = [
  "string",
  "number",
  "boolean",
  "null",
  "object",
  "array",
];

/** Display label per type (in the UI language), shared by both "change type" menus. */
export function typeLabel(type: JsonType): string {
  return t(`type.${type}`);
}
