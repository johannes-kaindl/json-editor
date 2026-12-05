import { Plugin } from "obsidian";
import { mountJsonEditor } from "./vendor/kit-app/json-editor";

/** Alles Fachliche liegt im Kit (`obsidian-kit` `src/apps/json-editor/`, vendort unter `src/vendor/kit-app/`); dieses Plugin ruft nur den Einstieg. */
export default class JsonEditorPlugin extends Plugin {
  async onload(): Promise<void> {
    await mountJsonEditor(this);
  }
}
