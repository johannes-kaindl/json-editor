// vendored from code-kit@0.131.1, src/ts/pure/jsonc-edit.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: json-editor `core/jsonc.ts` (Welle 48, D28). Edits of a JSON file with comments that work on the SOURCE TEXT, so comments and
// layout survive. The parser is a port with the shape of Microsoft's `jsonc-parser` (`createJsoncEditor(jsoncParser)`), so that the kit
// has no runtime dependency. Values, keys and appended entries go through the parser's `modify`; deleting and moving are done here,
// because `modify` takes neighbouring comments with it.
//
// Every written text is parsed again and compared with what the same edit does to the parsed value (`json-edit`): when they differ, the
// operation throws `unsafeEdit` and returns no text. A key that occurs twice on the path of an operation is refused (`keyAmbiguous`):
// removing or renaming the copy that counts would bring the hidden one back, and which of the two the author means is not known.
//
// Which comment belongs to an entry: comment lines directly above it (a blank line severs that bond) and comments on the same line behind
// it. Those move and go with the entry; every other comment stays where it is.
import { detectJsonIndent } from "./json-indent";
import {
  addArrayItem, addObjectKey, changeType, deleteAt, editValue, emptyJsonValue, JsonEditError, jsonTypeOf, moveArrayItem, renameKey,
  type JsonType,
} from "./json-edit";
import type { JsonParseResult } from "./json-document";
import { offsetToLineCol } from "./json-error-position";
import type { JsonPath } from "./json-path";
import type { JsonValue } from "./json-value";
import { detectEol } from "./text-window";

export interface JsoncNode {
  type: string;
  offset: number;
  length: number;
  value?: unknown;
  children?: JsoncNode[];
}

export interface JsoncTextEdit {
  offset: number;
  length: number;
  content: string;
}

export interface JsoncFormatting {
  insertSpaces: boolean;
  tabSize: number;
  eol: string;
}

/** The functions of `jsonc-parser` this module uses: `import * as jsoncParser from "jsonc-parser"` fits. */
export interface JsoncParserPort {
  parseTree(
    text: string,
    errors?: { error: number; offset: number; length: number }[],
    options?: { allowTrailingComma?: boolean; disallowComments?: boolean },
  ): JsoncNode | undefined;
  findNodeAtLocation(root: JsoncNode, path: (string | number)[]): JsoncNode | undefined;
  modify(
    text: string,
    path: (string | number)[],
    value: unknown,
    options: { formattingOptions?: JsoncFormatting; isArrayInsertion?: boolean },
  ): JsoncTextEdit[];
  format(text: string, range: { offset: number; length: number }, options: JsoncFormatting & { keepLines?: boolean }): JsoncTextEdit[];
  printParseErrorCode(code: number): string;
}

export interface JsoncEditor {
  /** Comments and trailing commas are allowed. */
  parse: (text: string) => JsonParseResult;
  editValue: (src: string, path: JsonPath, newValue: JsonValue) => string;
  addObjectKey: (src: string, parentPath: JsonPath, key: string, value: JsonValue) => string;
  addArrayItem: (src: string, parentPath: JsonPath, value: JsonValue) => string;
  /** A path that is not there changes nothing. */
  deleteAt: (src: string, path: JsonPath) => string;
  renameKey: (src: string, path: JsonPath, newKey: string) => string;
  changeType: (src: string, path: JsonPath, newType: JsonType) => string;
  moveArrayItem: (src: string, arrayPath: JsonPath, fromIdx: number, toIdx: number) => string;
  /** `toPos` counts the keys in the order of the text. */
  moveObjectKey: (src: string, objectPath: JsonPath, key: string, toPos: number) => string;
}

const PARSE_OPTS = { allowTrailingComma: true, disallowComments: false } as const;

type Token = { kind: "ws" | "line" | "block" | "comma"; text: string };

/** The whitespace, comments and commas between two entries, or null when something else stands there. Linear. */
function tokenize(gap: string): Token[] | null {
  const out: Token[] = [];
  let i = 0;
  while (i < gap.length) {
    const c = gap.charAt(i);
    let end = i + 1;
    let kind: Token["kind"];
    if (c === ",") kind = "comma";
    else if (c === "/" && gap[i + 1] === "/") {
      kind = "line";
      while (end < gap.length && gap[end] !== "\n" && gap[end] !== "\r") end++;
    } else if (c === "/" && gap[i + 1] === "*") {
      kind = "block";
      const close = gap.indexOf("*/", i + 2);
      if (close === -1) return null;
      end = close + 2;
    } else if (c.trim() === "") {
      kind = "ws";
      while (end < gap.length && gap.charAt(end).trim() === "") end++;
    } else return null;
    out.push({ kind, text: gap.slice(i, end) });
    i = end;
  }
  return out;
}

