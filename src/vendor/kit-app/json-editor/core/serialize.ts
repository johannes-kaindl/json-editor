// vendored from obsidian-kit@0.127.1, src/apps/json-editor/core/serialize.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { JsonValue, SerializeOptions } from "./types";

export function serialize(value: JsonValue, opts: SerializeOptions): string {
  const indent = opts.indent;
  if (indent === 0) {
    return JSON.stringify(value);
  }
  return JSON.stringify(value, null, indent);
}
