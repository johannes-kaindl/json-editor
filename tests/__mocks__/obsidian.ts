// Vitest mock for Obsidian. Implements the subset of the API used by adapters
// and their tests. Mirrors the public shapes from obsidian.d.ts; behavior is
// minimal but observable.

export type App = Record<string, unknown>;
export interface WorkspaceLeaf {
  app: App;
}
export interface PluginManifest {
  id: string;
  name: string;
  version: string;
}
export interface MarkdownPostProcessorContext {
  sourcePath: string;
  getSectionInfo(el: HTMLElement): { lineStart: number; lineEnd: number; text: string } | null;
}

export class Plugin {
  app: App;
  manifest: PluginManifest;
  views: Record<string, (leaf: WorkspaceLeaf) => unknown> = {};
  postprocessors: Record<string, (...args: unknown[]) => unknown> = {};
  settingTabs: PluginSettingTab[] = [];
  commands: unknown[] = [];
  storedData: unknown = null;
  constructor(app: App, manifest: PluginManifest) {
    this.app = app;
    this.manifest = manifest;
  }
  registerView(type: string, factory: (leaf: WorkspaceLeaf) => unknown) {
    this.views[type] = factory;
  }
  registerExtensions(_extensions: string[], _viewType: string) {}
  registerMarkdownCodeBlockProcessor(
    lang: string,
    handler: (src: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => void,
  ) {
    this.postprocessors[lang] = handler as (...args: unknown[]) => unknown;
  }
  markdownPostProcessors: Array<(el: HTMLElement, ctx: MarkdownPostProcessorContext) => void> = [];
  registerMarkdownPostProcessor(
    handler: (el: HTMLElement, ctx: MarkdownPostProcessorContext) => void,
  ) {
    this.markdownPostProcessors.push(handler);
    return handler;
  }
  addSettingTab(tab: PluginSettingTab) {
    this.settingTabs.push(tab);
  }
  addCommand(cmd: unknown) {
    this.commands.push(cmd);
  }
  loadData(): Promise<unknown> {
    return Promise.resolve(this.storedData);
  }
  saveData(data: unknown): Promise<void> {
    this.storedData = data;
    return Promise.resolve();
  }
}

export class PluginSettingTab {
  app: App;
  plugin: Plugin;
  containerEl: HTMLElement;
  constructor(app: App, plugin: Plugin) {
    this.app = app;
    this.plugin = plugin;
    this.containerEl = document.createElement("div");
  }
  display() {}
  hide() {}
}

export class TextFileView {
  app: App;
  data = "";
  contentEl: HTMLElement;
  actionsEl: HTMLElement;
  scope: Scope | null = null;
  saveCount = 0;
  constructor(public leaf: WorkspaceLeaf) {
    this.app = (leaf as unknown as { app: App }).app;
    this.contentEl = document.createElement("div");
    this.actionsEl = document.createElement("div");
  }
  addAction(icon: string, title: string, callback: (evt: MouseEvent) => void): HTMLElement {
    const btn = document.createElement("button");
    btn.setAttribute("aria-label", title);
    btn.dataset.icon = icon;
    btn.addEventListener("click", (e) => callback(e as MouseEvent));
    this.actionsEl.appendChild(btn);
    return btn;
  }
  async onOpen(): Promise<void> {}
  async onClose(): Promise<void> {}
  getViewData(): string {
    return this.data;
  }
  setViewData(data: string, _clear: boolean): void {
    this.data = data;
  }
  clear(): void {
    this.data = "";
  }
  requestSave(): void {
    this.saveCount += 1;
  }
  getViewType(): string {
    return "";
  }
}

export class Modal {
  contentEl: HTMLElement = document.createElement("div");
  titleEl: HTMLElement = document.createElement("div");
  modalEl: HTMLElement = document.createElement("div");
  constructor(public app: unknown) {}
  open(): void {
    this.onOpen();
  }
  close(): void {
    this.onClose();
  }
  onOpen(): void {}
  onClose(): void {}
}

export class ButtonComponent {
  buttonEl: HTMLButtonElement = document.createElement("button");
  constructor(containerEl?: HTMLElement) {
    containerEl?.appendChild(this.buttonEl);
  }
  setButtonText(text: string): this {
    this.buttonEl.textContent = text;
    return this;
  }
  setCta(): this {
    this.buttonEl.classList.add("mod-cta");
    return this;
  }
  setDisabled(disabled: boolean): this {
    this.buttonEl.disabled = disabled;
    return this;
  }
  onClick(cb: () => void): this {
    this.buttonEl.addEventListener("click", cb);
    return this;
  }
}

export abstract class AbstractInputSuggest<T> {
  constructor(
    public app: unknown,
    public inputEl: HTMLInputElement,
  ) {}
  abstract getSuggestions(query: string): T[];
  abstract renderSuggestion(item: T, el: HTMLElement): void;
  abstract selectSuggestion(item: T, evt: MouseEvent | KeyboardEvent): void;
  setValue(_v: string): void {}
  close(): void {}
}

export const moment = { locale: (): string => "en" };
/** Oberflächensprache; folgt `moment.locale`, damit ein Spion darauf die Sprache eines Tests setzt. */
export const getLanguage = (): string => moment.locale();

export class TFile {
  constructor(public path: string) {}
}

/** Used by obsidian-kit `resolveLinkTarget` (folder check for a link that finds no file). */
export class TFolder {
  constructor(public path: string) {}
}

type KeymapHandler = (...args: unknown[]) => unknown;
export class Scope {
  keys: Array<{ modifiers: string[] | null; key: string | null; handler: KeymapHandler }> = [];
  constructor(public parent?: Scope) {}
  register(modifiers: string[] | null, key: string | null, handler: KeymapHandler): KeymapHandler {
    this.keys.push({ modifiers, key, handler });
    return handler;
  }
  unregister(_handler: unknown): void {}
}

export function normalizePath(path: string): string {
  return path
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/$/, "")
    .trim();
}

