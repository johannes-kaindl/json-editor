// vendored from code-kit@0.131.1, src/ts/pure/regex-ambiguity.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Written here for `pure/user-regex` (Welle 47): the static rules there read the text of a pattern and let through every exponential shape that has no
// `*` or `+` inside its group, `(a|a?)+$`, `^(a{1,2})+$`, `(.|\s)*x`, `(?:[a-z]|\w)+:`, `(?:\w{0,9}){20}x`.
//
// What it asks instead: can a repeated group read one and the same text along two different ways? That is what makes a backtracking engine exponential.
// The pattern is parsed, every repeat that matters is turned into a position automaton (Glushkov), and the automaton is searched for two different
// loops over the same text (Weber and Seidl, exponential degree of ambiguity: the product of the automaton with itself has a strongly connected part that
// holds both a state (q,q) and a state (p,r) with p different from r; or an edge that can be taken in two ways lies on a loop).
//
// Which repeats matter for that search: the body can vary (an alternation or a `{m,n}`), and it can be run at least LOOP_ROUNDS times, counted through
// nested repeats (`((a{1,2}){5}){5}`). A body that cannot vary has one way only. A body that can be empty and MUST run LOOP_ROUNDS times or more is refused
// too (`(?:a?){30}`): the engine tries every choice of the rounds that stay empty.
//
// Below that, and across a row of them, the ways are still many: `(?:a{1,30}){7}` has 30^7, four times `(?:a|[a]){7}` has 2^28. So they are COUNTED: how
// many paths can read one and the same text? A cheap upper bound from the tree comes first (product along a row, sum over branches, power over a count).
// Only above MAX_WAYS is the whole pattern (and each lookaround) turned into an automaton and run over all texts, so that separators that keep the ways
// apart are seen (`(?:\d{1,40}-){4}` has one way). Counted are the paths after each character, summed along the worst text. An unbounded repeat counts as its mandatory rounds here: what it adds is polynomial.
//
// Approximations, all towards refusing: an assertion (`^`, `\b`, a lookaround) is read as nothing, `\p{…}` and a nested class of the `v` flag as any
// character, and without known flags the dot matches a line break and letters ignore their case. A back reference is read as a second copy of its group
// (and may be empty where the group may not have taken part), a number or name without a group as any character, a forward reference as nothing.
// Limits: a repeat larger than MAX_POSITIONS atoms (the count: MAX_COUNT_POSITIONS), or one that costs more than its budget of steps, is refused unjudged.
// Polynomial shapes (`\d*\w*x`, a row of unbounded groups) are not looked for.

type Chars = (c: number) => boolean;
interface Ref { t: "ref"; to: Node | null; optional: boolean }
type Node =
  | { t: "set"; has: Chars }
  | { t: "seq"; items: Node[] }
  | { t: "alt"; items: Node[] }
  | { t: "rep"; body: Node; min: number; max: number }
  | { t: "look"; body: Node }
  | Ref
  | { t: "empty" };

const LOOP_ROUNDS = 8;
const MAX_POSITIONS = 256;
const MAX_COPIES = 32;
const MAX_DEPTH = 200;
const WORK_BUDGET = 2_000_000;
/** Paths an engine may walk over one text. 100 000 are a millisecond or two in V8, and a search tries every start of the text. */
const MAX_WAYS = 100_000;
const MAX_COUNT_POSITIONS = 4096;
const MAX_OPTIONAL_COPIES = 64;
const COUNT_BUDGET = 3_000_000;

/** Thrown when a pattern is too large or too deep to judge. */
class TooBig extends Error {}
/** An element the code itself has put there; a miss would be a bug here, and it refuses like anything that cannot be judged. */
const at = <T>(list: ArrayLike<T>, i: number): T => {
  const v = list[i];
  if (v === undefined) throw new TooBig();
  return v;
};
/** Thrown on a source the parser cannot read: the engine reports the syntax error. */
class Broken extends Error {}

const EMPTY: Node = { t: "empty" };
const chr = String.fromCharCode;
const one = (code: number): Chars => (c) => c === code;
const CLASSES: Record<string, Chars> = {
  d: (c) => c >= 48 && c <= 57,
  w: (c) => c < 128 && /\w/.test(chr(c)),
  s: (c) => c < 0x10000 && /\s/.test(chr(c)),
};
const CONTROL: Record<string, number> = { n: 10, r: 13, t: 9, f: 12, v: 11, "0": 0 };
const ANY: Chars = () => true;

