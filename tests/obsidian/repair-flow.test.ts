import {
  type App,
  type Editor,
  type MarkdownPostProcessorContext,
  MarkdownView,
  Notice,
  TFile,
} from "obsidian";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RepairModalOptions } from "../../src/obsidian/RepairModal";
import { DEFAULT_SETTINGS } from "../../src/obsidian/SettingsTab";
import { repairAtCursor, repairFromBlock } from "../../src/obsidian/repair-flow";
import type { RepairService } from "../../src/obsidian/repair-service";
import { NoticeMock } from "../helpers/mock-obsidian";

let captured: RepairModalOptions | null = null;
vi.mock("../../src/obsidian/RepairModal", () => ({
  RepairModal: class {
    constructor(_app: unknown, opts: RepairModalOptions) {
      captured = opts;
    }
    open(): void {}
  },
}));

const NOTE = ["# T", "", "```json", '{"a": 1,}', "```", "", "after", ""].join("\n");
const service = {
  run: vi.fn(async () => ({ ok: true, text: "{}", facts: null })),
} as unknown as RepairService;

function deps(data: { text: string }, leaves: unknown[] = []) {
  const file = new (TFile as unknown as new (path: string) => TFile)("n.md");
  const app = {
    workspace: { getLeavesOfType: () => leaves.map((view) => ({ view })) },
    vault: {
      getFileByPath: (p: string) => (p === "n.md" ? file : null),
      // der Kit-Schreiber (write-ports) fragt noch so
      getAbstractFileByPath: (p: string) => (p === "n.md" ? file : null),
      read: async () => data.text,
      process: async (_f: TFile, fn: (d: string) => string) => {
        data.text = fn(data.text);
        return data.text;
      },
    },
  } as unknown as App;
  return { app, service, settings: () => DEFAULT_SETTINGS };
}
const ctxFor = (over: Partial<MarkdownPostProcessorContext> = {}): MarkdownPostProcessorContext =>
  ({
    sourcePath: "n.md",
    getSectionInfo: () => ({ lineStart: 2, lineEnd: 4, text: NOTE }),
    ...over,
  }) as MarkdownPostProcessorContext;

describe("repairFromBlock", () => {
  beforeEach(() => {
    captured = null;
    NoticeMock.instances = [];
  });

  it("hands the modal the block's source and error, and runs against the service", async () => {
    repairFromBlock(deps({ text: NOTE }), {
      source: '{"a": 1,}',
      errorMessage: "E",
      lang: "json",
      el: document.createElement("div"),
      ctx: ctxFor(),
    });
    expect(captured).toMatchObject({
      source: '{"a": 1,}',
      errorMessage: "E",
      lang: "json",
    });
    await captured?.run(new AbortController().signal);
    expect(service.run).toHaveBeenCalledWith('{"a": 1,}', "E", "json", expect.any(AbortSignal));
  });

  it("apply replaces only the block content; the rest of the note stays byte-identical", async () => {
    const data = { text: NOTE };
    repairFromBlock(deps(data), {
      source: '{"a": 1,}',
      errorMessage: "E",
      lang: "json",
      el: document.createElement("div"),
      ctx: ctxFor(),
    });
    expect(await captured?.apply('{"a": 1}')).toBe("ok");
    expect(data.text).toBe(NOTE.replace('{"a": 1,}', '{"a": 1}'));
  });

  it("apply refuses and writes nothing when the note changed since the request", async () => {
    const data = { text: NOTE.replace('{"a": 1,}', '{"a": 2,}') };
    const before = data.text;
    repairFromBlock(deps(data), {
      source: '{"a": 1,}',
      errorMessage: "E",
      lang: "json",
      el: document.createElement("div"),
      ctx: ctxFor(),
    });
    expect(await captured?.apply("{}")).toBe("stale");
    expect(data.text).toBe(before);
  });

  it("apply reports a missing file and a block without section info", async () => {
    repairFromBlock(deps({ text: NOTE }), {
      source: "x",
      errorMessage: "E",
      lang: "json",
      el: document.createElement("div"),
      ctx: ctxFor({ sourcePath: "gone.md" }),
    });
    expect(await captured?.apply("{}")).toBe("no-file");
    repairFromBlock(deps({ text: NOTE }), {
      source: "x",
      errorMessage: "E",
      lang: "json",
      el: document.createElement("div"),
      ctx: ctxFor({ getSectionInfo: () => null }),
    });
    expect(await captured?.apply("{}")).toBe("stale");
  });
});