const join = (tokens: Token[]): string => tokens.map((t) => t.text).join("");
const isComment = (t: Token): boolean => t.kind === "line" || t.kind === "block";
const hasComment = (text: string): boolean => (tokenize(text) ?? []).some(isComment);

/** How many tokens stand on the first line: up to the first line break, also one inside a block comment. */
function firstLineLength(tokens: Token[]): number {
  const n = tokens.findIndex((t) => t.kind !== "comma" && t.text.includes("\n"));
  return n === -1 ? tokens.length : n;
}

/** The lines of a gap. Only a break between comments ends a line: one inside a block comment belongs to the comment. A comment line holds
 *  exactly one comment, and that one without a break. */
function linesOf(tokens: Token[]): { text: string; isComment: boolean }[] {
  const lines = [{ text: "", comments: 0, broken: false }];
  for (const token of tokens) {
    const pieces = token.kind === "ws" ? token.text.split("\n") : [token.text];
    pieces.forEach((piece, i) => {
      if (i > 0) lines.push({ text: "", comments: 0, broken: false });
      const line = lines[lines.length - 1];
      if (!line) return;
      line.text += piece;
      if (isComment(token)) line.comments++;
      if (token.kind === "block" && piece.includes("\n")) line.broken = true;
    });
  }
  return lines.map((l) => ({ text: l.text, isComment: l.comments === 1 && !l.broken }));
}

/** Splits what stands before an entry into the part of its position (`slot`) and the part that travels with it (`lead`). */
function splitLead(tokens: Token[]): { slot: string; lead: string } {
  if (!tokens.some((t) => t.text.includes("\n"))) {
    const first = tokens.findIndex(isComment);
    return first === -1 ? { slot: join(tokens), lead: "" } : { slot: join(tokens.slice(0, first)), lead: join(tokens.slice(first)) };
  }
  const lines = linesOf(tokens);
  let from = lines.length - 1;
  while (from > 0 && lines[from - 1]?.isComment) from--;
  const text = (part: typeof lines): string => part.map((l) => l.text).join("\n");
  return { slot: from === 0 ? "" : `${text(lines.slice(0, from))}\n`, lead: text(lines.slice(from)) };
}

interface Entry {
  lead: string;
  node: string;
  /** Comments on the same line behind the entry, with the blanks before them. */
  trail: string;
}

interface Layout {
  head: string;
  entries: Entry[];
  slots: string[];
  /** Between the last entry (and its comments) and the closing bracket. */
  suffix: string;
  trailingComma: boolean;
  tail: string;
}

function layoutOf(src: string, container: JsoncNode): Layout | null {
  const kids = container.children ?? [];
  if (kids.length === 0) return null;
  const open = container.offset + 1;
  const close = container.offset + container.length - 1;
  const entries: Entry[] = [];
  const slots: string[] = [];
  let suffix = "";
  let trailingComma = false;
  let prevEnd = open;
  for (let i = 0; i <= kids.length; i++) {
    const kid = kids[i];
    const tokens = tokenize(src.slice(prevEnd, kid ? kid.offset : close));
    if (tokens === null) return null;
    const comma = tokens.findIndex((t) => t.kind === "comma");
    let trail: Token[] = [];
    let rest = tokens.filter((t) => t.kind !== "comma");
    if (i > 0) {
      const multiLine = tokens.some((t) => t.kind === "line" || t.text.includes("\n"));
      // On one line a comment behind the comma belongs to the next entry.
      let cut = !multiLine && kid ? Math.max(0, comma) : firstLineLength(rest);
      if (!rest.slice(0, cut).some(isComment)) cut = 0;
      trail = rest.slice(0, cut);
      rest = rest.slice(cut);
      const previous = entries[i - 1];
      if (previous) previous.trail = join(trail);
    }
    if (kid) {
      const { slot, lead } = splitLead(rest);
      slots.push(slot);
      entries.push({ lead, node: src.slice(kid.offset, kid.offset + kid.length), trail: "" });
      prevEnd = kid.offset + kid.length;
    } else {
      suffix = join(rest);
      trailingComma = comma !== -1;
    }
  }
  return { head: src.slice(0, open), entries, slots, suffix, trailingComma, tail: src.slice(close) };
}

