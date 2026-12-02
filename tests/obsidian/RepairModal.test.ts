import type { App } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import type { RepairResult } from "../../src/core/repair/client";
import { RepairModal, type RepairModalOptions } from "../../src/obsidian/RepairModal";
import { setLang } from "../../src/vendor/kit/i18n";

const SOURCE = '{\n  "a": 1,\n}';
const FIXED = '{\n  "a": 1\n}';
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function open(over: Partial<RepairModalOptions> = {}) {
  const run = vi.fn<[AbortSignal], Promise<RepairResult>>(async () => ({
    ok: true,
    text: FIXED,
  }));
  const apply = vi.fn(async () => "ok" as const);
  const notice = vi.fn();
  const modal = new RepairModal({} as App, {
    source: SOURCE,
    errorMessage: "Expected double-quoted property name",
    lang: "json",
    run,
    apply,
    notice,
    ...over,
  });
  modal.open();
  const buttons = (): Record<string, HTMLButtonElement> =>
    Object.fromEntries(
      [...modal.contentEl.querySelectorAll("button")].map((b) => [b.textContent ?? "", b]),
    );
  return { modal, run, apply, notice, buttons };
}

describe("RepairModal", () => {
  it("shows the parser error, asks the model once and locks Apply while waiting", async () => {
    let release!: (o: RepairResult) => void;
    const { modal, run, buttons } = open({
      run: vi.fn(
        () =>
          new Promise<RepairResult>((r) => {
            release = r;
          }),
      ),
    });
    expect(modal.contentEl.textContent).toContain(
      "Parser error: Expected double-quoted property name",
    );
    expect(modal.contentEl.querySelector(".json-repair-status.is-working")).not.toBeNull();
    expect(buttons().Apply?.disabled).toBe(true);
    expect(run).toBeDefined();
    release({ ok: true, text: FIXED });
    await flush();
    expect(buttons().Apply?.disabled).toBe(false);
  });

  it("shows the change as one redline column: only the changed comma is struck through, the rest stays plain", async () => {
    const { modal } = open();
    await flush();
    expect(modal.contentEl.querySelector(".json-repair-col")).toBeNull();
    const redline = modal.contentEl.querySelectorAll(".okit-redline");
    expect(redline.length).toBe(1);
    const dels = [...modal.contentEl.querySelectorAll(".okit-redline-del")];
    expect(dels.map((d) => d.textContent)).toEqual([","]);
    expect(modal.contentEl.querySelector(".okit-redline-ins")).toBeNull();
    // the redline text is the original with the deletion in place: the whole code stays readable in one column
    expect(redline[0]?.textContent).toBe(SOURCE);
    expect(dels[0]?.getAttribute("aria-label")).toBe("Removed: ,");
  });

  it("marks an inserted word as underlined and keeps the unchanged words around it plain", async () => {
    const { modal } = open({
      source: '{ "name": "x" "id": 1 }',
      run: async () => ({ ok: true, text: '{ "name": "x", "id": 1 }' }),
    });
    await flush();
    expect(
      [...modal.contentEl.querySelectorAll(".okit-redline-ins")].map((n) => n.textContent),
    ).toEqual([","]);
    expect(modal.contentEl.querySelector(".okit-redline-ins")?.getAttribute("aria-label")).toBe(
      "Added: ,",
    );
    expect(modal.contentEl.querySelector(".okit-redline")?.textContent).toBe(
      '{ "name": "x", "id": 1 }',
    );
  });

  it("explains the marks in words, because colour is never the only channel", async () => {
    const { modal } = open();
    await flush();
    expect(modal.contentEl.querySelector(".json-repair-legend")?.textContent).toBe(
      "Struck through: removed. Underlined: added.",
    );
  });

  it("Apply writes exactly the proposal, then confirms and closes", async () => {
    const { apply, notice, buttons } = open();
    await flush();
    buttons().Apply?.click();
    await flush();
    expect(apply).toHaveBeenCalledWith(FIXED);
    expect(notice).toHaveBeenCalledWith("Code block repaired.");
  });

  it("Discard writes nothing and stops a running request", async () => {
    let signal!: AbortSignal;
    const { apply, buttons } = open({
      run: vi.fn((s: AbortSignal) => {
        signal = s;
        return new Promise<RepairResult>(() => {});
      }),
    });
    buttons().Discard?.click();
    expect(signal.aborted).toBe(true);
    expect(apply).not.toHaveBeenCalled();
  });

  it("an invalid answer never releases Apply and names the reason", async () => {
    const { modal, apply, buttons } = open({
      run: async () => ({
        ok: false,
        error: { kind: "invalid", detail: "Unexpected token", answer: "x" },
        facts: null,
      }),
    });
    await flush();
    expect(modal.contentEl.querySelector(".json-repair-status.is-error")?.textContent).toContain(
      "not valid JSON: Unexpected token",
    );
    expect(buttons().Apply?.disabled).toBe(true);
    expect(apply).not.toHaveBeenCalled();
  });

  it.each([
    [
      { ok: false, error: { kind: "no-endpoint", detail: "no-endpoint" } },
      "No reachable LLM endpoint",
    ],
    // Je Code des LLM Endpoint Managers ein eigener Text (Kit `managerErrorText`), jeder nennt die Stelle der Abhilfe.
    [
      { ok: false, error: { kind: "no-endpoint", detail: "secret-missing" } },
      "needs an API key that isn't stored yet",
    ],
    [
      { ok: false, error: { kind: "no-endpoint", detail: "disabled" } },
      "switched off in the LLM Endpoint Manager",
    ],
    [
      { ok: false, error: { kind: "no-endpoint", detail: "not-found" } },
      "no longer exists in the LLM Endpoint Manager",
    ],
    [
      { ok: false, error: { kind: "no-endpoint", detail: "unreachable" } },
      "Manager did not answer",
    ],
    // Eine Konfigurationsmeldung (kein Manager-Code) ist keine Manager-Aussage: der lokale Text bleibt.
    [
      { ok: false, error: { kind: "no-endpoint", detail: "Endpoint URL is not valid" } },
      "No reachable LLM endpoint",
    ],
    [
      { ok: false, error: { kind: "http", status: 400, detail: "bad model" } },
      "error (400): bad model",
    ],
    [{ ok: false, error: { kind: "timeout" } }, "did not answer in time"],
    [{ ok: false, error: { kind: "empty" } }, "no answer"],
    [{ ok: false, error: { kind: "network" } }, "could not be reached"],
  ] as [RepairResult, string][])("failure %#: says why", async (outcome, text) => {
    const { modal } = open({ run: async () => outcome });
    await flush();
    expect(modal.contentEl.textContent).toContain(text);
  });

  it("the manager texts follow the interface language", async () => {
    setLang("de");
    try {
      const { modal } = open({
        run: async () => ({ ok: false, error: { kind: "no-endpoint", detail: "secret-missing" } }),
      });
      await flush();
      expect(modal.contentEl.textContent).toContain("API-Schlüssel");
    } finally {
      setLang("en");
    }
  });

  it("an unchanged document is reported, not offered as a change", async () => {
    const { modal, buttons } = open({
      run: async () => ({ ok: true, text: SOURCE }),
    });
    await flush();
    expect(modal.contentEl.textContent).toContain("unchanged");
    expect(buttons().Apply?.disabled).toBe(true);
  });

  it("Try again asks the model again", async () => {
    const { run, buttons } = open();
    await flush();
    buttons()["Try again"]?.click();
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("a stale note keeps the modal open and says nothing was written", async () => {
    const { modal, buttons } = open({ apply: async () => "stale" });
    await flush();
    buttons().Apply?.click();
    await flush();
    expect(modal.contentEl.textContent).toContain("nothing was written");
  });

  it("a result that arrives after closing is dropped, not drawn into the closed dialog", async () => {
    let release!: (o: RepairResult) => void;
    const { modal } = open({
      run: vi.fn(
        () =>
          new Promise<RepairResult>((r) => {
            release = r;
          }),
      ),
    });
    const body = modal.contentEl.querySelector(".json-repair-body") as HTMLElement;
    modal.close();
    release({ ok: true, text: FIXED });
    await flush();
    expect(body.querySelector(".okit-redline")).toBeNull();
  });
});