interface Parsed { root: Node; sample: number[]; looks: Node[] }

function parse(source: string, flags: string | undefined): Parsed {
  // A modifier group (`(?i:…)`) changes the flags for a part of the pattern: read it as if the flags were unknown.
  const known = /\(\?[ims-]+:/.test(source) ? undefined : flags;
  const fold = known === undefined || known.includes("i");
  const dotAll = known === undefined || known.includes("s");
  const unicode = known !== undefined && /[uv]/.test(known);
  const sets = known?.includes("v") === true;
  // The characters two sets are compared on: ASCII, a few others, and every character the pattern names with its neighbours.
  const sample = new Set<number>([0x85, 0xa0, 0xc0, 0xc4, 0xd7, 0xe9, 0xf7, 0xff, 0x100, 0x1680, 0x2000, 0x2028, 0x2029, 0x3000, 0x4e2d, 0xfeff, 0x1f600]);
  for (let c = 0; c < 128; c++) sample.add(c);
  const note = (c: number): void => {
    for (const x of [c - 1, c, c + 1]) if (x >= 0) sample.add(x);
    if (fold && c < 0x10000) for (const v of [chr(c).toLowerCase(), chr(c).toUpperCase()]) sample.add(v.charCodeAt(0));
  };
  const folded = (has: Chars): Chars => !fold ? has : (c) => {
    if (has(c)) return true;
    if (c >= 0x10000) return false;
    const lower = chr(c).toLowerCase(), upper = chr(c).toUpperCase();
    return (lower.length === 1 && has(lower.charCodeAt(0))) || (upper.length === 1 && has(upper.charCodeAt(0)));
  };

  let i = 0;
  let depth = 0;
  // Capture groups by number and name, filled when a group closes; the back references seen so far.
  let groups = 0;
  const closed = new Map<number | string, Node>();
  const refs: { ref: Ref; key: number | string }[] = [];
  const readChar = (): number => {
    const c = unicode ? (source.codePointAt(i) ?? 0) : source.charCodeAt(i);
    i += c > 0xffff ? 2 : 1;
    return c;
  };
  const hex = (re: RegExp): number | null => {
    re.lastIndex = i;
    const m = re.exec(source);
    if (m === null) return null;
    i = re.lastIndex;
    return parseInt(m[1] ?? "", 16);
  };
  /** The escape behind the `\` at `i - 1`: one character, or a set of them. */
  const escape = (inClass: boolean): number | Chars => {
    if (i >= source.length) throw new Broken();
    const ch = source.charAt(i);
    i++;
    const cls = CLASSES[ch.toLowerCase()];
    if (cls !== undefined) return ch === ch.toLowerCase() ? cls : (c) => !cls(c);
    if (ch === "b" && inClass) return 8;
    if (ch === "x") return hex(/([0-9a-fA-F]{2})/y) ?? 120;
    if (ch === "u") return hex(/([0-9a-fA-F]{4})/y) ?? hex(/\{([0-9a-fA-F]{1,6})\}/y) ?? 117;
    if (ch === "c" && /[a-zA-Z]/.test(source[i] ?? "")) return source.charCodeAt(i++) % 32;
    if (ch === "p" || ch === "P") {
      const m = /\{[^}]{0,64}\}/y;
      m.lastIndex = i;
      if (m.exec(source) !== null) { i = m.lastIndex; return ANY; }
    }
    const control = CONTROL[ch];
    if (control !== undefined) return control;
    i--;
    return readChar();
  };
  const charClass = (): Node => {
    const negated = source[i] === "^";
    if (negated) i++;
    const parts: Chars[] = [];
    let nested = 0;
    const member = (): number | Chars => {
      if (source[i] !== "\\") return readChar();
      i++;
      return escape(true);
    };
    for (;;) {
      if (i >= source.length) throw new Broken();
      if (source[i] === "]") {
        i++;
        if (nested === 0) break;
        nested--;
        if (nested === 0 && source[i] === "]") { i++; return { t: "set", has: ANY }; }
        continue;
      }
      if (sets && source[i] === "[") { nested++; i++; parts.push(ANY); continue; }
      const from = member();
      if (typeof from !== "number") { parts.push(from); continue; }
      note(from);
      if (source[i] === "-" && i + 1 < source.length && source[i + 1] !== "]") {
        i++;
        const to = member();
        if (typeof to !== "number") { parts.push(one(from), one(45), to); continue; }
        note(to);
        parts.push((c) => c >= from && c <= to);
      } else parts.push(one(from));
    }
    const has = folded((c) => parts.some((p) => p(c)));
    if (!negated) return { t: "set", has };
    // `[^a]` excludes `A` only under `i`; with unknown flags the larger set is taken.
    const inner: Chars = known === undefined ? (c) => parts.some((p) => p(c)) : has;
    return { t: "set", has: (c) => !inner(c) };
  };
  const literal = (code: number): Node => {
    note(code);
    return { t: "set", has: folded(one(code)) };
  };
  const atom = (): Node => {
    const ch = source.charAt(i);
    if (ch === "[") { i++; return charClass(); }
    if (ch === ".") { i++; return { t: "set", has: dotAll ? ANY : (c) => c !== 10 && c !== 13 && c !== 0x2028 && c !== 0x2029 }; }
    if (ch === "^" || ch === "$") { i++; return EMPTY; }
    if (ch === "\\") {
      i++;
      if (source[i] === "b" || source[i] === "B") { i++; return EMPTY; }
      const back = /([1-9]\d*)|k<([^>]{0,64})>/y;
      back.lastIndex = i;
      const m = back.exec(source);
      // Without a group of that name `\k` is the letter k.
      if (m !== null && (m[2] === undefined || source.includes(`(?<${m[2]}>`))) {
        i = back.lastIndex;
        const key = m[2] ?? Number(m[1]);
        const ref: Ref = { t: "ref", to: closed.get(key) ?? null, optional: false };
        refs.push({ ref, key });
        return ref;
      }
      const e = escape(false);
      return typeof e === "number" ? literal(e) : { t: "set", has: e };
    }
    if (ch === "(") {
      i++;
      const head = /\?(?::|=|!|<=|<!|<[^>]{0,64}>|[ims-]+:)/y;
      head.lastIndex = i;
      const kind = head.exec(source)?.[0] ?? "";
      i += kind.length;
      if (++depth > MAX_DEPTH) throw new TooBig();
      const name = /^\?<([^=!>][^>]*)>$/.exec(kind)?.[1];
      const number = kind === "" || name !== undefined ? ++groups : undefined;
      const body = alternation();
      depth--;
      if (source[i] !== ")") throw new Broken();
      i++;
      if (number !== undefined) closed.set(number, body);
      if (name !== undefined) {
        const earlier = closed.get(name); // the same name in another branch
        closed.set(name, earlier === undefined ? body : { t: "alt", items: [earlier, body] });
      }
      return /^\?(?:=|!|<=|<!)$/.test(kind) ? { t: "look", body } : body;
    }
    return literal(readChar());
  };
  const quantified = (): Node => {
    let node = atom();
    const q = /(?:([*+?])|\{(\d+)(,(\d*))?\})\??/y;
    q.lastIndex = i;
    const m = q.exec(source);
    if (m === null) return node;
    i = q.lastIndex;
    let min: number, max: number;
    if (m[1] !== undefined) {
      min = m[1] === "+" ? 1 : 0;
      max = m[1] === "?" ? 1 : Infinity;
    } else {
      min = Number(m[2]);
      max = m[3] === undefined ? min : m[4] === "" ? Infinity : Number(m[4]);
    }
    if (max < min) throw new Broken();
    node = { t: "rep", body: node, min, max };
    return node;
  };
  function alternation(): Node {
    const branches: Node[] = [];
    let items: Node[] = [];
    for (;;) {
      const ch = source[i];
      if (ch === undefined || ch === ")") break;
      if (ch === "|") { i++; branches.push({ t: "seq", items }); items = []; continue; }
      items.push(quantified());
    }
    const last: Node = { t: "seq", items };
    return branches.length === 0 ? last : { t: "alt", items: [...branches, last] };
  }
  const root = alternation();
  if (i < source.length) throw new Broken();
  // The parts of the tree that a match may leave out, and the lookarounds.
  const skippable = new Set<Node>();
  const looks: Node[] = [];
  const visit = (n: Node, optional: boolean): void => {
    if (optional) skippable.add(n);
    if (n.t === "seq" || n.t === "alt") for (const item of n.items) visit(item, optional || n.t === "alt");
    else if (n.t === "rep") visit(n.body, optional || n.min === 0);
    else if (n.t === "look") { looks.push(n.body); visit(n.body, true); }
  };
  visit(root, false);
  for (const { ref, key } of refs) {
    const to = closed.get(key);
    // No such group at all: the engine reads an octal escape or the character itself. A group that closes later is empty here.
    if (to === undefined) ref.to = { t: "set", has: ANY };
    else if (ref.to !== null) ref.optional = skippable.has(ref.to) || (typeof key === "string" && to.t === "alt");
  }
  return { root, sample: [...sample], looks };
}

