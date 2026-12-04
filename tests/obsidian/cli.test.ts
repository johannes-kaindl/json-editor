// The plugin's commands at the Obsidian CLI, wired through the real `onload` against the kit mock (`runCli` stands in for the
// CLI). The vault is invented. What only the real CLI can show is not claimed here.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", async () => await import("../vendor/kit/obsidian-mock"));

import JsonEditorPlugin from "../../src/main";
import { validateCliEnvelope, validateCliStatus } from "../../src/vendor/kit/cli-contract";
import { type Plugin, TFile, TFolder, makeFakeApp, runCli } from "../vendor/kit/obsidian-mock";

const COMMANDS = [
  "json-editor:status",
  "json-editor:check",
  "json-editor:search",
  "json-editor:paths",
  "json-editor:set-value",
];
const MANIFEST = { id: "json-editor", name: "JSON Editor", version: "9.9.9" };

const FILES: Record<string, string> = {
  "data/garden.json": '{"name":"Rose","count":3,"ok":true,"gone":null,"tags":["red","rosy"]}\n',
  "data/notes.jsonc": '{\n  // keep this\n  "title": "Rose",\n  "n": 1\n}\n',
  "data/broken.json": '{"apiKey": sk-made-up}',
  "data/big.json": '{"id": 9007199254740993, "name": "x"}',
  "data/empty.json": "",
  "data/twice.jsonc": '{"a": 1, "a": 2}',
  "readme.md": "# not json",
  "twin/a/twin.json": "{}",
  "twin/b/twin.json": "{}",
};

function vault(files: Record<string, string> = FILES) {
  const app = makeFakeApp();
  const entries = new Map<string, TFile | TFolder>();
  const text = new Map<string, string>();
  const writes: string[] = [];
  const root = new TFolder("/");
  for (const [path, content] of Object.entries(files)) {
    entries.set(path, new TFile(path));
    text.set(path, content);
  }
  const all = (): TFile[] => [...entries.values()].filter((e): e is TFile => e instanceof TFile);
  app.vault.getAbstractFileByPath.mockImplementation((p: string) =>
    p === "/" ? root : (entries.get(p) ?? null),
  );
  app.vault.getRoot.mockReturnValue(root);
  app.vault.getFiles.mockImplementation(all);
  app.vault.read.mockImplementation(async (f: TFile) => text.get(f.path) ?? "");
  app.vault.cachedRead.mockImplementation(async (f: TFile) => text.get(f.path) ?? "");
  app.vault.process = vi.fn(async (f: TFile, fn: (t: string) => string) => {
    const next = fn(text.get(f.path) ?? "");
    writes.push(`process ${f.path}`);
    text.set(f.path, next);
    return next;
  });
  app.vault.modify.mockImplementation(async (f: TFile) => {
    writes.push(`modify ${f.path}`);
  });
  app.vault.create.mockImplementation(async (p: string) => {
    writes.push(`create ${p}`);
    return new TFile(p);
  });
  app.vault.adapter.exists.mockImplementation(async (p: string) => entries.has(p));
  app.metadataCache.getFirstLinkpathDest.mockImplementation(
    (name: string) => all().find((f) => f.path === name || f.name === name) ?? null,
  );
  app.workspace.onLayoutReady.mockImplementation(() => undefined);
  return { app, text, writes };
}

async function load(stored: Record<string, unknown> = {}, files?: Record<string, string>) {
  const v = vault(files);
  const plugin = new JsonEditorPlugin(v.app as never, MANIFEST as never);
  const mock = plugin as unknown as Plugin;
  await mock.saveData(stored);
  const saved = vi.spyOn(mock, "saveData");
  await plugin.onload();
  return { ...v, plugin, mock, saved };
}

// biome-ignore lint/suspicious/noExplicitAny: answers are free-form envelopes
type Answer = Record<string, any>;