/** Writes the entries of a layout in this order. A `//` comment never swallows what follows it. */
function rebuild(layout: Layout, order: Entry[], slots: string[], suffix: string, eol: string): string {
  let out = layout.head;
  let openLine = false;
  const emit = (piece: string): void => {
    if (piece === "") return;
    if (openLine && !piece.startsWith("\n") && !piece.startsWith("\r")) out += eol;
    openLine = false;
    out += piece;
  };
  order.forEach((entry, i) => {
    emit((slots[i] ?? "") + entry.lead + entry.node);
    if (i < order.length - 1 || layout.trailingComma) emit(",");
    emit(entry.trail);
    openLine = (tokenize(entry.trail) ?? []).some((t) => t.kind === "line");
  });
  emit(suffix);
  emit(layout.tail);
  return out;
}

function withoutEntry(layout: Layout, k: number, eol: string): string {
  const order = layout.entries.filter((_, i) => i !== k);
  const slots = layout.slots.slice();
  const own = slots[k] ?? "";
  const next = slots[k + 1];
  let suffix = layout.suffix;
  if (next !== undefined) {
    const merged = hasComment(own) ? (hasComment(next) ? own + next : own) : hasComment(next) ? next : own;
    slots.splice(k, 2, merged);
  } else {
    slots.pop();
    if (hasComment(own)) suffix = own.endsWith("\n") && suffix.startsWith("\n") ? own + suffix.slice(1) : own + suffix;
  }
  if (order.length === 0) {
    if (!hasComment(suffix)) suffix = "";
    return rebuild({ ...layout, trailingComma: false }, order, slots, suffix, eol);
  }
  return rebuild(layout, order, slots, suffix, eol);
}

/** `value` of a parse tree. Keys are defined, not assigned: a `__proto__` key stays a key. */
function nodeValue(node: JsoncNode): JsonValue {
  if (node.type === "array") return (node.children ?? []).map(nodeValue);
  if (node.type !== "object") return node.value as JsonValue;
  const out: { [k: string]: JsonValue } = {};
  for (const property of node.children ?? []) {
    const [key, value] = property.children ?? [];
    if (!key || !value) continue;
    Object.defineProperty(out, String(key.value), { value: nodeValue(value), enumerable: true, writable: true, configurable: true });
  }
  return out;
}

const keyOf = (property: JsoncNode): string => String(property.children?.[0]?.value);

/** Order of keys aside, which a move changes on purpose. */
function sameValue(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as { [k: string]: JsonValue };
  const right = b as { [k: string]: JsonValue };
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length
    && keys.every((k) => Object.hasOwn(right, k) && sameValue(left[k], right[k]));
}

const unsafe = (): JsonEditError => new JsonEditError("unsafeEdit", "The edit cannot be made without damaging the file");

/** Throws for a key on `path` that its object holds more than once. */
function checkUnique(root: JsoncNode, path: JsonPath): void {
  path.forEach((seg, i) => {
    if (typeof seg !== "string") return;
    const parent = locate(root, path.slice(0, i))?.node;
    if (parent?.type === "object" && (parent.children ?? []).filter((p) => keyOf(p) === seg).length > 1) {
      throw new JsonEditError("keyAmbiguous", `Key "${seg}" occurs more than once`, [seg]);
    }
  });
}

interface Found {
  node: JsoncNode;
  parent: JsoncNode | null;
  /** The index in `parent.children`. */
  index: number;
}

/** The node at `path`. Of a key that occurs twice the last one counts, as it does when the text is parsed. */
function locate(root: JsoncNode, path: JsonPath): Found | null {
  let found: Found = { node: root, parent: null, index: -1 };
  for (const seg of path) {
    const { node } = found;
    const kids = node.children ?? [];
    let index = -1;
    if (node.type === "array" && typeof seg === "number") index = Number.isInteger(seg) ? seg : -1;
    else if (node.type === "object" && typeof seg === "string") {
      for (let i = kids.length - 1; i >= 0 && index === -1; i--) {
        const property = kids[i];
        if (property && keyOf(property) === seg) index = i;
      }
    }
    const kid = kids[index];
    const next = node.type === "object" ? kid?.children?.[1] : kid;
    if (!next) return null;
    found = { node: next, parent: node, index };
  }
  return found;
}