// ── what a part of the tree is ──────────────────────────────────────────────────────────────────────────────────────
interface Shape { varies: boolean; alternates: boolean; rounds: number; nullable: boolean; consumes: boolean }

function shapes(): (n: Node) => Shape {
  const memo = new Map<Node, Shape>();
  const of = (n: Node): Shape => {
    const seen = memo.get(n);
    if (seen !== undefined) return seen;
    let s: Shape;
    if (n.t === "set") s = { varies: false, alternates: false, rounds: 1, nullable: false, consumes: true };
    else if (n.t === "empty" || n.t === "look") s = { varies: false, alternates: false, rounds: 1, nullable: true, consumes: false };
    else if (n.t === "ref") {
      const b = of(n.to ?? EMPTY);
      s = n.optional ? { ...b, varies: true, nullable: true } : b;
    } else if (n.t === "rep") {
      const b = of(n.body);
      s = {
        varies: b.varies || n.min !== n.max,
        alternates: b.alternates,
        rounds: b.varies && n.max > 1 ? n.max * b.rounds : b.rounds,
        nullable: n.min === 0 || b.nullable,
        consumes: b.consumes && n.max > 0,
      };
    } else {
      const all = n.items.map(of);
      const alt = n.t === "alt";
      s = {
        varies: alt || all.some((x) => x.varies),
        alternates: alt || all.some((x) => x.alternates),
        rounds: all.reduce((m, x) => Math.max(m, x.rounds), 1),
        nullable: alt ? all.some((x) => x.nullable) : all.every((x) => x.nullable),
        consumes: all.some((x) => x.consumes),
      };
    }
    memo.set(n, s);
    return s;
  };
  return of;
}

