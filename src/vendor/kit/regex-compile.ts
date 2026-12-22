// vendored from code-kit@0.131.0, src/ts/pure/regex-compile.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: obsidian-plugins `obsidian-kit/src/apps/transmute/core/regex/compile.ts` (with `RuleProblem` and the rule type of `core/types.ts`), moved for the
// second user (the pseudonymizer). The code is the original's; the rule type became the structural minimum `RegexRule` / `ReplacementRule` (the original's
// `RuleDraft` has `explanation` on top and is assignable as it is). The compiling itself and the risk guard are `user-regex`; what is here is what a caller
// that shows EVERY match needs on top: `g` forced, the flags in the engine's order, and one `syntax` answer for an empty pattern.
import { compileUserRegex, type RegexRiskRule } from "./user-regex";

/** A regex as a user (or a model) wrote it: pattern source and flags. */
export type RegexRule = { regex: string; flags: string };

/** A rule with a replacement template (`$1`, `$&`, `$$`, `\n`, `\t`, `\\`). */
export type ReplacementRule = RegexRule & { replacement: string };

/**
 * Why a rule could not be run. `risky`, `syntax` and `flags` come from compiling, `too-many` from the hit limit of a run, `too-slow` is the refusal of
 * `probeRisky` for a caller that keeps it with the others.
 */
export type RuleProblem =
  | { kind: "syntax"; message: string }
  | { kind: "flags"; message: string }
  | { kind: "risky"; rule: RegexRiskRule }
  | { kind: "too-many"; limit: number }
  | { kind: "too-slow"; ms: number; sampleChars: number; longestLine: number };

export type CompileResult =
  | { ok: true; re: RegExp }
  | { ok: false; kind: "risky"; rule: RegexRiskRule }
  | { ok: false; kind: "syntax"; message: string }
  | { ok: false; kind: "flags"; message: string };

/** The canonical order in which `RegExp.prototype.flags` lists the flags. */
const FLAG_ORDER = ["d", "g", "i", "m", "s", "u", "v", "y"];

/** Patterns that rule out running line by line: the `s` or `m` flag, or a `\n` in the pattern. */
export function isMultilinePattern(rule: RegexRule): boolean {
  return rule.flags.includes("s") || rule.flags.includes("m") || rule.regex.includes("\\n");
}

/**
 * The flags the pattern really runs with.
 *
 * `compileRule` forces `g`; a display has to do the same, otherwise it shows another pattern than the one that ran. For a tool whose purpose is to make
 * a regex understandable that would be self-defeating.
 */
export function effectiveFlags(flags: string): string {
  const withGlobal = flags.includes("g") ? flags : `${flags}g`;
  // The order in which `RegExp.prototype.flags` normalizes them, otherwise a display shows /x/ig while the engine reports /x/gi.
  return FLAG_ORDER.filter((flag) => withGlobal.includes(flag)).join("");
}

export type CompileOptions = {
  /** Override the risk veto because the user has acknowledged it. */
  allowRisky?: boolean;
};

/**
 * Compiles the rule with `compileUserRegex` (flags, then syntax, then risk) and the flags of `effectiveFlags`.
 *
 * The normalizing of `effectiveFlags` drops unknown characters, so they are checked here first; otherwise `gz` would pass as `g`. A flag given twice is
 * no longer twice after `effectiveFlags`. An empty pattern, which `compileUserRegex` answers with `empty`, is a `syntax` problem here: run as it is it
 * would be `(?:)` and match everywhere.
 */
export function compileRule(rule: RegexRule, opts: CompileOptions = {}): CompileResult {
  for (const flag of rule.flags) {
    // `y` too: every caller of this module shows ALL matches, and a sticky pattern finds only one at the start.
    if (flag === "y" || !FLAG_ORDER.includes(flag)) return { ok: false, kind: "flags", message: flag };
  }
  // The release applies to the risk veto only, on purpose (`compileUserRegex` does the same). Syntax and flags are nothing to weigh, they cannot run.
  const res = compileUserRegex(rule.regex, effectiveFlags(rule.flags), opts);
  if (res.ok) return res;
  if (res.kind === "empty") return { ok: false, kind: "syntax", message: "empty pattern" };
  return res;
}
