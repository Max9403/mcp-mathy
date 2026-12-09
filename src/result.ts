import type { Unit } from "mathjs";
import type { Engine } from "./engine";

/* Significant-digit number text: JSON-safe, `1.234e-7` survives, `-0` normalizes to `0`. */
export const trimNumber = (v: number, precision: number) => {
  if (!Number.isFinite(v)) return String(v);
  return Number(v.toPrecision(precision)).toString();
};
/* JSON has no Infinity/NaN: those results keep their text form and report value: null. */
const jsonValue = (v: number): number | null => (Number.isFinite(v) ? v : null);

/** Device-pixel-snapped px text (what a browser actually paints at this dpr). */
export const snapPx = (dpr: number, cssPx: number) => {
  const dev = cssPx * dpr;
  const snapped = dev !== 0 && Math.abs(dev) < 1 ? Math.sign(dev) / dpr : Math.trunc(dev) / dpr;
  return `${trimNumber(snapped, 10)}px`;
};

/* A mathjs Unit's printed value token: a finite number, or NaN / ±Infinity (which mathjs
   prints verbatim). Used to strip that token so what remains is the pure unit phrase. */
const VALUE_TOKEN = /^[-+]?(?:Infinity|NaN|(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)\s*/;

/** Natural unit PHRASE of a Unit value, in mathjs' own parseable spelling: everything after
    the printed value token, spacing normalized (` m / s` → `m/s`, `px deg` → `px*deg`). The
    value token includes NaN/Infinity, so non-finite results ("NaN deg", "-Infinity px") yield
    "deg"/"px" rather than a poisoned "NaN*deg" tag — the bug that made math-mode angles throw
    `Unit "NaN" not found`. Compound phrases round-trip through toNumber (`1m/s in km/h`). */
export const naturalUnit = (u: Unit): string => {
  const after = String(u).replace(VALUE_TOKEN, "");
  if (!after || /^[-+.\d]/.test(after)) return "";
  return after.trim().replace(/\s*\/\s*/g, "/").replace(/\s+/g, "*");
};

export type CalcValue =
  /* `value` is null for results JSON cannot hold (Infinity, -Infinity, NaN); text fields keep them */
  | { kind: "number"; value: number | null; formatted: string; cssText: string; snappedCssText?: string }
  | { kind: "unit"; value: number | null; unit: string; formatted: string; cssText: string; snappedCssText?: string; typed?: string }
  | { kind: "complex"; re: number; im: number; formatted: string; cssText: string }
  | { kind: "matrix"; rows: unknown[]; shape: number[]; formatted: string; cssText: string; note?: string }
  | { kind: "expression"; value: string; latex?: string; formatted: string; cssText: string }
  | { kind: "string"; value: string; formatted: string; cssText: string }
  | { kind: "components"; components: CalcValue[]; formatted: string; cssText: string };

/* An LLM agent reading a 128×128 result gets ~35K tokens it cannot use — nobody inspects
   16,384 numbers one at a time, and the payload evicts the very context the caller needs.
   Past 1024 elements (32×32 = the largest matrix read by eye) structuredContent and text
   both return the top-left 4×4 corner plus the true `shape`, flagged with a note naming the
   escape hatch (slice `A[1:16, 1:16]`, reduce `trace/sum/mean/diag`, or re-ask per region).
   The full data was still computed; a programmatic caller slices for the tail. */
const PREVIEW_ELEMENTS = 1024; // 32×32: the largest matrix a human/agent reads by eye
/* True [n, m, …] dimensions of a nested plain array (a vars-supplied matrix or an array-literal
   result). Descends while every row has equal length; stops on ragged input or a leaf. `[len]`
   alone was wrong for a 2-D array (a 200×200 reported shape [200]). */
function arrayShape(rows: unknown[]): number[] {
  if (!Array.isArray(rows[0])) return [rows.length];
  const widths = new Set(rows.map((r) => (Array.isArray(r) ? r.length : -1)));
  if (widths.size !== 1 || widths.has(-1)) return [rows.length]; // ragged or mixed: treat as 1-D
  return [rows.length, ...arrayShape(rows[0] as unknown[])];
}
const countElements = (rows: unknown[]): number =>
  Array.isArray(rows[0]) ? rows.reduce((n: number, r) => n + countElements(r as unknown[]), 0) : rows.length;
/* Top-left corner for the wire: 4 per nested axis, 8 for a plain vector (an embedding's
   first 8 dims are more useful than 4). */
const cornerRows = (rows: unknown[], depth = 0): unknown[] =>
  Array.isArray(rows[0])
    ? (rows as unknown[][]).slice(0, 4).map((r) => cornerRows(r, depth + 1))
    : rows.slice(0, depth === 0 ? 8 : 4);
/* Too-big-to-ship check: keep the corner. Callers rewrite BOTH `rows` and the formatted text —
   renderText prints cssText, so trimming only rows still sends a huge line. shape/full always
   describe the whole result; the value WAS computed, slicing fetches any part of it. */
const shrink = (rows: unknown[]): { rows: unknown[]; full: number; preview: boolean } => {
  const full = countElements(rows);
  return full <= PREVIEW_ELEMENTS ? { rows, full, preview: false } : { rows: cornerRows(rows), full, preview: true };
};
const previewNote = (shape: number[], full: number): string =>
  `full result is ${shape.join("×")} = ${full} elements; only the top-left corner is shown. Each call is stateless, so ask for what you need in ONE expression: slice a block (A[1:8, 1:8]), reduce to a scalar (sum, mean, trace, diag, norm(A)) or round to fewer digits (precision 3) — define A in the same input or via vars.`;

export type CalcError = { message: string; char?: number; hint?: string };

export function serialize(e: Engine, raw: unknown): CalcValue {
  const { m, env } = e;
  const p = env.precision;
  if (e.isUnit(raw)) {
    const dims = raw.dimensions;
    const natural = naturalUnit(raw);
    if (dims.every((d) => d === 0)) {
      const value = raw.value;
      return { kind: "number", value: jsonValue(value), formatted: trimNumber(value, p), cssText: trimNumber(value, p), ...(env.dpr ? { snappedCssText: snapPx(env.dpr, value) } : {}) };
    }
    /* `out` never converts across dimensions; an unknown out falls back to natural. */
    const sameDimension = (() => { try { raw.toNumber(env.out); return true; } catch { return false; } })();
    const unit = env.out && sameDimension ? env.out : natural;
    const value = raw.toNumber(unit);
    const base = { kind: "unit" as const, value: jsonValue(value), unit, formatted: m.format(m.unit(value, unit || "1"), { precision: p }), cssText: `${trimNumber(value, p)}${unit}` };
    if (unit === "px" && env.dpr) return { ...base, snappedCssText: snapPx(env.dpr, value) };
    if (env.cssMode && dims.filter((d) => d !== 0).length > 1) {
      return { ...base, typed: "CSS typed arithmetic allows only <number> * <unit>, <unit> * <number> and <unit> / <number>; this combines two dimensions, so a browser drops the declaration" };
    }
    return base;
  }
  if (typeof raw === "number") return { kind: "number", value: jsonValue(raw), formatted: trimNumber(raw, p), cssText: trimNumber(raw, p) };
  if (typeof raw === "boolean") return { kind: "string", value: String(raw), formatted: String(raw), cssText: String(raw) };
  if (typeof raw === "string") return { kind: "string", value: raw, formatted: raw, cssText: raw };
  if (raw && typeof raw === "object") {
    if ("re" in raw && typeof raw.re === "number" && "im" in raw && typeof raw.im === "number") {
      return { kind: "complex", re: raw.re, im: raw.im, formatted: m.format(raw, { precision: p }), cssText: m.format(raw, { precision: p }) };
    }
    /* Matrix needs BOTH markers: eigs()/qr() return plain objects that also carry toArray. */
    if ("toArray" in raw && typeof raw.toArray === "function" && "size" in raw && typeof raw.size === "function") {
      const shape = raw.size() as number[];
      const s = shrink(raw.toArray() as unknown[]);
      const text = s.preview ? `${m.format(s.rows, { precision: p })} …` : m.format(raw, { precision: p });
      return { kind: "matrix", rows: s.rows, shape, formatted: text, cssText: text, ...(s.preview ? { note: previewNote(shape, s.full) } : {}) };
    }
    /* mathjs Nodes (simplify/differentiate results) */
    if ("type" in raw && typeof raw.type === "string") {
      const text = String(raw);
      let latex: string | undefined;
      try { if ("toTex" in raw && typeof raw.toTex === "function") latex = String(raw.toTex()); } catch { /* no LaTeX for this node */ }
      return { kind: "expression", value: text, latex, formatted: text, cssText: text };
    }
    /* plain arrays (polynomialRoot) BEFORE the generic-object branch */
    if (Array.isArray(raw)) {
      const shape = arrayShape(raw);
      const s = shrink(raw);
      const items = s.rows.map((x) => serialize(e, x));
      const text = `[${items.map((x) => x.cssText).join(", ")}]${s.preview ? " …" : ""}`;
      return { kind: "matrix", rows: s.rows, shape, formatted: text, cssText: text, ...(s.preview ? { note: previewNote(shape, s.full) } : {}) };
    }
    const entries = Object.entries(raw).filter(([, v]) => typeof v !== "function");
    const text = entries.map(([k, v]) => `${k}: ${serialize(e, v).cssText}`).join(", ");
    return { kind: "expression", value: text, formatted: `{ ${text} }`, cssText: `{ ${text} }` };
  }
  const text = m.format(raw, { precision: p });
  return { kind: "matrix", rows: [raw], shape: [1], formatted: text, cssText: text };
}

export function toError(err: unknown): CalcError {
  const message = err instanceof Error ? err.message : String(err);
  const char = /(?:char|index)\s+(\d+)/.exec(message)?.[1];
  const hint = /Undefined symbol fr\b/.test(message)
    ? "fr is a grid track fraction with no absolute value; resolve it against the free grid space in TypeScript"
    : /Undefined symbol|not found/.test(message)
      ? "pass the value in vars, or use a registered CSS unit"
      : /Units do not match|cannot compare units|incompatible/i.test(message)
        ? "convert with `in <unit>`"
        : undefined;
  return { message, ...(char ? { char: Number(char) } : {}), ...(hint ? { hint } : {}) };
}