export class Notice {
  static instances: Notice[] = [];
  constructor(
    public message: string,
    public timeout?: number,
  ) {
    Notice.instances.push(this);
  }
  hide(): void {}
}

export class Setting {
  settingEl: HTMLElement;
  nameValue = "";
  descValue = "";
  constructor(public containerEl: HTMLElement) {
    this.settingEl = document.createElement("div");
    containerEl.appendChild(this.settingEl);
  }
  setName(name: string): this {
    this.nameValue = name;
    return this;
  }
  setDesc(desc: string): this {
    this.descValue = desc;
    return this;
  }
  setHeading(): this {
    return this;
  }
  addText(cb: (text: TextComponent) => void): this {
    const c = new TextComponent();
    this.settingEl.appendChild(c.inputEl);
    cb(c);
    return this;
  }
  addDropdown(cb: (dd: DropdownComponent) => void): this {
    const c = new DropdownComponent();
    this.settingEl.appendChild(c.selectEl);
    cb(c);
    return this;
  }
  addToggle(cb: (t: ToggleComponent) => void): this {
    const c = new ToggleComponent();
    this.settingEl.appendChild(c.toggleEl);
    cb(c);
    return this;
  }
  addButton(cb: (b: ButtonComponent) => void): this {
    const c = new ButtonComponent();
    this.settingEl.appendChild(c.buttonEl);
    cb(c);
    return this;
  }
  addExtraButton(cb: (b: ExtraButtonComponent) => void): this {
    const c = new ExtraButtonComponent();
    this.settingEl.appendChild(c.extraEl);
    cb(c);
    return this;
  }
}

export class ExtraButtonComponent {
  extraEl: HTMLElement = document.createElement("div");
  setIcon(icon: string): this {
    this.extraEl.dataset.icon = icon;
    return this;
  }
  setTooltip(tip: string): this {
    this.extraEl.setAttribute("aria-label", tip);
    return this;
  }
  onClick(handler: () => void): this {
    this.extraEl.addEventListener("click", handler);
    return this;
  }
}