async function json(plugin: unknown, action: string, params: Record<string, string> = {}) {
  const out = await runCli(plugin, `json-editor:${action}`, { ...params, format: "json" });
  const parsed: unknown = JSON.parse(out);
  expect(validateCliEnvelope(parsed), out).toEqual([]);
  return parsed as Answer;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("cli: what is registered", () => {
  it("onload binds the status command and the four actions", async () => {
    const { mock } = await load();
    expect(Object.keys(mock.cliHandlers)).toEqual(COMMANDS);
    expect(Object.keys(mock.cliHandlers["json-editor:set-value"]?.flags ?? {})).toEqual([
      "at",
      "value",
      "path",
      "file",
      "dry-run",
      "format",
    ]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("on an app without the API the plugin loads and nothing is bound", async () => {
    const v = vault();
    const plugin = new JsonEditorPlugin(v.app as never, MANIFEST as never);
    (plugin as unknown as { registerCliHandler: unknown }).registerCliHandler = undefined;
    await plugin.onload();
    expect((plugin as unknown as Plugin).cliHandlers).toEqual({});
    expect((plugin as unknown as Plugin).commands.length).toBeGreaterThan(0);
  });

  it("status shows settings and switches, never an endpoint address or key", async () => {
    const { mock, writes } = await load({
      endpoints: [{ url: "http://user:made-up-pass@127.0.0.1:9", apiKey: "sk-made-up-token" }],
      validateAgainstSchema: true,
      indent: "\t",
      collapseState: { "data/garden.json": { collapsed: [], at: 1 } },
    });
    const env = await json(mock, "status");
    expect(validateCliStatus(env)).toEqual([]);
    expect(env.data.state).toMatchObject({
      extension_json: true,
      extension_jsonc: true,
      default_mode: "tree",
      indent: "tab",
      schema_validation: true,
      schema_suffix: ".schema.json",
      repair_endpoints_listed: 1,
      json_view_open: false,
    });
    const all = JSON.stringify(env) + (await runCli(mock, "json-editor:status", {}));
    expect(all).not.toContain("made-up");
    expect(all).not.toContain("127.0.0.1");
    expect(writes).toEqual([]);
  });

  it("status says when another plugin holds an extension", async () => {
    const v = vault();
    class Colliding extends JsonEditorPlugin {
      override registerExtensions(exts: string[]): void {
        if (exts.includes("json")) throw new Error("taken");
      }
    }
    const plugin = new Colliding(v.app as never, MANIFEST as never);
    await plugin.onload();
    const env = await json(plugin, "status");
    expect(env.data.state).toMatchObject({ extension_json: false, extension_jsonc: true });
  });
});

describe("cli: errors every action shares", () => {
  for (const action of ["check", "search", "paths", "set-value"]) {
    const extra: Record<string, string> =
      action === "search" ? { query: "a" } : action === "set-value" ? { at: "a", value: "1" } : {};
    it(`${action}: unknown parameter, missing target, absent file, other file type`, async () => {
      const { mock, writes } = await load();
      const bogus = await json(mock, action, { path: "data/garden.json", ...extra, bogus: "1" });
      expect(bogus.error.code).toBe("usage");
      expect((await json(mock, action, extra)).error.code).toBe("usage");
      expect((await json(mock, action, { path: "data/nope.json", ...extra })).error.code).toBe(
        "not-found",
      );
      const md = await json(mock, action, { path: "readme.md", ...extra });
      expect(md.error.code).toBe("usage");
      expect(md.error.message).toContain("not a JSON file");
      const vaultParam = await json(mock, action, {
        path: "data/garden.json",
        ...extra,
        vault: "x",
      });
      expect(vaultParam.error.code).toBe("usage");
      expect(writes).toEqual([]);
    });
  }
});

describe("cli: check", () => {
  it("reports a valid file", async () => {
    const { mock, writes, saved } = await load();
    const env = await json(mock, "check", { path: "data/garden.json" });
    expect(env).toMatchObject({
      ok: true,
      effect: "none",
      data: {
        file: "data/garden.json",
        format: "json",
        valid: true,
        empty: false,
        error: null,
        number_precision_loss: false,
        over_tree_budget: false,
      },
    });
    expect(writes).toEqual([]);
    expect(saved).not.toHaveBeenCalled();
  });

  it("reports a broken file with line and column and without quoting its text", async () => {
    const { mock } = await load();
    const env = await json(mock, "check", { path: "data/broken.json" });
    expect(env.data).toMatchObject({ valid: false, empty: false });
    expect(env.data.error.line).toBe(1);
    expect(JSON.stringify(env)).not.toContain("made-up");
    expect(await runCli(mock, "json-editor:check", { path: "data/broken.json" })).toContain(
      "data/broken.json is not valid JSON",
    );
  });

  it("reports lost number precision, an empty file and JSONC comments", async () => {
    const { mock } = await load();
    expect((await json(mock, "check", { path: "data/big.json" })).data.number_precision_loss).toBe(
      true,
    );
    expect((await json(mock, "check", { path: "data/empty.json" })).data).toMatchObject({
      valid: false,
      empty: true,
      error: null,
    });
    expect((await json(mock, "check", { file: "notes.jsonc" })).data).toMatchObject({
      format: "jsonc",
      valid: true,
    });
  });
});

describe("cli: search and paths", () => {
  it("search lists matching paths, not values, up to the limit", async () => {
    const { mock, writes } = await load();
    const env = await json(mock, "search", { path: "data/garden.json", query: "ro" });
    expect(env.data).toMatchObject({
      total: 2,
      truncated: false,
      json_paths: ["name", "tags[1]"],
    });
    const one = await json(mock, "search", { path: "data/garden.json", query: "ro", limit: "1" });
    expect(one.data).toMatchObject({ total: 2, truncated: true, json_paths: ["name"] });
    expect(writes).toEqual([]);
  });

  it("search refuses an empty query, a bad limit and a broken file", async () => {
    const { mock } = await load();
    const code = async (p: Record<string, string>) => (await json(mock, "search", p)).error.code;
    expect(await code({ path: "data/garden.json" })).toBe("usage");
    expect(await code({ path: "data/garden.json", query: "  " })).toBe("usage");
    expect(await code({ path: "data/garden.json", query: "a", limit: "0" })).toBe("usage");
    expect(await code({ path: "data/broken.json", query: "a" })).toBe("refused");
    expect(await code({ path: "data/empty.json", query: "a" })).toBe("refused");
  });

  it("paths lists the addresses, up to the limit", async () => {
    const { mock, writes } = await load();
    const env = await json(mock, "paths", { path: "data/garden.json", limit: "2" });
    expect(env.data).toMatchObject({ json_paths: ["name", "count"], truncated: true });
    const all = await json(mock, "paths", { path: "data/garden.json" });
    expect(all.data.truncated).toBe(false);
    expect(all.data.json_paths).toContain("tags[0]");
    expect((await json(mock, "paths", { path: "data/broken.json" })).error.code).toBe("refused");
    expect((await json(mock, "paths", { path: "data/garden.json", limit: "x" })).error.code).toBe(
      "usage",
    );
    expect(writes).toEqual([]);
  });
});

describe("cli: set-value", () => {
  it("dry run plans the change and writes nothing", async () => {
    const { mock, writes, text } = await load();
    const env = await json(mock, "set-value", {
      path: "data/garden.json",
      at: "count",
      value: "4",
      "dry-run": "true",
    });
    expect(env).toMatchObject({
      ok: true,
      dry_run: true,
      effect: "none",
      planned: { effect: "changed", paths: ["data/garden.json"] },
    });
    expect(writes).toEqual([]);
    expect(text.get("data/garden.json")).toBe(FILES["data/garden.json"]);
  });

  it("writes a .json file with the indentation of the settings", async () => {
    const { mock, text } = await load({ indent: 4 });
    const env = await json(mock, "set-value", {
      path: "data/garden.json",
      at: "tags[0]",
      value: '"blue"',
    });
    expect(env).toMatchObject({ ok: true, effect: "changed", paths: ["data/garden.json"] });
    expect(JSON.parse(text.get("data/garden.json") ?? "").tags).toEqual(["blue", "rosy"]);
    expect(text.get("data/garden.json")).toContain('\n    "name"');
    expect(JSON.stringify(env)).not.toContain("red");
  });

  it("keeps the comments of a .jsonc file", async () => {
    const { mock, text } = await load();
    await json(mock, "set-value", { path: "data/notes.jsonc", at: "title", value: '"Tulip"' });
    expect(text.get("data/notes.jsonc")).toBe(
      '{\n  // keep this\n  "title": "Tulip",\n  "n": 1\n}\n',
    );
  });

  it("answers unchanged for the value that is there, and does not write", async () => {
    const { mock, writes } = await load();
    const env = await json(mock, "set-value", {
      path: "data/garden.json",
      at: "ok",
      value: "true",
    });
    expect(env).toMatchObject({ ok: true, effect: "unchanged" });
    expect(writes).toEqual([]);
  });

  const bad: [string, Record<string, string>, string][] = [
    ["no at=", { value: "1" }, "usage"],
    ["no value=", { at: "count" }, "usage"],
    ["a value that is not JSON text", { at: "name", value: "Tulip" }, "usage"],
    ["an object as value", { at: "name", value: "{}" }, "usage"],
    ["null as value", { at: "name", value: "null" }, "usage"],
    ["a number the tree refuses", { at: "count", value: "9007199254740993" }, "usage"],
    ["an overflowing number", { at: "count", value: "1e999" }, "usage"],
    ["a path not written canonically", { at: "tags[1x]", value: '"a"' }, "usage"],
    ["a path without a value", { at: "nope", value: "1" }, "not-found"],
    ["an inherited property", { at: "toString", value: "1" }, "not-found"],
    ["another type than the value has", { at: "count", value: '"4"' }, "refused"],
    ["a null value", { at: "gone", value: "1" }, "refused"],
    ["a container", { at: "tags", value: "1" }, "refused"],
    ["the root object", { at: "root", value: "1" }, "refused"],
  ];
  for (const [name, params, code] of bad) {
    it(`refuses ${name} and writes nothing`, async () => {
      const { mock, writes } = await load();
      for (const extra of [{}, { "dry-run": "true" }] as Record<string, string>[]) {
        const env = await json(mock, "set-value", {
          path: "data/garden.json",
          ...params,
          ...extra,
        });
        expect(env.error.code).toBe(code);
      }
      expect(writes).toEqual([]);
    });
  }

  it("refuses a broken, an empty and a precision-losing file, as the tree does", async () => {
    const { mock, writes } = await load();
    for (const [path, at] of [
      ["data/broken.json", "apiKey"],
      ["data/empty.json", "a"],
      ["data/big.json", "name"],
    ]) {
      const env = await json(mock, "set-value", { path, at, value: '"y"' });
      expect(env.error.code, path).toBe("refused");
    }
    expect(writes).toEqual([]);
  });

  it("refuses a .jsonc edit that would not take effect because the key is there twice", async () => {
    const { mock, writes } = await load();
    const env = await json(mock, "set-value", { path: "data/twice.jsonc", at: "a", value: "5" });
    expect(env.error.code).toBe("refused");
    expect(writes).toEqual([]);
  });

  it("needs one file for a name that fits two", async () => {
    const { mock } = await load();
    const env = await json(mock, "set-value", { file: "twin.json", at: "a", value: "1" });
    expect(env.error.code).toBe("usage");
  });
});
