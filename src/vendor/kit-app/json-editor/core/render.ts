// vendored from obsidian-kit@0.171.2, src/apps/json-editor/core/render.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { t } from "../../../kit/i18n";
import { pathToString } from "../../../kit/json-path";
import type { JsonPath, JsonValue, RenderOptions } from "./types";
import { capText } from "../../../kit/text-clip";

/**
 * Strings longer than this are shown shortened with an expand chip. A tree row
 * should stay one line: at 200 the value still wrapped across four lines in the
 * real UI, which defeated the point. 120 is about one line at the default width.
 */
export const TRUNCATE_AT = 120;

/** The widest floor `.json-string` has in the stylesheet, in `ch`. */
export const VALUE_FLOOR = 32;

type ContainerKind = "object" | "array";

interface ContainerItem {
  segment: string | number;
  value: JsonValue;
}

export function renderTree(value: JsonValue, opts: RenderOptions): HTMLElement {
  const root = opts.makeEl("div");
  root.className = "json-tree-root";
  root.setAttribute("role", "tree");
  root.setAttribute("aria-label", t("a11y.content"));
  renderValue(root, value, opts.rootPath ?? [], 0, opts);
  return root;
}

function renderValue(
  parent: HTMLElement,
  value: JsonValue,
  path: JsonPath,
  depth: number,
  opts: RenderOptions,
): void {
  if (value === null) {
    parent.appendChild(makePrimitive("null", "json-null", path, value, opts));
    return;
  }
  if (typeof value === "boolean") {
    parent.appendChild(makePrimitive(String(value), "json-boolean", path, value, opts));
    return;
  }
  if (typeof value === "number") {
    parent.appendChild(makePrimitive(String(value), "json-number", path, value, opts));
    return;
  }
  if (typeof value === "string") {
    const truncated = value.length > TRUNCATE_AT;
    // Only the DISPLAY text is shortened — `value` stays whole, which is what
    // onValueClick (inline editor) and the copy button receive.
    const shown = capText(value, TRUNCATE_AT);
    const el = makePrimitive(`"${shown}"`, "json-string", path, value, opts);
    // The stylesheet keeps a floor under the value column; a shorter text needs only its own length, quotes included.
    if (shown.length + 2 < VALUE_FLOOR) el.style.setProperty("--jv-text-width", `${String(shown.length + 2)}ch`);
    if (truncated) el.classList.add("json-truncated");
    parent.appendChild(el);
    if (truncated) parent.appendChild(makeExpandChip(el, value, opts));
    return;
  }
  if (Array.isArray(value)) {
    const items: ContainerItem[] = value.map((v, i) => ({ segment: i, value: v }));
    renderContainer(parent, items, path, depth, opts, "array");
    return;
  }
  const obj = value;
  const items: ContainerItem[] = Object.entries(obj).map(([k, v]) => ({ segment: k, value: v }));
  renderContainer(parent, items, path, depth, opts, "object");
}

function makePrimitive(
  text: string,
  cls: string,
  path: JsonPath,
  value: JsonValue,
  opts: RenderOptions,
): HTMLElement {
  const span = opts.makeEl("span");
  span.className = cls;
  span.textContent = text;
  if (!opts.readonly && opts.onValueClick && value !== null) {
    span.classList.add("json-editable");
    span.addEventListener("click", (e) => {
      e.stopPropagation();
      opts.onValueClick?.(path, value);
    });
  } else if (!opts.readonly && value === null) {
    span.title = t("tip.editInSource");
  }
  if (opts.onValueHover) {
    span.addEventListener("mouseenter", () => {
      opts.onValueHover?.(span, path, value);
    });
  }
  return span;
}