// ── the position automaton ──────────────────────────────────────────────────────────────────────────────────────────
type Ways = Map<number, number>;
/** `empty`: the ways to read nothing. */
interface Part { empty: number; first: Ways; last: Ways }
interface Budget { left: number }
const spend = (budget: Budget, n: number): void => {
  budget.left -= n;
  if (budget.left < 0) throw new TooBig();
};

/** The builder of one automaton. `counting`: count the paths up to MAX_WAYS and read an unbounded repeat as its mandatory rounds; else ways are one or
 *  "two or more" and a repeat of LOOP_ROUNDS rounds is a loop. */
function automaton(counting: boolean, shape: (n: Node) => Shape, budget: Budget) {
  const positions: Chars[] = [];
  const follow: Ways[] = [];
  const cap = counting ? MAX_WAYS + 1 : 2;
  const emptyCap = counting ? cap : 1;
  const merge = (into: Ways, from: Ways, times = 1): Ways => {
    for (const [p, n] of from) into.set(p, Math.min(cap, (into.get(p) ?? 0) + n * times));
    return into;
  };
  const connect = (from: Ways, to: Ways): void => {
    spend(budget, from.size * to.size);
    for (const [p, n] of from) {
      const next = at(follow, p);
      for (const [q, m] of to) next.set(q, Math.min(cap, (next.get(q) ?? 0) + n * m));
    }
  };
  const nothing = (): Part => ({ empty: 1, first: new Map(), last: new Map() });
  const concat = (a: Part, b: Part): Part => {
    connect(a.last, b.first);
    return {
      empty: Math.min(emptyCap, a.empty * b.empty),
      first: a.empty > 0 ? merge(new Map(a.first), b.first, a.empty) : a.first,
      last: b.empty > 0 ? merge(new Map(b.last), a.last, b.empty) : b.last,
    };
  };
  const star = (a: Part): Part => {
    connect(a.last, a.first);
    return { empty: 1, first: a.first, last: a.last };
  };
  const build = (n: Node): Part => {
    spend(budget, 100);
    if (n.t === "empty" || n.t === "look") return nothing();
    if (n.t === "set") {
      if (positions.length >= (counting ? MAX_COUNT_POSITIONS : MAX_POSITIONS)) throw new TooBig();
      const p = positions.push(n.has) - 1;
      follow.push(new Map());
      return { empty: 0, first: new Map([[p, 1]]), last: new Map([[p, 1]]) };
    }
    if (n.t === "seq") return n.items.reduce((acc, x) => concat(acc, build(x)), nothing());
    if (n.t === "alt") {
      return n.items.map(build).reduce<Part>((a, b) => ({ empty: Math.min(emptyCap, a.empty + b.empty), first: merge(a.first, b.first), last: merge(a.last, b.last) }),
        { empty: 0, first: new Map(), last: new Map() });
    }
    if (n.t === "ref") {
      if (n.to === null) return nothing();
      const part = build(n.to);
      return n.optional ? { ...part, empty: Math.max(part.empty, 1) } : part;
    }
    const b = shape(n.body);
    // A body that reads nothing has no positions, but its rounds still multiply the ways to read nothing: `(?:|){30}`.
    if (!b.consumes && !counting) return nothing();
    // A fixed body repeated a fixed number of times is a plain chain, a shorter chain reads the same way.
    const fixed = !b.varies && n.min === n.max;
    const open = !counting && !fixed && n.max >= LOOP_ROUNDS;
    // The engine gives up an optional round that read nothing.
    const optional = !counting ? n.max - n.min : n.max === Infinity || !b.consumes ? 0 : Math.min(n.max - n.min, MAX_OPTIONAL_COPIES);
    let acc = nothing();
    for (let k = 0; k < Math.min(n.min, open ? LOOP_ROUNDS : MAX_COPIES); k++) acc = concat(acc, build(n.body));
    if (open) return concat(acc, star(build(n.body)));
    let tail = nothing();
    for (let k = 0; k < optional && !fixed; k++) tail = { ...concat(build(n.body), tail), empty: 1 };
    return concat(acc, tail);
  };
  return { positions, follow, build, star };
}

