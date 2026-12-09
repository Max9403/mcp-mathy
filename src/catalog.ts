import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { stem, stemWords } from "./stemmer";

/* The authoritative capability inventory. Pure data — no engine build, no env — so it is
   instant and deterministic. tests/unit/catalog.test.ts enforces the contract in both
   directions' essentials: every function named here must exist on a real engine, every
   unit token must evaluate. Do not list a unit from memory (min, Bq, lx and Ω all LOOK
   plausible and are all wrong: min is shadowed by the min() function, the rest do not
   exist in mathjs). */

export type CatalogEntry = { display: string; engineName?: string; signature: string; note?: string; example?: string };
export type CatalogGroup = { title: string; entries: CatalogEntry[] };
export type UnitFamily = { family: string; units: string; note?: string };
export type SyntaxNote = { topic: string; note: string };

export const CATALOG: { functions: CatalogGroup[]; units: UnitFamily[]; syntax: SyntaxNote[] } = {
  functions: [
    {
      title: "CSS value functions",
      entries: [
        { display: "calc", signature: "(x)", note: "identity; parentheses do the grouping", example: "calc(100vw - 2rem)" },
        { display: "min", signature: "(a, b, …)", note: "flat-reduces; arrays and units OK; shadows mathjs' minute unit", example: "min(100vw, 45ch + 2rem)" },
        { display: "max", signature: "(a, b, …)", note: "same as min", example: "max(300px, 40vh)" },
        { display: "clamp", signature: "(lo, v, hi)", note: "max(lo, min(v, hi))", example: "clamp(1rem, 2.5vw, 2rem)" },
        { display: "round", signature: "(value, step) | (strategy, value[, step])", note: "strategies: up down nearest to-zero line-width (nearest multiple of 1lh); round(v, 0) → NaN", example: "round(up, 101px, 25px) → 125px" },
        { display: "mod", signature: "(a, b)", note: "floored remainder (CSS sign of a); mathjs mod(21,-4)=-3 stays in math mode", example: "mod(405deg, 360deg) → 45deg" },
        { display: "rem", engineName: "cssrem", signature: "(a, b)", note: "toward-zero remainder — the CSS function; the length unit `rem` never collides (unit form has no `(`)", example: "rem(-70px, 20px) → -10px" },
        { display: "hypot", signature: "(a, b, …)", note: "unit-aware; first operand's unit wins", example: "hypot(3px, 4px) → 5px" },
        { display: "abs", signature: "(x)", example: "abs(20px - 100px) → 80px" },
        { display: "sign", signature: "(x)", note: "always dimensionless", example: "sign(20vh - 100px) → 1" },
      ],
    },
    {
      title: "Geometry & geo",
      entries: [
        { display: "distance", signature: "(pointA, pointB)", note: "flat Euclidean; unit-aware point↔point; numeric-only for point/line/plane forms", example: "distance([1px,2px],[4px,6px]) → 5px" },
        { display: "norm", signature: "(v[, p])", note: "Euclidean p=2 supports units; other p numeric-only", example: "norm([3px,4px]) → 5px" },
        { display: "haversine", signature: "([lat,lon], [lat,lon][, radius])", note: "great-circle (curved surface) distance — the globe one, not the straight chord; angles as deg/rad/turn/grad or bare degrees; radius number=km or any length, default mean Earth 6371 km; works for Moon/Sun by passing radius; sphere model, not WGS84 (≈0.2% city-scale)", example: "haversine([51.5072deg,-0.1276deg],[48.8566deg,2.3522deg]) → 343.5km" },
        { display: "atan2", signature: "(y, x)", note: "two same-dimension lengths → angle in deg; numbers → radians", example: "atan2(1px, 1px) → 45deg" },
        { display: "dot", signature: "(a, b)", example: "dot([1,2,3],[4,5,6]) → 32" },
        { display: "cross", signature: "(a, b)", example: "cross([1,0,0],[0,1,0]) → [0,0,1]" },
      ],
    },
    {
      title: "Trigonometry",
      entries: [
        { display: "sin cos tan", signature: "(angle)", note: "accepts deg rad grad turn units and plain radians", example: "cos(60deg) → 0.5" },
        { display: "asin acos atan", signature: "(ratio)", note: "return RADIANS; ` in deg|grad|turn` reinterprets the number as radians and converts", example: "asin(0.5) in deg → 30deg" },
        { display: "sec csc cot", signature: "(angle)" },
        { display: "sinh cosh tanh", signature: "(x)", note: "plus asinh acosh atanh" },
      ],
    },
    {
      title: "Linear algebra",
      entries: [
        { display: "det inv pinv", signature: "(m)", note: "pinv = pseudo-inverse (least squares)" },
        { display: "eigs qr", signature: "(m)", note: "return plain objects {values, eigenvectors} / {Q, R}" },
        { display: "lusolve lsolve usolve", signature: "(A, b)", note: "general / lower-triangular / upper-triangular linear systems", example: "lusolve([[2,1],[1,-1]],[3,0]) → [[1],[1]]" },
        { display: "transpose reshape trace kron diag", signature: "(m)" },
      ],
    },
    {
      title: "Statistics & combinatorics",
      entries: [
        { display: "mean median std quantileSeq", signature: "(xs)", note: "plus mad corr" },
        { display: "combinations permutations factorial", signature: "(n[, k])", example: "combinations(52, 5) → 2598960" },
      ],
    },
    {
      title: "Light CAS — string arguments",
      entries: [
        { display: "simplify", signature: "('expr')", example: "simplify('x + x + x') → 3 * x" },
        { display: "derivative", signature: "('expr', 'var')", example: "derivative('x^2', 'x') → 2 * x" },
        { display: "rationalize", signature: "('expr')" },
        { display: "symbolicEqual", signature: "('a', 'b')", note: "boolean identity check", example: "symbolicEqual('x*(1+x)','x+x^2') → true" },
        { display: "polynomialRoot", signature: "(cn, …, c0)", note: "numeric roots, coefficients high→low — no symbolic equation solver exists", example: "polynomialRoot(6,-5,1) → [3, 2]" },
      ],
    },
    {
      title: "Game / graphics math",
      entries: [
        { display: "lerp mix", signature: "(a, b, t)", example: "lerp(0, 10, 0.25) → 2.5" },
        { display: "smoothstep", signature: "(e0, e1, x)" },
        { display: "mapRange", signature: "(v, inMin, inMax, outMin, outMax)" },
        { display: "wrapAngle", signature: "(deg)", note: "to (-180, 180]", example: "wrapAngle(405) → 45" },
        { display: "rsqrt", signature: "(x)", note: "1/√x, fast inverse square root" },
        { display: "step", signature: "(edge, x)", note: "0 below edge, 1 at/above" },
        { display: "fract", signature: "(x)", note: "fractional part" },
        { display: "toDegrees toRadians", signature: "(x)" },
      ],
    },
  ],
  units: [
    { family: "absolute", units: "px pt pc Q in cm mm km ft yd mi", note: "px = 1/96in; pt = 1/72in; pc = 1/6in; Q = 0.25mm" },
    { family: "screen", units: "dpi dppx dpcm", note: "dpi = 1/96px" },
    { family: "font-relative", units: "em rem ex ch cap ic lh rcap rch rex ric rlh", note: "defaults at rootFontSize 16: em=rem=16px, ex=ch=8px (½), cap=10.24px (0.64), ic=16px, lh=24px (1.5) — typographic stand-ins, overridable via env.rootFontSize" },
    { family: "viewport", units: "vw vh vi vb vmin vmax svw svh svi svb svmin svmax lvw lvh lvi lvb lvmin lvmax dvw dvh dvi dvb dvmin dvmax", note: "vw = viewportWidth/100 (default 1440×810); s/l/d = small/large/dynamic viewport variants" },
    { family: "container", units: "cqi cqw cqb cqh cqmin cqmax", note: "container query size units: inline/width, block/height, min/max of a query container; default = initial containing block (viewport)" },
    { family: "angle", units: "turn deg rad grad", note: "turn = 2π rad" },
    { family: "time", units: "s ms h day Hz kHz", note: "no `min` — the CSS min() function shadows mathjs' minute unit; write 60 s" },
    { family: "percent", units: "%", note: "glued `N%` expands against percentageBasis (default = container width); spaced `a % b` stays mathjs modulo" },
    { family: "physical (mathjs)", units: "m kg g lb oz N J W Pa A V K C F T H VA ohm l L mol cd inch mile chain rod acre hectare litre ton stone cups pints teaspoon", note: "all measured to evaluate; `ohm` works but the Ω symbol does not; Bq/lx/sr/Gy/Sv are not in mathjs" },
  ],
  syntax: [
    { topic: "mode auto-detect", note: "CSS markers: `{}`, `prop:` line, `calc( var( env( minmax( clamp(`, `round(<strategy>,`, glued `50%`, `!important`. Everything else math. Force with mode: \"math\"|\"css\"." },
    { topic: "conversion", note: "append ` in <unit>`: `1m/s in km/h` → 3.6km/h. A plain number + angle target is read as RADIANS: `asin(0.5) in deg` → 30deg. Other number+unit mismatch is an error." },
    { topic: "custom properties", note: "`var(--x)`/`env(--x)` resolve as text in source order (last wins); pass values via vars with '--' keys; missing-without-fallback and cycles are per-declaration errors." },
    { topic: "vars in math mode", note: "identifier keys bind numbers, nested arrays, or expression strings ('60deg' becomes a real angle). Keys that are unit names (m, s, N…) warn — the parser reads them as units." },
    { topic: "environment", note: "env: rootFontSize, viewportWidth/Height, containerWidth/Height, percentageBasis, dpr (adds snappedCssText to px), out (px in CSS, natural in math), precision (10 sig digits). Every response echoes the environment." },
    { topic: "shorthand values", note: "space-separated lists (padding, border, background…) rewrite math spans and lone `<number><unit>` components only; keywords, hex colours, and `1rem/1.5` ratios stay verbatim." },
    { topic: "big results", note: "context budget: results over 1024 elements are truncated to a top-left 4×4 corner (wide vector: first 8 values) with the true `shape` and a note — a raw 128×128 would cost the caller ~35K tokens. Calls are stateless — to see more, slice in one expression (A[1:8, 1:8]), reduce (sum/trace/mean/norm), lower precision, or pass A via vars." },
    { topic: "matrix limits", note: "dense mathjs, single-threaded, JS numbers: n=256 product ~28 ms, n=512 ~215 ms, int32-precision. Good for verifying a hand-computed 3×3 or a small embedding dot; not for training-scale tensors — no sparse matrices, no float64 control, no GPU." },
    { topic: "not supported", note: "`fr` grid tracks, colour math, CSS cascade/@media conditions, symbolic equation solving (use polynomialRoot/lusolve), ellipsoid geodesics (haversine is sphere-only)." },
  ],
};