function renderContainer(
  parent: HTMLElement,
  items: ContainerItem[],
  path: JsonPath,
  depth: number,
  opts: RenderOptions,
  kind: ContainerKind,
): void {
  const { open, close } = bracketsFor(kind);

  const container = opts.makeEl("div");
  container.className = "json-container";
  if (items.length === 0) container.classList.add("is-empty");
  container.dataset.depth = String(depth);
  container.setAttribute("role", "treeitem");

  // toggle is a direct child of container so toggle.parentElement === container,
  // which also contains json-content as a direct child — this is what the toggle
  // test (and the keyboard-nav toggleContainer helper) expects.
  const toggle = opts.makeEl("span");
  toggle.className = "json-collapse-toggle";
  toggle.appendChild(makeChevron(opts.doc));
  container.appendChild(toggle);

  const openBracket = opts.makeEl("span");
  openBracket.className = "json-bracket";
  openBracket.textContent = open;
  container.appendChild(openBracket);

  const chip = opts.makeEl("span");
  chip.className = "json-collapse-chip";
  chip.textContent = collapseChipLabel(items.length, kind);
  container.appendChild(chip);

  const content = opts.makeEl("div");
  content.className = "json-content";
  content.setAttribute("role", "group");
  const shouldCollapse = opts.autoCollapseDepth !== undefined && depth > opts.autoCollapseDepth;
  if (shouldCollapse) {
    content.classList.add("collapsed");
    container.classList.add("is-collapsed");
    container.setAttribute("aria-expanded", "false");
  } else {
    toggle.classList.add("is-open");
    container.setAttribute("aria-expanded", "true");
  }

  toggle.addEventListener("click", (e) => {
    e.stopPropagation();
    const collapsed = content.classList.toggle("collapsed");
    container.classList.toggle("is-collapsed", collapsed);
    toggle.classList.toggle("is-open", !collapsed);
    container.setAttribute("aria-expanded", String(!collapsed));
    opts.onCollapse?.(path, collapsed);
  });

  items.forEach((item, i) => {
    const row = opts.makeEl("div");
    row.className = "json-row";
    row.setAttribute("role", "treeitem");
    const itemPath = [...path, item.segment];
    row.setAttribute("data-path", pathToString(itemPath));
    if (opts.onPathClick) {
      row.addEventListener("click", () => opts.onPathClick?.(itemPath), true);
    }
    if (opts.markerStyle === "classic") {
      const marker = opts.makeEl("span");
      marker.className = "json-marker";
      marker.textContent = markerFor(i, items.length);
      row.appendChild(marker);
    }
    row.appendChild(keyOrIndexElement(opts.makeEl, item.segment, kind));
    row.appendChild(opts.doc.createTextNode(": "));
    renderValue(row, item.value, itemPath, depth + 1, opts);
    // A branch row lets the phone layout put its children on their own line.
    if (Array.from(row.children).some((c) => c.classList.contains("json-container"))) {
      row.classList.add("json-row-branch");
    }
    if (i < items.length - 1) appendSeparatorComma(row, opts.makeEl);
    content.appendChild(row);
  });

  container.appendChild(content);
  const closeBracket = opts.makeEl("span");
  closeBracket.className = "json-bracket";
  closeBracket.textContent = close;
  container.appendChild(closeBracket);
  parent.appendChild(container);
}

/**
 * Appends the trailing "," of a non-last entry.
 *
 * The comma docks to the value element rather than to the row: `.json-row` is a
 * flex container, so a bare text node would become an anonymous flex item sitting
 * *after* the value's whole box. For a container value that box spans the full
 * width of its children — even when collapsed — which left the comma floating an
 * arbitrary distance to the right of the collapse chip. Inside the container the
 * comma follows the chip (collapsed) or the closing bracket (expanded).
 */
function appendSeparatorComma(row: HTMLElement, makeEl: RenderOptions["makeEl"]): void {
  const comma = makeEl("span");
  comma.className = "json-comma";
  comma.textContent = ",";
  // A truncated string appends a "show more" chip after the value, so the row's
  // last element is not necessarily the value. Skip the chip — it is chrome, and
  // docking the comma behind it would strand it exactly as before 1.10.2.
  let value = row.lastElementChild;
  if (value?.classList.contains("json-more-chip")) value = value.previousElementSibling;
  if (!value) {
    row.appendChild(comma);
    return;
  }
  if (value.classList.contains("json-container")) value.appendChild(comma);
  else value.after(comma);
}

/** The "show more" affordance for a shortened string. */
function makeExpandChip(target: HTMLElement, full: string, opts: RenderOptions): HTMLElement {
  const chip = opts.makeEl("span");
  chip.className = "json-more-chip";
  chip.textContent = t("view.showMore");
  chip.setAttribute("role", "button");
  chip.setAttribute("tabindex", "0");
  chip.setAttribute("aria-label", t("view.showFull"));
  const reveal = (e: Event): void => {
    // Without this the click bubbles into the value span and opens the editor.
    e.stopPropagation();
    target.textContent = `"${full}"`;
    target.classList.remove("json-truncated");
    chip.remove();
  };
  chip.addEventListener("click", reveal);
  chip.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      reveal(e);
    }
  });
  return chip;
}

function bracketsFor(kind: ContainerKind): { open: string; close: string } {
  return kind === "object" ? { open: "{", close: "}" } : { open: "[", close: "]" };
}

function keyOrIndexElement(
  makeEl: RenderOptions["makeEl"],
  segment: string | number,
  kind: ContainerKind,
): HTMLElement {
  if (kind === "object") {
    const keyEl = makeEl("span");
    keyEl.className = "json-key";
    keyEl.textContent = `"${segment}"`;
    return keyEl;
  }
  const idx = makeEl("span");
  idx.className = "json-index";
  idx.textContent = String(segment);
  return idx;
}

function collapseChipLabel(count: number, kind: ContainerKind): string {
  const noun = kind === "object" ? "key" : "item";
  const text = `${count} ${noun}${count === 1 ? "" : "s"}`;
  return kind === "object" ? `{ ${text} }` : `[ ${text} ]`;
}

function makeChevron(doc: Document): SVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 10 10");
  svg.setAttribute("width", "9");
  svg.setAttribute("height", "9");
  const path = doc.createElementNS(NS, "path");
  path.setAttribute("d", "M3 1 L7 5 L3 9");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "2");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  return svg;
}

function markerFor(index: number, length: number): string {
  if (length === 1) return "─";
  if (index === 0) return "┐";
  if (index === length - 1) return "┘";
  return "├";
}