function formatting(src: string): JsoncFormatting {
  const indent = detectJsonIndent(src);
  const tabs = indent.includes("\t");
  // `tabSize` also measures the level of existing lines, so a tab-indented file keeps it at 2.
  return { insertSpaces: !tabs, tabSize: tabs ? 2 : indent.length || 2, eol: detectEol(src) };
}

/** Edits in text order that do not overlap, applied in one pass. The parser's `applyEdits` rebuilds the text per edit: quadratic when it
 *  reformats a long line. */
function applyAll(text: string, edits: JsoncTextEdit[]): string {
  const parts: string[] = [];
  let at = 0;
  for (const edit of [...edits].sort((a, b) => a.offset - b.offset)) {
    parts.push(text.slice(at, edit.offset), edit.content);
    at = edit.offset + edit.length;
  }
  parts.push(text.slice(at));
  return parts.join("");
}

function reorder<T>(items: T[], from: number, to: number): T[] {
  const out = items.slice();
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

/** Where the comments of a text stand, `[start, end)`, strings skipped. Linear. */
function commentSpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === "\\") i++;
    } else if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      const line = text[i + 1] === "/";
      let end = line ? i + 2 : text.indexOf("*/", i + 2);
      if (line) while (end < text.length && text[end] !== "\n" && text[end] !== "\r") end++;
      else end = end === -1 ? text.length : end + 2;
      spans.push([i, end]);
      i = end - 1;
    }
  }
  return spans;
}

/** The edits that leave every comment as it is. The formatter of `jsonc-parser` reads the `//` in `**\//* next *\/` as the start of a line
 *  comment and puts a blank into the closing `*\/`, which opens the comment up. */
function outsideComments(text: string, edits: JsoncTextEdit[]): JsoncTextEdit[] {
  const spans = commentSpans(text);
  let s = 0;
  return [...edits].sort((a, b) => a.offset - b.offset).filter((e) => {
    while (s < spans.length && (spans[s]?.[1] ?? 0) <= e.offset) s++;
    const span = spans[s];
    return !span || e.offset + e.length <= span[0] || (e.length === 0 && e.offset <= span[0]);
  });
}

const BOM = "\uFEFF";