export type CatalogSubset = typeof CATALOG;

/* Search: rank catalog items by how well query tokens fit their own text (name, signature,
   note, example, family, topic). Hyphens are separators on both sides, so "great-circle" and
   "great circle" behave alike. A token matches an item two ways, and the stronger one wins:
     • stem match (weight 3): the token's Porter stem equals a whole word's stem in the item —
       this folds colour/color, solving/solves/solved, distance/distances, analyse/analyze.
     • substring match (weight 1): the raw token appears inside the text — keeps abbreviations
       that stemming can't invent ("inv"→pinv, "hav"→haversine, "quantile"→quantileSeq).
   Items are scored with inverse-document-frequency (IDF): a token appearing in most entries
   ("a", "of", "root") carries no signal and cannot pull an item in on its own.
   Why not a plain AND filter — `query:"viewport units"` then DROPPED the viewport family
   (the generic word "units" is absent from its note) and returned only container; adding a
   word flipped the answer. Why not plain OR — "sign of a" then returned all 38 functions
   because "a"/"of" match everything. IDF + a qualification floor keeps the right item first
   and trims the tail. Substring not regex; stemming folds inflection but there is no synonym
   graph. The floor is empirical: tuned by tests/unit/catalog.test.ts against real queries. */
const normalize = (s: string): string => s.toLowerCase().replace(/-/g, " ");