describe("repairFromBlock — writes through the kit's writeBlockBody", () => {
  beforeEach(() => {
    captured = null;
    NoticeMock.instances = [];
  });
  const open = (
    data: { text: string },
    leaves: unknown[] = [],
    lang: "json" | "jsonc" = "json",
  ) => {
    repairFromBlock(deps(data, leaves), {
      source: '{"a": 1,}',
      errorMessage: "E",
      lang,
      el: document.createElement("div"),
      ctx: ctxFor(),
    });
  };

  it("keeps CRLF line endings of a CRLF note, also for a multi-line proposal", async () => {
    const data = { text: NOTE.replace(/\n/g, "\r\n") };
    open(data);
    expect(await captured?.apply('{\n  "a": 1\n}')).toBe("ok");
    expect(data.text).toBe(
      ["# T", "", "```json", "{", '  "a": 1', "}", "```", "", "after", ""].join("\r\n"),
    );
    expect(data.text.replace(/\r\n/g, "")).not.toContain("\n");
  });

  it("trims trailing blank lines of the proposal: no empty line before the closing fence", async () => {
    const data = { text: NOTE };
    open(data);
    expect(await captured?.apply('{"a": 1}\n\n')).toBe("ok");
    expect(data.text).toBe(NOTE.replace('{"a": 1,}', '{"a": 1}'));
  });

  it("refuses when the opening fence on that line is another language", async () => {
    const data = { text: NOTE.replace("```json", "```python") };
    const before = data.text;
    open(data);
    expect(await captured?.apply("{}")).toBe("stale");
    expect(data.text).toBe(before);
  });

  it("writes through the open editor (so Ctrl+Z works) and not through vault.process", async () => {
    const data = { text: NOTE };
    const view = new (
      MarkdownView as unknown as new () => { file: { path: string }; editor: unknown }
    )();
    view.file = { path: "n.md" };
    const replaceRange = vi.fn();
    view.editor = { getValue: () => data.text, replaceRange };
    open(data, [view]);
    expect(await captured?.apply('{"a": 1}')).toBe("ok");
    expect(replaceRange).toHaveBeenCalledTimes(1);
    expect(data.text).toBe(NOTE);
  });

  it("falls back to vault.process in reading mode", async () => {
    const data = { text: NOTE };
    const view = new (
      MarkdownView as unknown as new () => { file: { path: string }; editor: unknown; mode: string }
    )();
    view.file = { path: "n.md" };
    view.mode = "preview";
    const replaceRange = vi.fn();
    view.editor = { getValue: () => data.text, replaceRange };
    open(data, [view]);
    expect(await captured?.apply('{"a": 1}')).toBe("ok");
    expect(replaceRange).not.toHaveBeenCalled();
    expect(data.text).toBe(NOTE.replace('{"a": 1,}', '{"a": 1}'));
  });
});

function editorOf(text: string, line: number) {
  const state = { text };
  const editor = {
    getValue: () => state.text,
    getCursor: () => ({ line, ch: 0 }),
    replaceRange: vi.fn((rep: string, from: { line: number }, to: { line: number }) => {
      const lines = state.text.split("\n");
      lines.splice(from.line, to.line - from.line, ...rep.replace(/\n$/, "").split("\n"));
      state.text = lines.join("\n");
    }),
  };
  return { editor: editor as unknown as Editor, state, spy: editor.replaceRange };
}

describe("repairAtCursor", () => {
  beforeEach(() => {
    captured = null;
    NoticeMock.instances = [];
  });

  it("says so when the cursor is outside a json block", () => {
    repairAtCursor(deps({ text: NOTE }), editorOf(NOTE, 0).editor);
    expect(captured).toBeNull();
    expect(NoticeMock.instances.length).toBe(1);
  });

  it("says so when the block is already valid", () => {
    const ok = NOTE.replace('{"a": 1,}', '{"a": 1}');
    repairAtCursor(deps({ text: ok }), editorOf(ok, 3).editor);
    expect(captured).toBeNull();
    expect(NoticeMock.instances.length).toBe(1);
  });

  it("opens the modal for a broken block and applies through the editor", async () => {
    const { editor, state } = editorOf(NOTE, 3);
    repairAtCursor(deps({ text: NOTE }), editor);
    expect(captured).toMatchObject({ source: '{"a": 1,}', lang: "json" });
    expect(await captured?.apply('{"a": 1}')).toBe("ok");
    expect(state.text).toBe(NOTE.replace('{"a": 1,}', '{"a": 1}'));
  });

  it("does not touch the editor when the text changed meanwhile", async () => {
    const { editor, state, spy } = editorOf(NOTE, 3);
    repairAtCursor(deps({ text: NOTE }), editor);
    state.text = NOTE.replace('{"a": 1,}', '{"a": 9,}');
    expect(await captured?.apply("{}")).toBe("stale");
    expect(spy).not.toHaveBeenCalled();
  });
});
