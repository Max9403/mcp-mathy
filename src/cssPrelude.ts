/* Pure CSS-text surgery. No mathjs import: every function here runs BEFORE parsing,
   because mathjs cannot express var(), a glued `50%`, or the `rem()` function. */

/** Replace comments with equal-length blanks so line/column counts survive. */
export const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));

/** `50%` → `(50 * pct / 100)`. `pct` is the registered 1% unit (whole basis per plan);
    the space-before-`%` lookbehind keeps `17 % 5` as mathjs modulo. Limitation: `)`-glued
    percentages (`(2 + 3)%`) are NOT expanded — rewriting the whole balanced group would
    have to splice text the regex never matched, and leaving it alone is honest. */
export function expandPercentages(src: string): string {
  const re = /(?<![\w%)])(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)%/g;
  return src.replace(re, (_match, num: string) => `(${num} * pct / 100)`);
}

/** `rem(` the CSS function cannot coexist with the `rem` length unit: rename the call to
    `cssrem(`. The `-`/word-char guard keeps `calc(2rem * 3)` (a unit) untouched, and the
    intermediate token makes the rename idempotent. */
export const renameRemFn = (src: string) =>
  src.replace(/(^|[^\w$-])rem\s*\(/g, "$1__CSSREM__(").replace(/__CSSREM__\(/g, "cssrem(");

/** CSS round strategies are identifiers mathjs would read as symbols; canonicalize spelling. */
export const renameRoundKeywords = (src: string) =>
  src.replace(/\bto-zero\b/g, "tozero").replace(/\bline-width\b/g, "linewidth");

const IN_TAIL = /(?:^|(?<=[\s)]))in\s+([a-zA-Z°µ][a-zA-Z°µ0-9^*/ .-]*?)\s*$/;
/** Split a trailing ` in <unit>` conversion request (math mode honours it per line). */
export function extractConversion(src: string): { expression: string; unit?: string } {
  const match = IN_TAIL.exec(src);
  if (!match) return { expression: src };
  const unit = match[1].trim();
  if (!unit) return { expression: src };
  return { expression: src.slice(0, match.index).trim() || src, unit };
}

/** Find the balanced close of the call opened at `open` (index of `(`); returns
    [closeIndex, firstTopLevelComma] or [-1, -1] when unbalanced. */
function scanCall(src: string, open: number): [number, number] {
  let depth = 1, comma = -1;
  for (let j = open + 1; j < src.length; j++) {
    const c = src[j];
    if (c === "(") depth++;
    else if (c === ")") { depth--; if (!depth) return [j, comma]; }
    else if (c === "," && depth === 1 && comma < 0) comma = j;
  }
  return [-1, -1];
}

/** Resolve var()/env() as text before parsing: mathjs reads `var(--x)` as `var(-(-x))`.
    Balanced-paren scanner (not a regex): fallbacks may nest — `var(--a, calc(10px + var(--b)))`
    — and the old non-greedy pattern stopped fallbacks at the first `)`, leaking an inner
    `var(` into the parsed expression ("Undefined function var"). Recursion resolves nested
    references inside both values and fallbacks, so `--x: calc(var(--y) * 2)` chains work too.
    Throws on an undefined property without fallback and on a reference cycle; a
    non-`--` name (env(vw), env(safe-area-inset-top)) is left for the engine's env() handler. */
export function substituteVars(src: string, table: Map<string, string>, stack: string[] = []): string {
  const call = /(?:var|env)\s*\(/gi;
  let out = "";
  let i = 0;
  for (;;) {
    call.lastIndex = i;
    const m = call.exec(src);
    if (!m) return out + src.slice(i);
    const open = src.indexOf("(", m.index);
    const [close, comma] = scanCall(src, open);
    if (close < 0) return out + src.slice(i); // unbalanced: leave the rest verbatim
    const name = (comma < 0 ? src.slice(open + 1, close) : src.slice(open + 1, comma)).trim();
    if (!/^--[\w-]+$/.test(name)) { // not a custom property: engine env() handles it
      out += src.slice(i, close + 1);
      i = close + 1;
      continue;
    }
    const key = name.toLowerCase();
    if (stack.includes(key)) throw new Error(`circular var() reference: ${[...stack, key].join(" -> ")}`);
    const own = table.get(key);
    const fallback = comma < 0 ? "" : src.slice(comma + 1, close).trim();
    if (own === undefined && !fallback) throw new Error(`${name} is not defined`);
    out += src.slice(i, m.index) + `(${substituteVars(own ?? fallback, table, [...stack, key]).trim()})`;
    i = close + 1;
  }
}

export type Declaration = { property: string; value: string; important: boolean; line: number };
/** Split any CSS-ish text into declarations. Selectors, `{`/`}` and at-rule preludes
    (`@media (min-width: 600px)`) are dropped structurally — a `:` inside them never forms
    a chunk because braces end one. Tracks the line a declaration starts on. */
export function splitDeclarations(src: string): Declaration[] {
  const clean = stripComments(src);
  const out: Declaration[] = [];
  let buf = "", line = 1, lineAt = 1;
  const flush = () => {
    const text = buf.trim();
    buf = "";
    if (!text) return;
    const colon = text.indexOf(":");
    if (colon <= 0) return;
    const prop = text.slice(0, colon).trim();
    if (!/^(--[\w-]+|[A-Za-z-][\w-]*)$/.test(prop)) return;
    const rawValue = text.slice(colon + 1).trim();
    const important = /!\s*important$/i.test(rawValue);
    out.push({
      property: prop.toLowerCase(),
      value: rawValue.replace(/!\s*important$/i, "").trim(),
      important,
      line: lineAt,
    });
  };
  for (const c of clean) {
    if (c === "\n") { line++; if (!buf.trim()) lineAt = line; buf += c; continue; }
    if (c === ";" || c === "{" || c === "}") { flush(); lineAt = line; continue; }
    if (!buf.trim()) lineAt = line;
    buf += c;
  }
  flush();
  return out;
}

export type MathSpan = { start: number; end: number; text: string };
export const MATH_FN_SPAN_RE =
  /\b(?:calc|min|max|clamp|round|mod|cssrem|hypot|abs|sign|sqrt|pow|exp|log|sin|cos|tan|asin|acos|atan|atan2|lerp|smoothstep|mapRange|wrapAngle)\s*\(/gi;
/** Balanced-paren spans of recognised math functions, left-to-right. */
export function findMathSpans(src: string): MathSpan[] {
  const out: MathSpan[] = [];
  const re = new RegExp(MATH_FN_SPAN_RE.source, "gi");
  let match: RegExpExecArray | null;
  while ((match = re.exec(src))) {
    let depth = 0, i = match.index + match[0].length - 1;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "(") depth++;
      else if (c === ")") { depth--; if (!depth) break; }
    }
    if (i >= src.length) continue;
    out.push({ start: match.index, end: i + 1, text: src.slice(match.index, i + 1) });
    re.lastIndex = i + 1;
  }
  return out;
}

export const UNIT_TOKEN_RE = /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?(?:[a-zA-Z°µ]+%?|%)?/;

export type ValueAnalysis = { pure: boolean; spans: number; operators: number; tokens: number };
/** A value is "pure" when every character is whitespace, an operator/paren/comma, a
    number(+unit) token, or a recognised math span; anything else is shorthand syntax.
    `tokens` counts every number token, unit-bearing or bare — `line-height: 1.5` is one
    value, `6px 1.5em` is a two-component list. */
export function analyzeValue(src: string): ValueAnalysis {
  const spans = findMathSpans(src);
  let i = 0, operators = 0, tokens = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c) || "[]{}!:".includes(c)) { i++; continue; }
    if ("+-*/(),".includes(c)) { if ("+-*/".includes(c)) operators++; i++; continue; }
    const span = spans.find((sp) => sp.start === i);
    if (span) { i = span.end; continue; }
    const tok = UNIT_TOKEN_RE.exec(src.slice(i));
    if (tok) { tokens++; i += tok[0].length; continue; }
    return { pure: false, spans: spans.length, operators, tokens };
  }
  return { pure: true, spans: spans.length, operators, tokens };
}
/** One expression iff a lone token, a math span, or a depth-0 infix/postfix operator;
    two space-separated unit tokens are a CSS shorthand instead. */
