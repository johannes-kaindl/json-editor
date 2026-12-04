import { describe, expect, it } from "vitest";
import {
  canHoldInTree,
  editDocumentValue,
  losesNumbers,
  parseDocument,
  valueAtStrict,
} from "../../src/core/document";

describe("parseDocument", () => {
  it("tolerates comments only for a .jsonc document", () => {
    const text = '{ // note\n "a": 1 }';
    expect(parseDocument({ text, jsonc: true })).toEqual({ ok: true, value: { a: 1 } });
    expect(parseDocument({ text, jsonc: false }).ok).toBe(false);
  });
});

describe("losesNumbers", () => {
  it("flags a document whose numbers a rewrite would change", () => {
    const doc = { text: '{"id": 9007199254740993}', jsonc: false };
    expect(losesNumbers(doc, { id: 1 })).toBe(true);
    expect(losesNumbers({ text: '{"id": 7}', jsonc: false }, { id: 7 })).toBe(false);
    expect(losesNumbers(doc, null)).toBe(false);
  });
});

describe("canHoldInTree", () => {
  it("refuses numbers the tree editor refuses", () => {
    expect(canHoldInTree(9007199254740991)).toBe(true);
    expect(canHoldInTree(9007199254740992)).toBe(false);
    expect(canHoldInTree(Number.POSITIVE_INFINITY)).toBe(false);
    expect(canHoldInTree(1.5)).toBe(true);
    expect(canHoldInTree("9007199254740993")).toBe(true);
  });
});

describe("valueAtStrict", () => {
  it("does not walk the prototype chain and misses are undefined", () => {
    expect(valueAtStrict({ a: [1] }, ["a", 0])).toBe(1);
    expect(valueAtStrict({ a: [1] }, ["a", 1])).toBeUndefined();
    expect(valueAtStrict({ a: 1 }, ["toString"])).toBeUndefined();
    expect(valueAtStrict([1], ["length"])).toBeUndefined();
    expect(valueAtStrict({ a: null }, ["a"])).toBeNull();
  });
});

describe("editDocumentValue", () => {
  it("rewrites a .json document with the indent", () => {
    const next = editDocumentValue({ text: '{"a":1}\n', jsonc: false }, { a: 1 }, ["a"], 2, 4);
    expect(next).toEqual({ text: '{\n    "a": 2\n}', value: { a: 2 } });
  });

  it("edits only the value of a .jsonc document and keeps comments", () => {
    const text = '{\n  // keep\n  "a": 1\n}\n';
    const next = editDocumentValue({ text, jsonc: true }, { a: 1 }, ["a"], 2, 4);
    expect(next).toEqual({ text: '{\n  // keep\n  "a": 2\n}\n', value: { a: 2 } });
  });
});