export class TextComponent {
  inputEl: HTMLInputElement = document.createElement("input");
  changeHandlers: Array<(v: string) => void> = [];
  setPlaceholder(text: string): this {
    this.inputEl.placeholder = text;
    return this;
  }
  setValue(v: string): this {
    this.inputEl.value = v;
    return this;
  }
  onChange(cb: (v: string) => void): this {
    this.changeHandlers.push(cb);
    return this;
  }
}
export class DropdownComponent {
  selectEl: HTMLSelectElement = document.createElement("select");
  changeHandlers: Array<(v: string) => void> = [];
  addOption(value: string, display: string): this {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = display;
    this.selectEl.appendChild(opt);
    return this;
  }
  setValue(v: string): this {
    this.selectEl.value = v;
    return this;
  }
  onChange(cb: (v: string) => void): this {
    this.changeHandlers.push(cb);
    this.selectEl.addEventListener("change", () => cb(this.selectEl.value));
    return this;
  }
}
export class ToggleComponent {
  toggleEl: HTMLElement = document.createElement("div");
  value = false;
  changeHandlers: Array<(v: boolean) => void> = [];
  setValue(v: boolean): this {
    this.value = v;
    return this;
  }
  onChange(cb: (v: boolean) => void): this {
    this.changeHandlers.push(cb);
    return this;
  }
}

export const Platform = {
  isMobile: false,
  isPhone: false,
  isTablet: false,
  isDesktop: true,
};

export function setIcon(el: HTMLElement, iconId: string): void {
  el.dataset.icon = iconId;
}

export class MenuItem {
  titleText = "";
  iconName = "";
  disabled = false;
  warning = false;
  clickHandler: (() => void) | null = null;
  submenu: Menu | null = null;
  setTitle(t: string): this {
    this.titleText = t;
    return this;
  }
  setIcon(i: string): this {
    this.iconName = i;
    return this;
  }
  setDisabled(d: boolean): this {
    this.disabled = d;
    return this;
  }
  setWarning(w: boolean): this {
    this.warning = w;
    return this;
  }
  onClick(cb: () => void): this {
    this.clickHandler = cb;
    return this;
  }
  setSubmenu(): Menu {
    this.submenu = new Menu();
    return this.submenu;
  }
}

export class Menu {
  static instances: Menu[] = [];
  items: MenuItem[] = [];
  separatorCount = 0;
  shown = false;
  constructor() {
    Menu.instances.push(this);
  }
  addItem(cb: (item: MenuItem) => void): this {
    const item = new MenuItem();
    cb(item);
    this.items.push(item);
    return this;
  }
  addSeparator(): this {
    this.separatorCount += 1;
    return this;
  }
  showAtMouseEvent(_e: MouseEvent): this {
    this.shown = true;
    return this;
  }
  showAtPosition(_p: { x: number; y: number }): this {
    this.shown = true;
    return this;
  }
  hide(): this {
    this.shown = false;
    return this;
  }
}

export class SuggestModal<T> {
  app: unknown;
  limit = 50;
  emptyStateText = "";
  constructor(app: unknown) {
    this.app = app;
  }
  setPlaceholder(_text: string): void {}
  open(): void {}
  close(): void {}
  getSuggestions(_query: string): T[] {
    return [];
  }
  renderSuggestion(_item: T, _el: HTMLElement): void {}
  onChooseSuggestion(_item: T, _evt: MouseEvent | KeyboardEvent): void {}
}

/** Nur so viel, wie `write-ports` braucht: eine Markdown-Ansicht mit Datei, Editor und Modus. */
export class MarkdownView {
  file: { path: string } | null = null;
  editor: unknown = null;
  mode: "source" | "preview" = "source";
  getMode(): "source" | "preview" {
    return this.mode;
  }
}