/* One flat text blob per catalog item; its stemmed word-set powers word/stem matching, its
   raw form powers substring/abbreviation matching. Used for both ranking and document freq. */
type Doc = { raw: string; words: Set<string> };
const fields = (item: Record<string, string | undefined>): string =>
  normalize(Object.values(item).filter((v): v is string => v !== undefined).join("  "));
const toDoc = (raw: string): Doc => ({ raw, words: stemWords(raw) });
const CORPUS: Doc[] = [
  ...CATALOG.functions.flatMap((g) => g.entries.map((e) => toDoc(fields({ ...e, title: g.title })))),
  ...CATALOG.units.map((u) => toDoc(fields(u))),
  ...CATALOG.syntax.map((s) => toDoc(fields(s))),
];

/* Token weight: stem-word hit 3, substring hit 1, times IDF. IDF = log(1 + N/df) over items
   that match the token at all (stem or substring) — ~0 when most items match, large for a
   distinctive token, so common words cannot qualify alone. */
const itemMatches = (doc: Doc, token: string, tokenStem: string): boolean =>
  doc.words.has(tokenStem) || doc.raw.includes(token);
const tokenWeight = (doc: Doc, token: string, tokenStem: string): number => {
  if (!itemMatches(doc, token, tokenStem)) return 0;
  const wordHit = doc.words.has(tokenStem);
  const df = CORPUS.filter((d) => itemMatches(d, token, tokenStem)).length || 1;
  return (wordHit ? 3 : 1) * Math.log(1 + CORPUS.length / df);
};
const QUALIFY = 2.4; // one distinctive stem/whole-word (≥7) or substring (≥2.4) hit passes; a common-word substring (≤1) does not