/** Is there a text the repeat `body*` reads along two different ways? */
function loopIsAmbiguous(body: Node, sample: number[], shape: (n: Node) => Shape, budget: Budget): boolean {
  const { positions, follow, build, star } = automaton(false, shape, budget);
  star(build(body));

  const size = positions.length;
  const chars = positions.map((has) => sample.filter(has));
  spend(budget, size * sample.length);
  const masks = chars.map((list) => new Set(list));
  const overlaps = new Int8Array(size * size);
  const overlap = (p: number, q: number): boolean => {
    let v = at(overlaps, p * size + q);
    if (v === 0) {
      const [a, b] = at(chars, p).length <= at(chars, q).length ? [p, q] : [q, p];
      const list = at(chars, a), mask = at(masks, b);
      spend(budget, list.length);
      v = list.some((c) => mask.has(c)) ? 1 : -1;
      overlaps[p * size + q] = v;
    }
    return v === 1;
  };

  // Tarjan over pairs of positions, started from the pairs (q,q).
  const successors = (node: number): number[] => {
    const p = Math.floor(node / size), q = node % size;
    const out: number[] = [];
    const fromP = at(follow, p), fromQ = at(follow, q);
    spend(budget, fromP.size * fromQ.size);
    for (const x of fromP.keys()) for (const y of fromQ.keys()) if (overlap(x, y)) out.push(x * size + y);
    return out;
  };
  const index = new Map<number, number>();
  const low = new Map<number, number>();
  const component = new Map<number, number>();
  const stack: number[] = [];
  let components = 0;
  for (let start = 0; start < size; start++) {
    const root = start * size + start;
    if (index.has(root) || at(chars, start).length === 0) continue;
    const todo: { node: number; next: number[]; at: number }[] = [];
    const visit = (node: number): void => {
      low.set(node, index.size);
      index.set(node, index.size);
      stack.push(node);
      todo.push({ node, next: successors(node), at: 0 });
    };
    visit(root);
    while (todo.length > 0) {
      const top = at(todo, todo.length - 1);
      const child = top.next[top.at++];
      if (child !== undefined) {
        if (!index.has(child)) visit(child);
        else if (!component.has(child)) low.set(top.node, Math.min(low.get(top.node) ?? 0, index.get(child) ?? 0));
        continue;
      }
      todo.pop();
      const parent = todo[todo.length - 1];
      if (parent !== undefined) low.set(parent.node, Math.min(low.get(parent.node) ?? 0, low.get(top.node) ?? 0));
      if (low.get(top.node) !== index.get(top.node)) continue;
      let diagonal = false, other = false;
      let member: number;
      do {
        member = stack.pop() ?? top.node;
        component.set(member, components);
        if (Math.floor(member / size) === member % size) diagonal = true;
        else other = true;
      } while (member !== top.node);
      if (diagonal && other) return true;
      components++;
    }
  }
  // An edge that can be taken in two ways and leads back: `(\w{1,9}){20}`.
  for (let p = 0; p < size; p++) {
    for (const [q, ways] of at(follow, p)) {
      if (ways > 1 && at(chars, p).length > 0 && component.get(p * size + p) === component.get(q * size + q)) return true;
    }
  }
  return false;
}

