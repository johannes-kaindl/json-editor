// vendored from obsidian-kit@0.171.0, src/apps/json-editor/obsidian/cli.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The plugin's actions at the Obsidian CLI (`json-editor:<name>`), under the contract of the kit (`cli-actions`).
// Each action translates parameters into the call the tree makes and the result into an answer; parsing, search, the path list and
// the value edit are in `core/`. The answers are English and do not go through the plugin's i18n. Every action takes one `.json` or
// `.jsonc` file of the vault, so the plugin's own settings (endpoints, keys) are out of reach.
import { JsonEditError } from "../../../kit/json-edit";
import { jsonc } from "../core/jsonc";
import { type App, type TFile, normalizePath } from "obsidian";
import { compileSchema } from "../core/schema";
import type { FenceLang, RepairResult } from "../core/repair/client";
import { companionSchemaFile } from "./companion-schema";
import {
  type JsonDocument,
  canHoldInTree,
  editDocumentValue,
  losesNumbers,
  parseDocument,
  valueAtStrict,
} from "../../../kit/json-document";
import { parsePathStr, pathToString, PATH_COLLECT_LIMIT, collectPaths, findMatches } from "../../../kit/json-path";
import { exceedsRenderBudget } from "../core/render-budget";
import { hasNumberRoundtripLoss } from "../../../kit/json-roundtrip";
import type { JsonValue } from "../core/types";
import { cliTargetFile, type CliAction, type CliCall } from "../../../kit-obsidian/cli-actions";
import {
  cliCount,
  CliActionError,
  type CliOutcome,
  cliNumberParam,
  cliStateText,
} from "../../../kit/cli-contract";
import type { JsonEditorSettings } from "./SettingsTab";
import { withoutBom } from "../../../kit-obsidian/guarded-text-file-view";
import { strictText } from "../../../kit/strict-text";

const SEARCH_LIMIT = { fallback: 50, max: 1000 };
const PATHS_LIMIT = { fallback: 100, max: PATH_COLLECT_LIMIT };
const ERROR_LIMIT = 100;

/** One repair run of the plugin's service: the same call the repair dialog makes. */
export type CliRepair = (source: string, errorMessage: string, lang: FenceLang) => Promise<RepairResult>;

/** What the plugin knows beside its settings. */
export interface CliRuntime {
  /** Whether the plugin holds the file extension (another plugin may have claimed it first). */
  extensions: { json: boolean; jsonc: boolean };
  collapseStatesStored: number;
  viewOpen: boolean;
}

/** What `json-editor:status` shows: settings and switches. Of the repair connection only the number of listed endpoints. */
export function cliState(s: JsonEditorSettings, runtime: CliRuntime): Record<string, unknown> {
  return {
    extension_json: runtime.extensions.json,
    extension_jsonc: runtime.extensions.jsonc,
    default_mode: cliStateText(String(s.defaultMode)),
    indent: s.indent === "\t" ? "tab" : cliStateText(String(s.indent)),
    auto_collapse_depth: s.autoCollapseDepth,
    schema_validation: s.validateAgainstSchema,
    schema_suffix: cliStateText(s.companionSchemaSuffix),
    repair_endpoints_listed: s.endpoints.length,
    collapse_states_stored: runtime.collapseStatesStored,
    json_view_open: runtime.viewOpen,
  };
}

const jsonFile = (call: CliCall): TFile =>
  cliTargetFile(call, { noun: "a JSON file", extensions: ["json", "jsonc"], hint: "Give a .json or .jsonc file." });

/** `.JSONC` is JSON with comments too: the extension counts without regard to case. */
const isJsonc = (file: TFile): boolean => file.extension.toLowerCase() === "jsonc";

const documentOf = (file: TFile, text: string): JsonDocument => ({
  text,
  jsonc: isJsonc(file),
});

/** A parser message without the excerpt of the file it may quote (V8 quotes the text around the error, a key included). */
function parserReason(message: string): string {
  const head = (message.split('"')[0] ?? "").replace(/[\s,.:]+$/, "");
  return head === "" ? "invalid JSON" : head;
}