/* IDF only measures lexical rarity, not genericity: "units"/"function" are the catalog's own
   section words (every line is about a unit or a function) yet appear in only a few notes, so
   IDF scores them high and they flip rankings — `query:"viewport units"` ranked container over
   viewport because container's note happens to contain "units". A curated stopword list (schema
   vocabulary + English function words) supplies the semantic signal IDF lacks. Queries made
   only of stopwords return the full catalog, which is the right answer for "what units exist?". */
const STOPWORDS = new Set([
  // schema vocabulary: every catalog line is "about" one of these, so they discriminate nothing
  "unit", "units", "function", "functions", "syntax", "query", "param", "params", "parameter",
  // English function words + negations + interrogatives: whole-word-matching these is noise
  // ("no such thing" must return nothing, not the "has no `(`" rem note)
  "the", "of", "to", "in", "on", "for", "and", "or", "is", "are", "was", "were", "with", "by",
  "from", "as", "at", "be", "an", "that", "this", "it", "via", "no", "not", "such", "thing",
  "things", "what", "how", "when", "where", "why", "can", "could", "would", "should", "do",
  "does", "did", "want", "need", "like", "just", "into", "over", "under", "than", "then",
  "also", "only", "there", "here", "which", "while",
]);

/* scored returns {item, s}; we keep the score so whole groups can sort by their best hit —
   otherwise cross-category relevance is hidden by declaration order (a phrase-matched
   "rsqrt" would sit below noise in an earlier group). */