// ── the number of ways ──────────────────────────────────────────────────────────────────────────────────────────────
/** An upper bound of the paths through a part, from the tree alone, capped above MAX_WAYS. */
function bounds(shape: (n: Node) => Shape): (n: Node) => number {
  const memo = new Map<Node, number>();
  const cap = (v: number): number => Math.min(v, MAX_WAYS + 1);
  const of = (n: Node): number => {
    const seen = memo.get(n);
    if (seen !== undefined) return seen;
    let v = 1;
    if (n.t === "seq") v = n.items.reduce((m, x) => cap(m * of(x)), 1);
    else if (n.t === "alt") v = n.items.reduce((m, x) => cap(m + of(x)), 0);
    else if (n.t === "ref") v = n.to === null ? 1 : cap(of(n.to) + (n.optional ? 1 : 0));
    else if (n.t === "rep") {
      const w = of(n.body);
      const optional = n.max === Infinity || !shape(n.body).consumes ? 0 : Math.min(n.max - n.min, MAX_OPTIONAL_COPIES);
      for (let k = 0; k < optional; k++) v = cap(1 + w * v);
      for (let k = 0; k < Math.min(n.min, MAX_COPIES); k++) v = cap(v * w);
    }
    memo.set(n, v);
    return v;
  };
  return of;
}

/** The paths an engine walks on the worst text from the start of `node`: the paths alive after each character, summed along that text. Stops above
 *  MAX_WAYS. A state is the positions that may read the next character, each with the number of paths that wait there; a position only leads further
 *  into the pattern, so the states form no circle and each is judged once. */
function mostWays(node: Node, sample: number[], shape: (n: Node) => Shape, budget: Budget): number {
  const { positions, follow, build } = automaton(true, shape, budget);
  // Behind the node stands a mark that reads nothing, so that the ways to arrive at the end are counted too.
  const start = build({ t: "seq", items: [node, { t: "set", has: () => false }] });
  // The characters the positions tell apart: each class marks the positions that read it.
  spend(budget, positions.length * sample.length);
  const classes = new Map<string, Uint8Array>();
  for (const c of sample) {
    const hit: number[] = [];
    positions.forEach((has, p) => { if (has(c)) hit.push(p); });
    const id = hit.join();
    if (hit.length === 0 || classes.has(id)) continue;
    const marks = new Uint8Array(positions.length);
    for (const p of hit) marks[p] = 1;
    classes.set(id, marks);
  }
  // Flat arrays from here on: this is the hot part, and its time is what the budget bounds.
  interface State { at: Int32Array; n: Float64Array }
  const flat = (ways: Ways): State => ({ at: Int32Array.from(ways.keys()), n: Float64Array.from(ways.values()) });
  const edges = follow.map(flat);
  const sums = new Float64Array(positions.length);
  interface Step { state: State; id: string; paths: number }
  /** The states behind one more character, the one with the most paths last. */
  const behind = (state: State): Step[] => {
    const found: Step[] = [];
    for (const reads of classes.values()) {
      spend(budget, state.at.length);
      const touched: number[] = [];
      let paths = 0;
      for (let k = 0; k < state.at.length; k++) {
        const p = state.at[k] ?? 0;
        if (reads[p] !== 1) continue;
        const to = at(edges, p), n = state.n[k] ?? 0;
        spend(budget, to.at.length);
        for (let j = 0; j < to.at.length; j++) {
          const q = to.at[j] ?? 0, before = sums[q] ?? 0;
          if (before === 0) touched.push(q);
          const sum = Math.min(MAX_WAYS + 1, before + n * (to.n[j] ?? 0));
          sums[q] = sum;
          paths += sum - before;
        }
      }
      if (touched.length === 0) continue;
      spend(budget, 4 * touched.length);
      const next: State = { at: Int32Array.from(touched).sort(), n: new Float64Array(touched.length) };
      // Two hashes name the state; writing its numbers out as text costs more than all the counting.
      let h = 0x811c9dc5, g = 0x01000193;
      for (let k = 0; k < next.at.length; k++) {
        const q = next.at[k] ?? 0, n = sums[q] ?? 0;
        next.n[k] = n;
        sums[q] = 0;
        h = Math.imul(Math.imul(h ^ q, 0x01000193) ^ n, 0x01000193);
        g = Math.imul(Math.imul(g ^ n, 0x5bd1e995) ^ q, 0x5bd1e995);
      }
      found.push({ state: next, id: `${next.at.length},${h},${g}`, paths });
    }
    return found.sort((a, b) => a.paths - b.paths);
  };
  let paths = start.empty;
  for (const n of start.first.values()) paths += n;
  if (paths > MAX_WAYS) return paths;
  // `beyond`: the most paths behind a state that is done.
  const beyond = new Map<string, number>();
  const open = [{ id: "", paths, upTo: paths, rest: behind(flat(start.first)), most: 0 }];
  for (;;) {
    const top = at(open, open.length - 1);
    const next = top.rest.pop();
    if (next === undefined) {
      open.pop();
      beyond.set(top.id, top.most);
      const parent = open[open.length - 1];
      if (parent === undefined) return top.paths + top.most;
      parent.most = Math.max(parent.most, top.paths + top.most);
      continue;
    }
    const done = beyond.get(next.id);
    const upTo = top.upTo + next.paths + (done ?? 0);
    if (upTo > MAX_WAYS) return upTo;
    if (done !== undefined) top.most = Math.max(top.most, next.paths + done);
    else open.push({ id: next.id, paths: next.paths, upTo, rest: behind(next.state), most: 0 });
  }
}