function parsedValue(file: TFile, doc: JsonDocument): JsonValue {
  const result = parseDocument(doc, jsonc);
  if (result.ok) return result.value;
  const where = `line ${result.line}, column ${result.col}: ${parserReason(result.error)}`;
  throw new CliActionError(
    "refused",
    doc.text.trim() === "" ? `${file.path} is empty` : `${file.path} is not valid JSON (${where})`,
    "json-editor:check shows the state of the file.",
  );
}

async function readValue(app: App, call: CliCall): Promise<{ file: TFile; value: JsonValue }> {
  const file = jsonFile(call);
  return { file, value: parsedValue(file, documentOf(file, withoutBom(await app.vault.cachedRead(file)))) };
}

async function check(app: App, call: CliCall): Promise<CliOutcome> {
  const file = jsonFile(call);
  const doc = documentOf(file, withoutBom(await app.vault.cachedRead(file)));
  const result = parseDocument(doc, jsonc);
  const empty = doc.text.trim() === "";
  const lossy = result.ok && losesNumbers(doc, result.value);
  const large = result.ok && exceedsRenderBudget(doc.text, result.value);
  const error =
    result.ok || empty
      ? null
      : { line: result.line, column: result.col, message: parserReason(result.error) };
  const format = doc.jsonc ? "JSONC" : "JSON";
  const summary = result.ok
    ? `${file.path} is valid ${format}.`
    : error === null
      ? `${file.path} is empty.`
      : `${file.path} is not valid ${format} (line ${error.line}, column ${error.column}: ${error.message}).`;
  return {
    summary,
    details: [
      ...(lossy ? ["numbers would change on rewriting: the tree shows this file read-only"] : []),
      ...(large ? ["large file: the app opens it in Source mode"] : []),
    ],
    effect: "none",
    data: {
      file: file.path,
      format: format.toLowerCase(),
      valid: result.ok,
      empty,
      error,
      number_precision_loss: lossy,
      over_tree_budget: large,
    },
  };
}

function required(call: CliCall, name: string): string {
  const raw = call.values[name];
  if (raw === undefined || raw.trim() === "") {
    throw new CliActionError("usage", `parameter "${name}" is required and must not be empty`);
  }
  return raw;
}


async function search(app: App, call: CliCall): Promise<CliOutcome> {
  const query = required(call, "query");
  const limit = cliNumberParam(call.values, "limit", { ...SEARCH_LIMIT, min: 1, whole: true });
  const { file, value } = await readValue(app, call);
  const result = findMatches(value, query, { matchKeys: true, matchValues: true });
  const all = [...result.matches];
  const shown = all.slice(0, limit);
  const cut = shown.length < all.length;
  return {
    summary: `${cliCount(all.length, "match", "matches")} for "${cliStateText(query)}" in ${file.path}${cut ? `, showing ${shown.length}` : ""}.`,
    details: shown,
    effect: "none",
    data: {
      file: file.path,
      total: all.length,
      key_matches: result.counts.keys,
      value_matches: result.counts.values,
      truncated: cut,
      json_paths: shown,
    },
  };
}

async function listPaths(app: App, call: CliCall): Promise<CliOutcome> {
  const limit = cliNumberParam(call.values, "limit", { ...PATHS_LIMIT, min: 1, whole: true });
  const { file, value } = await readValue(app, call);
  const { paths, truncated } = collectPaths(value, limit);
  return {
    summary: `${truncated ? "The first " : ""}${cliCount(paths.length, "path", "paths")} in ${file.path}${truncated ? " (there are more)" : ""}.`,
    details: paths,
    effect: "none",
    data: { file: file.path, truncated, json_paths: paths },
  };
}

const kindOf = (value: JsonValue): string =>
  value === null ? "null" : Array.isArray(value) ? "array" : typeof value;