const scored = <T>(items: T[], toDocOf: (item: T) => Doc, tokens: string[], stems: Map<string, string>, phrase: string): { item: T; s: number }[] =>
  items
    .map((item) => {
      const doc = toDocOf(item);
      let s = tokens.reduce((sum, t) => sum + tokenWeight(doc, t, stems.get(t)!), 0);
      if (phrase && doc.raw.includes(phrase)) s += 10; // the query appears verbatim back-to-back: an intentional mention
      return { item, s };
    })
    .filter((x) => x.s >= QUALIFY)
    .sort((a, b) => b.s - a.s);

export function filterCatalog(query?: string): CatalogSubset {
  const full = { functions: CATALOG.functions, units: CATALOG.units, syntax: CATALOG.syntax };
  const raw = normalize(query ?? "").trim().split(/\s+/).filter((t) => t.length > 1);
  const tokens = [...new Set(raw.filter((t) => !STOPWORDS.has(t)))];
  if (!tokens.length) return full; // only stopwords ("units"): the honest answer is everything
  const stems = new Map(tokens.map((t) => [t, stem(t)]));
  const phrase = normalize(query ?? "").trim().replace(/\s+/g, " ");
  const functions = CATALOG.functions
    .map((g) => ({
      title: g.title,
      entries: scored(g.entries, (e) => toDoc(fields({ ...e, title: g.title })), tokens, stems, phrase),
    }))
    .filter((g) => g.entries.length)
    .sort((a, b) => b.entries[0].s - a.entries[0].s) // best-matching category first
    .map((g) => ({ title: g.title, entries: g.entries.map((x) => x.item) }));
  return {
    functions,
    units: scored(CATALOG.units, (u) => toDoc(fields(u)), tokens, stems, phrase).map((x) => x.item),
    syntax: scored(CATALOG.syntax, (s) => toDoc(fields(s)), tokens, stems, phrase).map((x) => x.item),
  };
}

export function renderCatalogText(subset: CatalogSubset = CATALOG): string {
  const lines: string[] = ["functions:"];
  for (const group of subset.functions) {
    lines.push(`  ${group.title}`);
    for (const e of group.entries) {
      const detail = [e.note, e.example && `e.g. ${e.example}`].filter(Boolean).join(" — ");
      lines.push(`    ${e.display} ${e.signature}${detail ? `: ${detail}` : ""}`);
    }
  }
  lines.push("units:");
  for (const u of subset.units) lines.push(`  ${u.family}: ${u.units}${u.note ? ` — ${u.note}` : ""}`);
  lines.push("syntax:");
  for (const s of subset.syntax) lines.push(`  ${s.topic}: ${s.note}`);
  return lines.join("\n");
}

const countItems = (s: CatalogSubset): number =>
  s.functions.reduce((n, g) => n + g.entries.length, 0) + s.units.length + s.syntax.length;

export function registerCatalogTool(server: McpServer): void {
  server.registerTool(
    "catalog",
    {
      title: "Search supported functions, units, and syntax",
      description:
        "The full capability inventory of the calc tool: function signatures with examples, unit families with ratios, and syntax rules. No arguments returns everything (~6 KB). `query` searches names AND descriptions AND unit lists AND notes: any word matching an item counts as a hit, items matching more words rank first — e.g. 'great circle', 'round strategy', 'moon radius', 'least squares', 'viewport'. Call it instead of guessing what calc supports.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        query: z
          .string()
          .optional()
          .describe("words to search (names + descriptions + units + notes); case-insensitive, hyphens are separators, generic words like 'units' ignored; best matches first; not a regex; empty returns everything"),
      },
    },
    ({ query }) => {
      const subset = filterCatalog(query);
      const total = countItems(subset);
      const text = query?.trim()
        ? total
          ? `catalog(query="${query.trim()}"): ${total} matches\n\n${renderCatalogText(subset)}`
          : `catalog(query="${query.trim()}"): no matches. Try one word (e.g. 'round'), or call without query for the full list.`
        : renderCatalogText(subset);
      return {
        content: [{ type: "text" as const, text }],
        structuredContent: subset as unknown as Record<string, unknown>,
        isError: false,
      };
    },
  );
}