/** Can one text be read along more than MAX_WAYS paths? A lookaround runs once per path that reaches it, so its ways multiply. */
function tooManyWays(parsed: Parsed, shape: (n: Node) => Shape): boolean {
  const parts = [parsed.root, ...parsed.looks];
  const bound = bounds(shape);
  if (parts.reduce((m, n) => m * bound(n), 1) <= MAX_WAYS) return false;
  const budget = { left: COUNT_BUDGET };
  let ways = 1;
  for (const part of parts) {
    if (bound(part) === 1) continue;
    ways *= Math.max(1, mostWays(part, parsed.sample, shape, budget));
    if (ways > MAX_WAYS) return true;
  }
  return false;
}

/** A part of `source` that reads one text in more than one way (a repeat without end) or in more than MAX_WAYS ways, or `null`. `alternates` says whether
 *  it holds a `|`. `flags` as for `new RegExp`; without them the reading that refuses more is taken. Never throws; a source that does not parse is `null`
 *  (the engine reports it). */
export function findAmbiguousRepeat(source: string, flags?: string): { alternates: boolean } | null {
  try {
    const parsed = parse(source, flags);
    const { root, sample } = parsed;
    const shape = shapes();
    const budget = { left: WORK_BUDGET };
    const todo: { node: Node; judged: boolean }[] = [{ node: root, judged: false }];
    for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
      const { node } = next;
      let { judged } = next;
      if (node.t === "rep" && !judged && node.max > 1) {
        const b = shape(node.body);
        if (b.varies && b.consumes && node.max * b.rounds >= LOOP_ROUNDS) {
          const found = { alternates: b.alternates };
          if (b.nullable && node.min >= LOOP_ROUNDS) return found;
          if (loopIsAmbiguous(node.body, sample, shape, budget)) return found;
          judged = true; // its repeats are part of that automaton; a lookaround inside is not
        }
      }
      if (node.t === "rep") todo.push({ node: node.body, judged });
      else if (node.t === "look") todo.push({ node: node.body, judged: false });
      else if (node.t === "seq" || node.t === "alt") for (const item of node.items) todo.push({ node: item, judged });
    }
    return tooManyWays(parsed, shape) ? { alternates: shape(root).alternates } : null;
  } catch (err) {
    if (err instanceof Broken) return null;
    // Too large or too deep to judge (also the engine's stack): refused.
    return { alternates: false };
  }
}
