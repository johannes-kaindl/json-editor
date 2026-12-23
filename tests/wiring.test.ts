// Verdrahtung: die Plugin-Klasse mountet die Kit-App. Die Fachtests liegen im Kit (obsidian-kit `tests/apps/json-editor/`).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildStyles } from "../scripts/build-styles.mjs";
import JsonEditorPlugin from "../src/main";
import { validateCliEnvelope, validateCliStatus } from "../src/vendor/kit/cli-contract";
import { makeFakeApp, runCli } from "./vendor/kit/obsidian-mock";

async function loaded() {
  const app = makeFakeApp();
  app.workspace.onLayoutReady.mockImplementation(() => undefined);
  const plugin = new JsonEditorPlugin(
    app as never,
    { id: "json-editor", name: "JSON Editor", version: "0.0.0" } as never,
  );
  await plugin.onload();
  return plugin as unknown as {
    commands: { id: string }[];
    settingTabs: unknown[];
    cliHandlers: Record<string, unknown>;
    settings: { indent: unknown };
    llm: unknown;
    collapseStates: unknown;
    saveSettings(): Promise<void>;
    persist(): Promise<void>;
  };
}

describe("JsonEditorPlugin (Verdrahtung)", () => {
  it("mountet die Kit-App beim Laden: Befehle, Einstellungs-Tab, Naht für die Treiber", async () => {
    const plugin = await loaded();
    expect(plugin.commands.map((c) => c.id)).toEqual([
      "repair-codeblock",
      "focus-search",
      "undo-edit",
      "redo-edit",
      "toggle-tree-source",
      "collapse-all",
      "expand-all",
      "collapse-to-default-depth",
      "go-to-path",
    ]);
    expect(plugin.settingTabs).toHaveLength(1);
    expect(plugin.settings.indent).toBe(2);
    expect(plugin.llm).toBeTruthy();
    expect(plugin.collapseStates).toEqual({});
    await plugin.saveSettings();
    await plugin.persist();
  });

  it("meldet die CLI-Aktionen an, und der Status ist eine gültige Antwort", async () => {
    const plugin = await loaded();
    expect(Object.keys(plugin.cliHandlers)).toEqual([
      "json-editor:status",
      "json-editor:check",
      "json-editor:search",
      "json-editor:paths",
      "json-editor:set-value",
      "json-editor:validate",
      "json-editor:repair-file",
    ]);
    const answer: unknown = JSON.parse(
      await runCli(plugin, "json-editor:status", { format: "json" }),
    );
    expect(validateCliEnvelope(answer)).toEqual([]);
    expect(validateCliStatus(answer as never)).toEqual([]);
  });

  it("styles.css ist der Stand aus den vendorten Konstanten", () => {
    expect(readFileSync("styles.css", "utf8")).toBe(buildStyles());
  });
});