/** Obsidian reads bytes that are not UTF-8 as replacement characters, and writing the text back would make them permanent. */
async function refuseNotText(app: App, file: TFile): Promise<void> {
  if (strictText(await app.vault.adapter.readBinary(file.path)) !== null) return;
  throw new CliActionError(
    "refused",
    `${file.path} is not UTF-8 text, and writing it would destroy characters`,
    "Convert the file to UTF-8 first.",
  );
}

/** The parameters of `set-value`, checked before the file is read. */
function editRequest(call: CliCall): { at: string; next: string | number | boolean } {
  const at = required(call, "at");
  const raw = required(call, "value");
  if (pathToString(parsePathStr(at)) !== at) {
    throw new CliActionError(
      "usage",
      "at= is not a path in the form this plugin writes",
      'Take it from json-editor:paths or json-editor:search, such as name, tags[1] or ["a key"].',
    );
  }
  let next: JsonValue;
  try {
    next = JSON.parse(raw) as JsonValue;
  } catch {
    throw new CliActionError(
      "usage",
      "value= is not JSON text",
      "A text goes in double quotes inside the shell quotes: value='\"text\"'.",
    );
  }
  if (typeof next !== "string" && typeof next !== "number" && typeof next !== "boolean") {
    throw new CliActionError("usage", "value= has to be a text, a number, true or false");
  }
  if (!canHoldInTree(next) || hasNumberRoundtripLoss(raw)) {
    throw new CliActionError(
      "usage",
      "value= is a number that cannot be stored without changing it",
      "Edit it in Source mode in the app.",
    );
  }
  return { at, next };
}

interface PlannedEdit {
  /** The new text of the file, or null when the value is already there. */
  text: string | null;
  type: string;
}

/** The edit the tree would make, on the text as it is now. Everything the tree does not allow is refused here. */
function plannedEdit(
  file: TFile,
  source: string,
  request: { at: string; next: string | number | boolean },
  settings: JsonEditorSettings,
): PlannedEdit {
  const { at, next } = request;
  const doc = documentOf(file, source);
  const value = parsedValue(file, doc);
  if (losesNumbers(doc, value)) {
    throw new CliActionError(
      "refused",
      `${file.path} holds numbers that would change on rewriting, so the tree shows it read-only`,
      "Edit it in Source mode in the app.",
    );
  }
  const path = parsePathStr(at);
  const current = valueAtStrict(value, path);
  if (current === undefined) {
    throw new CliActionError(
      "not-found",
      `no value at ${at} in ${file.path}`,
      "json-editor:paths lists the paths.",
    );
  }
  const type = kindOf(current);
  if (current === null || typeof current === "object") {
    throw new CliActionError(
      "refused",
      `the value at ${at} is ${type === "null" ? "null" : `an ${type}`}, which the value editor of the tree does not edit`,
      "Change its type or its entries in the app.",
    );
  }
  if (typeof current !== typeof next) {
    throw new CliActionError(
      "refused",
      `the value at ${at} is a ${type}, and an edit keeps the type`,
      "Change the type in the app.",
    );
  }
  if (current === next) return { text: null, type };
  let edited: ReturnType<typeof editDocumentValue>;
  try {
    edited = editDocumentValue(doc, value, path, next, settings.indent, jsonc);
  } catch (e) {
    if (!(e instanceof JsonEditError)) throw e;
    throw new CliActionError("refused", `${file.path}: ${e.message}`, "Edit it in Source mode in the app.");
  }
  if (valueAtStrict(edited.value, path) !== next) {
    throw new CliActionError(
      "refused",
      `the edit at ${at} would not take effect; the key may be in ${file.path} more than once`,
      "Edit it in Source mode in the app.",
    );
  }
  return { text: edited.text, type };
}

function editOutcome(file: TFile, at: string, edit: PlannedEdit, preview: boolean): CliOutcome {
  const data = { file: file.path, at, type: edit.type };
  if (edit.text === null) {
    return { summary: `${file.path} already has this value at ${at}.`, effect: "unchanged", data };
  }
  return {
    summary: `${preview ? "Would set" : "Set"} the ${edit.type} at ${at} in ${file.path}.`,
    details:
      !isJsonc(file)
        ? [
            "A .json file is written again with the indentation of the settings, as after an edit in the tree.",
          ]
        : [],
    effect: "changed",
    paths: [file.path],
    data,
  };
}

