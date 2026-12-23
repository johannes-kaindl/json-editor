// vendored from obsidian-kit@0.164.1, src/apps/json-editor/obsidian/clipboard.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { pathToString } from "../../../kit/json-path";
import type { JsonPath, JsonValue } from "../core/types";
import { copyToClipboard } from "../../../kit-obsidian/clipboard";

export function copyJsonValue(value: JsonValue, onCopied?: () => void): void {
  void copyToClipboard(JSON.stringify(value, null, 2), { onCopied });
}

export function copyJsonPath(path: JsonPath, onCopied?: () => void): void {
  void copyToClipboard(pathToString(path), { onCopied });
}