export function createJsoncEditor(parser: JsoncParserPort): JsoncEditor {
  const tree = (src: string): JsoncNode | undefined => {
    const errors: { error: number; offset: number; length: number }[] = [];
    const root = parser.parseTree(src, errors, PARSE_OPTS);
    return errors.length > 0 ? undefined : root;
  };

  /** What `modify` with `formattingOptions` does, in linear time: without them it returns the bare edit; the lines it touches are
   *  formatted here. */
  const write = (src: string, path: JsonPath, value: unknown, isArrayInsertion = false): string => {
    const edits = parser.modify(src, path, value, { isArrayInsertion });
    const edit = edits[0];
    if (!edit) return src;
    const text = applyAll(src, edits);
    let begin = edit.offset;
    let end = begin + edit.content.length;
    if (edit.length === 0 || edit.content.length === 0) {
      while (begin > 0 && text[begin - 1] !== "\n" && text[begin - 1] !== "\r") begin--;
      while (end < text.length && text[end] !== "\n" && text[end] !== "\r") end++;
    }
    return applyAll(text, outsideComments(text, parser.format(text, { offset: begin, length: end - begin }, { ...formatting(src), keepLines: false })));
  };

  /** The safety net: `text` is only handed out when it parses to `expected`. */
  const verified = (text: string, expected: JsonValue): string => {
    const root = tree(text);
    if (!root || !sameValue(nodeValue(root), expected)) throw unsafe();
    return text;
  };

  const containerAt = (src: string, path: JsonPath, type: "object" | "array"): JsoncNode => {
    const root = tree(src);
    if (root) checkUnique(root, path);
    if (!root) throw unsafe();
    const node = locate(root, path)?.node;
    if (node?.type === type) return node;
    if (type === "object") throw new JsonEditError("parentNotObject", "Parent is not an object");
    throw new JsonEditError("parentNotArray", "Parent is not an array");
  };

  /** Appends through `modify`, which would insert in front of the comment behind the last entry: take it out and put it back. */
  const append = (src: string, parentPath: JsonPath, segment: string | number, value: JsonValue, container: JsoncNode): string => {
    const kids = container.children ?? [];
    const last = kids[kids.length - 1];
    // A filled container written on one line stays on one line: formatting it would break it (and its line) apart.
    // An empty one is opened up as before.
    if (last && !/[\r\n]/.test(src.slice(container.offset, container.offset + container.length))) {
      const close = container.offset + container.length - 1;
      // A trailing comma (or a comment with one) stays behind the new entry.
      const lastEnd = last.offset + last.length;
      const at = src.slice(lastEnd, close).includes(",") ? lastEnd : close;
      const entry = (container.type === "array" ? "" : `${JSON.stringify(segment)}: `) + JSON.stringify(value);
      return `${src.slice(0, at)}, ${entry}${src.slice(at)}`;
    }
    const trail = layoutOf(src, container)?.entries[kids.length - 1]?.trail ?? "";
    const isArray = container.type === "array";
    const start = last && trail !== "" ? src.indexOf(trail, last.offset + last.length) : -1;
    // Nothing to lift, or comments with a comma between them.
    if (!last || start === -1) return write(src, [...parentPath, segment], value, isArray);
    const bare = src.slice(0, start) + src.slice(start + trail.length);
    const out = write(bare, [...parentPath, segment], value, isArray);
    const root = tree(out);
    const old = root && locate(root, parentPath)?.node.children?.[kids.length - 1];
    if (!old) return src;
    const comma = out.indexOf(",", old.offset + old.length);
    const after = out.slice(comma + 1);
    const needsBreak = (tokenize(trail) ?? []).some((t) => t.kind === "line") && !after.startsWith("\n") && !after.startsWith("\r");
    return out.slice(0, comma + 1) + trail + (needsBreak ? detectEol(src) : "") + after;
  };

  const move = (src: string, container: JsoncNode, from: number, toIdx: number): string => {
    const layout = layoutOf(src, container);
    if (!layout) return src;
    const to = Math.max(0, Math.min(toIdx, layout.entries.length - 1));
    if (to === from) return src;
    return rebuild(layout, reorder(layout.entries, from, to), layout.slots, layout.suffix, detectEol(src));
  };

  const editor: JsoncEditor = {
    parse(text) {
      if (text.trim() === "") return { ok: false, error: "Empty input", line: 1, col: 1 };
      try {
        const errors: { error: number; offset: number; length: number }[] = [];
        const root = parser.parseTree(text, errors, PARSE_OPTS);
        const first = errors[0];
        if (first) return { ok: false, error: parser.printParseErrorCode(first.error), ...offsetToLineCol(text, first.offset) };
        if (!root) return { ok: false, error: "ValueExpected", line: 1, col: 1 };
        return { ok: true, value: nodeValue(root) };
      } catch (e) {
        // The parser is recursive: text nested thousands of levels deep overflows the stack.
        if (e instanceof RangeError) return { ok: false, error: "Nesting too deep", line: 1, col: 1 };
        throw e;
      }
    },

    editValue(src, path, newValue) {
      const root = tree(src);
      if (!root) throw unsafe();
      checkUnique(root, path);
      // The edit of the value first: it names an unfit path before the parser's `modify` sees it.
      const expected = editValue(nodeValue(root), path, newValue);
      return verified(write(src, path, newValue), expected);
    },

    addObjectKey(src, parentPath, key, value) {
      if (key === "") throw new JsonEditError("keyEmpty", "Key cannot be empty");
      const container = containerAt(src, parentPath, "object");
      if ((container.children ?? []).some((p) => keyOf(p) === key)) {
        throw new JsonEditError("keyExists", `Key "${key}" already exists`, [key]);
      }
      const root = tree(src) as JsoncNode;
      const expected = addObjectKey(nodeValue(root), parentPath, key, value);
      return verified(append(src, parentPath, key, value, container), expected);
    },

    addArrayItem(src, parentPath, value) {
      const container = containerAt(src, parentPath, "array");
      const root = tree(src) as JsoncNode;
      const expected = addArrayItem(nodeValue(root), parentPath, value);
      return verified(append(src, parentPath, (container.children ?? []).length, value, container), expected);
    },

    deleteAt(src, path) {
      if (path.length === 0) throw new JsonEditError("cannotDeleteRoot", "Cannot delete root");
      const root = tree(src);
      if (!root) throw unsafe();
      checkUnique(root, path);
      const found = locate(root, path);
      if (!found?.parent) return src;
      const layout = layoutOf(src, found.parent);
      return layout ? verified(withoutEntry(layout, found.index, detectEol(src)), deleteAt(nodeValue(root), path)) : src;
    },

    renameKey(src, path, newKey) {
      if (path.length === 0) throw new JsonEditError("cannotRenameRoot", "Cannot rename root");
      if (newKey === "") throw new JsonEditError("keyEmpty", "Key cannot be empty");
      const oldKey = path[path.length - 1];
      if (typeof oldKey !== "string") {
        throw new JsonEditError("cannotRenameIndex", "Cannot rename an array index — use moveArrayItem (not in 1.0.0)");
      }
      const root = tree(src);
      if (!root) throw unsafe();
      checkUnique(root, path);
      const found = locate(root, path);
      if (oldKey === newKey || !found?.parent) return src;
      const siblings = found.parent.children ?? [];
      if (siblings.some((p) => keyOf(p) === newKey)) {
        throw new JsonEditError("keyExists", `Key "${newKey}" already exists`, [newKey]);
      }
      // Only the key token changes: the value and every comment stay.
      const key = siblings[found.index]?.children?.[0];
      if (!key) return src;
      const out = src.slice(0, key.offset) + JSON.stringify(newKey) + src.slice(key.offset + key.length);
      return verified(out, renameKey(nodeValue(root), path, newKey));
    },

    changeType(src, path, newType) {
      const root = tree(src);
      if (!root) throw unsafe();
      checkUnique(root, path);
      const found = locate(root, path);
      // The type it has already would wipe the value and the comments inside it.
      if (!found || jsonTypeOf(nodeValue(found.node)) === newType) return src;
      return verified(write(src, path, emptyJsonValue(newType)), changeType(nodeValue(root), path, newType));
    },

    moveArrayItem(src, arrayPath, fromIdx, toIdx) {
      const root = tree(src);
      if (!root) throw unsafe();
      checkUnique(root, arrayPath);
      const node = locate(root, arrayPath)?.node;
      if (node?.type !== "array" || !Number.isInteger(fromIdx) || !Number.isInteger(toIdx)) return src;
      if (fromIdx < 0 || fromIdx >= (node.children ?? []).length) return src;
      return verified(move(src, node, fromIdx, toIdx), moveArrayItem(nodeValue(root), arrayPath, fromIdx, toIdx));
    },

    moveObjectKey(src, objectPath, key, toPos) {
      const root = tree(src);
      if (!root) throw unsafe();
      checkUnique(root, [...objectPath, key]);
      const node = locate(root, objectPath)?.node;
      if (node?.type !== "object" || !Number.isInteger(toPos)) return src;
      const from = (node.children ?? []).map(keyOf).indexOf(key);
      return from === -1 ? src : verified(move(src, node, from, toPos), nodeValue(root));
    },
  };

  /** The parser does not read a byte order mark: it is taken off for the work and put back. */
  const keepBom = (src: string, op: (bare: string) => string): string => (src.startsWith(BOM) ? BOM + op(src.slice(1)) : op(src));
  return {
    parse: (text) => editor.parse(text.startsWith(BOM) ? text.slice(1) : text),
    editValue: (src, path, value) => keepBom(src, (b) => editor.editValue(b, path, value)),
    addObjectKey: (src, parent, key, value) => keepBom(src, (b) => editor.addObjectKey(b, parent, key, value)),
    addArrayItem: (src, parent, value) => keepBom(src, (b) => editor.addArrayItem(b, parent, value)),
    deleteAt: (src, path) => keepBom(src, (b) => editor.deleteAt(b, path)),
    renameKey: (src, path, newKey) => keepBom(src, (b) => editor.renameKey(b, path, newKey)),
    changeType: (src, path, type) => keepBom(src, (b) => editor.changeType(b, path, type)),
    moveArrayItem: (src, path, from, to) => keepBom(src, (b) => editor.moveArrayItem(b, path, from, to)),
    moveObjectKey: (src, path, key, to) => keepBom(src, (b) => editor.moveObjectKey(b, path, key, to)),
  };
}