/** The schema to hold the file against: `target=`, else the companion file of the settings, which only counts with validation on. */
function schemaFileOf(app: App, call: CliCall, file: TFile, settings: JsonEditorSettings): TFile {
  const named = call.values["target"];
  if (named !== undefined && named.trim() !== "") {
    const found = app.vault.getFileByPath(normalizePath(named));
    if (found === null) throw new CliActionError("not-found", `no file at target=${cliStateText(named)}`);
    return found;
  }
  if (!settings.validateAgainstSchema) {
    throw new CliActionError("refused", "schema validation is off in the settings", "Name the schema file with target=.");
  }
  const sibling = companionSchemaFile(app, file.path, settings.companionSchemaSuffix);
  if (sibling === null) {
    throw new CliActionError("not-found", `${file.path} has no companion schema file`, "Name the schema file with target=.");
  }
  return sibling;
}

async function validate(app: App, call: CliCall, settings: JsonEditorSettings): Promise<CliOutcome> {
  const file = jsonFile(call);
  const schemaFile = schemaFileOf(app, call, file, settings);
  const value = parsedValue(file, documentOf(file, withoutBom(await app.vault.cachedRead(file))));
  const compiled = compileSchema(withoutBom(await app.vault.cachedRead(schemaFile)), "keyword");
  if (!compiled.ok) {
    // Without the parser's message: it can quote the file.
    throw new CliActionError("refused", `${schemaFile.path} cannot be used as a JSON Schema (${compiled.errorCode ?? "not usable"})`);
  }
  const all = compiled.schema.validate(value);
  // A sentence instead of a keyword means the schema could not be applied at all; it can quote too.
  const errors = all
    .slice(0, ERROR_LIMIT)
    .map((e) => ({ at: pathToString(e.path), keyword: e.message.startsWith("Schema could not be applied") ? "not-applied" : e.message }));
  const cut = errors.length < all.length;
  return {
    summary:
      all.length === 0
        ? `${file.path} matches ${schemaFile.path}.`
        : `${cliCount(all.length, "error", "errors")} in ${file.path} against ${schemaFile.path}${cut ? `, showing ${errors.length}` : ""}.`,
    details: errors.map((e) => `${e.at}: ${e.keyword}`),
    effect: "none",
    data: { file: file.path, schema: schemaFile.path, valid: all.length === 0, total: all.length, truncated: cut, errors },
  };
}

/** The lines a proposal would replace, without their text: everything between the common first and last lines. */
function changedRange(before: string, after: string): { first_line: number; lines_removed: number; lines_added: number } {
  const a = before.split("\n");
  const b = after.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return { first_line: head + 1, lines_removed: a.length - head - tail, lines_added: b.length - head - tail };
}

/** What the repair dialog would propose. Asks the model, writes nothing, and answers without the text of the file. */
async function repairPreview(app: App, call: CliCall, repair: CliRepair): Promise<CliOutcome> {
  const file = jsonFile(call);
  const source = withoutBom(await app.vault.cachedRead(file));
  const parsed = parseDocument(documentOf(file, source), jsonc);
  if (parsed.ok) return { summary: `${file.path} already parses.`, effect: "unchanged", data: { file: file.path } };
  if (source.trim() === "") throw new CliActionError("refused", `${file.path} is empty`);
  const result = await repair(source, parsed.error, isJsonc(file) ? "jsonc" : "json");
  if (!result.ok) {
    // Only the kind (and the HTTP status): the detail of a connection error can carry an address.
    const status = result.error.kind === "http" ? ` ${result.error.status}` : "";
    throw new CliActionError(
      result.error.kind === "no-endpoint" ? "refused" : "failed",
      `the repair run gave no result (${result.error.kind}${status})`,
      "The repair dialog of the app says more.",
    );
  }
  if (result.text.trim() === source.trim()) {
    return { summary: `The model proposes no change to ${file.path}.`, effect: "unchanged", data: { file: file.path } };
  }
  const range = changedRange(source.trimEnd(), result.text.trimEnd());
  return {
    summary: `The model proposes a repair of ${file.path} from line ${range.first_line} (${range.lines_removed} removed, ${range.lines_added} added).`,
    details: ["Review and apply it in the app: the repair button above the file."],
    effect: "changed",
    paths: [file.path],
    data: { file: file.path, ...range },
  };
}