export const isSingleValue = (a: ValueAnalysis) =>
  a.pure && (a.tokens === 1 || a.spans > 0 || a.operators > 0);

/** Strip one balanced outer paren layer, repeatedly (`(calc(...))` → `calc(...)`). */
export function unwrapParens(src: string): string {
  let t = src.trim();
  while (t.startsWith("(") && t.endsWith(")")) {
    let depth = 0, wraps = true;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (c === "(") depth++;
      else if (c === ")") { depth--; if (!depth && i !== t.length - 1) { wraps = false; break; } }
    }
    if (!wraps) break;
    t = t.slice(1, -1).trim();
  }
  return t;
}

/** Split on whitespace outside parens/brackets/quotes (`translateX(calc(1px + 2px)) 45deg`). */
export function splitTopLevel(src: string): string[] {
  const out: string[] = [];
  let depth = 0, quote = "", start = -1;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) { if (c === quote) quote = ""; continue; }
    if (c === "'" || c === '"') { quote = c; continue; }
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (/\s/.test(c) && depth === 0) { if (start >= 0 && i > start) out.push(src.slice(start, i)); start = -1; continue; }
    if (start < 0) start = i;
  }
  if (start >= 0) out.push(src.slice(start));
  return out;
}

/** CSS-only markers. Bare unit tokens are deliberately NOT markers, or `2 m + 30 cm`
    and `1chain in m` would be swallowed into CSS mode. */
export const looksLikeCss = (src: string) =>
  /[{}]/.test(src) ||
  /^[ \t]*(--[\w-]+|[a-z][\w-]*)[ \t]*:/m.test(src) ||
  /\b(?:calc|var|env|minmax|clamp|cssrem)\s*\(/i.test(src) ||
  /\b(?:mod|rem|round|hypot|abs|sign)\s*\(\s*[a-z-]+\s*,/i.test(src) ||
  /\d%/.test(src) ||
  /!\s*important\b/i.test(src);

/** Lone `<number><unit>` component — the only thing a shorthand rewrite may substitute. */
export const LONE_UNIT_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?[a-zA-Z°µ]+%?$/;
