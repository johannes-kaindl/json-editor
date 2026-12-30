// vendored from obsidian-kit@0.172.0, src/apps/json-editor/obsidian/repair-service.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App } from "obsidian";
import { type FenceLang, MODE, REPAIR_REDACT_RULES, type RepairResult, runRepair } from "../core/repair/client";
import type { SseTransport } from "../../../kit-obsidian/chat-client";
import { requestUrlTransport } from "../../../kit-obsidian/chat-transport";
import { type LlmConnection, createLlmConnection } from "../../../kit-obsidian/llm-connection";
import type { EndpointConfig } from "../../../kit/endpoint_config";
import { getLang } from "../../../kit/i18n";
import type { BackendId } from "../../../kit/sampling-profiles";
import { repairMaxTokens } from "../../../kit/text-repair";
import type { JsonEditorSettings } from "./SettingsTab";

/** Nahtstellen fuer Tests; im Betrieb bleibt es bei den Vorgaben der Verbindung. */
export interface RepairServiceSeams {
  transport?: SseTransport;
  probe?: (cfg: EndpointConfig) => Promise<boolean>;
  backendOf?: (cfg: EndpointConfig) => Promise<BackendId | null>;
}

/** Alles rund um den LLM-Aufruf der Reparatur. Endpunkt, Modell, Anfrage-Parameter, Client und
 *  Settings-Abschnitte liefert die Kit-Verbindung; hier bleiben die Nachrichten, das Budget und
 *  die Abbildung auf `RepairResult`. */
export class RepairService {
  readonly llm: LlmConnection;
  /** Antwortbudget des naechsten Aufrufs. Die Verbindung liest es ueber `maxTokens`, damit die
   *  Familien-Reserve des Profils greift (ein `overrides.max_tokens` umginge sie). */
  private repairBudget: number | undefined;
  /** Dialog und CLI teilen den Dienst, und die Verbindung liest das Budget erst nach ihrem `await resolve()`:
   *  deshalb läuft je Zeit nur ein Aufruf, sonst bekäme einer das Budget des anderen. */
  private turn: Promise<unknown> = Promise.resolve();

  constructor(
    app: App,
    pluginId: string,
    private readonly settings: () => JsonEditorSettings,
    private readonly save: () => Promise<void>,
    seams: RepairServiceSeams = {},
  ) {
    this.llm = createLlmConnection({
      app,
      pluginId,
      caller: "json-editor",
      capability: "chat",
      // Die Antwort ist ein Dokument, kein Gespraech: Modus „structured“.
      mode: MODE,
      // Zusage der README: der Block geht nur an den eingestellten Endpunkt. Fällt der gewählte aus, wird nichts gesendet.
      strictChoice: true,
      // Ohne Stream, wie bisher: eine volle Completion ueber `requestUrl` statt des XHR-Streams.
      stream: false,
      // `anthropic: true`: Claude als Endpunkt des Managers; die Reparatur fragt ihn mit, die Verbindung baut den Messages-Transport.
      transports: {
        http: seams.transport ?? requestUrlTransport,
        fallback: "none",
        anthropic: true,
      },
      ...(seams.probe ? { probe: seams.probe } : {}),
      ...(seams.backendOf ? { backendOf: seams.backendOf } : {}),
      // Die Antwort wird als JSON aus `content` geparst: ein geschwaerzter, mehrzeiliger
      // Platzhalter (PEM) muss JSON-escaped zurueckkommen.
      restoreContent: "json",
      redact: { rules: REPAIR_REDACT_RULES },
      maxTokens: () => this.repairBudget,
      lang: () => getLang(),
      getSettings: () => {
        const s = this.settings();
        return { endpoints: s.endpoints, choice: s.choice, request: s.request };
      },
      // Erst in die Settings schreiben, dann speichern: die Endpunkt-Liste liest ihre Zeilen danach zurueck.
      persist: (patch) => {
        Object.assign(this.settings(), patch);
        return this.save();
      },
    });
  }

  /** Ein Reparaturlauf. Eine kleine Datei geht ganz an das Modell; bei einer großen schickt der Lauf nur die Zeilen um
   *  den Fehler (`runRepair`), das Ergebnis ist trotzdem der GANZE reparierte Text. Abweichungen meldet die
   *  Verbindung selbst ans Sitzungsprotokoll. */
  async run(
    source: string,
    errorMessage: string,
    lang: FenceLang,
    signal?: AbortSignal,
  ): Promise<RepairResult> {
    return runRepair(source, errorMessage, lang, ({ messages, payload }) => {
      const call = this.turn.then(() => {
        // Das Budget folgt dem Text, der wirklich geht: ein Fenster braucht wenig, das ganze Dokument so viel wie bisher.
        this.repairBudget = repairMaxTokens(payload);
        return this.llm.complete({ messages }, signal ? { signal } : {});
      });
      this.turn = call.catch(() => undefined);
      return call;
    });
  }
}