/** The actions of this plugin. `current` gives the settings at the time of a call. */
export function jsonCliActions(current: () => JsonEditorSettings, repair: CliRepair): CliAction[] {
  const target = ["path", "file"] as const;
  const oneFile = "(path= or file= is required)";
  return [
    {
      name: "check",
      description: `Check one .json or .jsonc file: whether it parses, and whether the tree would show it read-only or as source ${oneFile}.`,
      writes: false,
      scope: target,
      run: (call) => check(call.app, call),
    },
    {
      name: "search",
      description: `Search keys and values of one JSON file; answers the matching paths, not the values ${oneFile}.`,
      writes: false,
      scope: target,
      params: [
        {
          name: "query",
          value: "<text>",
          description: "Text to look for, upper and lower case alike",
          required: true,
        },
        {
          name: "limit",
          value: "<n>",
          description: `How many paths to list (default ${SEARCH_LIMIT.fallback}, at most ${SEARCH_LIMIT.max})`,
        },
      ],
      run: (call) => search(call.app, call),
    },
    {
      name: "paths",
      description: `List the paths in one JSON file, in document order ${oneFile}.`,
      writes: false,
      scope: target,
      params: [
        {
          name: "limit",
          value: "<n>",
          description: `How many paths to list (default ${PATHS_LIMIT.fallback}, at most ${PATHS_LIMIT.max})`,
        },
      ],
      run: (call) => listPaths(call.app, call),
    },
    {
      name: "set-value",
      description: `Set one text, number or true/false value in one JSON file, keeping its type, as the value editor of the tree does ${oneFile}.`,
      writes: true,
      dryRun: true,
      scope: target,
      params: [
        {
          name: "at",
          value: "<json-path>",
          description: "Path of the value inside the file, as paths and search write it",
          required: true,
        },
        {
          name: "value",
          value: "<json>",
          description: "The new value as JSON text; a text needs its double quotes",
          required: true,
        },
      ],
      preview: async (call) => {
        const request = editRequest(call);
        const file = jsonFile(call);
        await refuseNotText(call.app, file);
        const edit = plannedEdit(file, await call.app.vault.read(file), request, current());
        return editOutcome(file, request.at, edit, true);
      },
      run: async (call) => {
        const request = editRequest(call);
        const file = jsonFile(call);
        const settings = current();
        await refuseNotText(call.app, file);
        let edit = plannedEdit(file, await call.app.vault.read(file), request, settings);
        if (edit.text !== null) {
          // Planned again on the text `process` hands over, so a change in between is judged and not overwritten.
          await call.app.vault.process(file, (source) => {
            edit = plannedEdit(file, source, request, settings);
            return edit.text ?? source;
          });
        }
        return editOutcome(file, request.at, edit, false);
      },
    },
    {
      name: "validate",
      description: `Check one JSON file against a JSON Schema (draft-07): target=, else its companion schema file, which needs validation on ${oneFile}.`,
      writes: false,
      scope: target,
      params: [{ name: "target", value: "<schema-path>", description: "The schema file to validate against" }],
      run: (call) => validate(call.app, call, current()),
    },
    {
      name: "repair-file",
      description: `Preview how the repair by the language model would change a JSON file that does not parse; the file goes to the configured endpoint. Applying is only possible in the app ${oneFile}.`,
      writes: true,
      dryRun: true,
      review: true,
      scope: target,
      preview: (call) => repairPreview(call.app, call, repair),
      run: () => {
        throw new CliActionError("needs-review", "a repair is applied in the app only");
      },
    },
  ];
}
