import { createEngine, type CssEnv, type Engine } from "./engine";
import {
  analyzeValue, expandPercentages, extractConversion, findMathSpans, isSingleValue,
  LONE_UNIT_RE, looksLikeCss, renameRemFn, renameRoundKeywords, splitDeclarations,
  splitTopLevel, substituteVars, unwrapParens,
} from "./cssPrelude";
import { serialize, snapPx, toError, trimNumber, type CalcError, type CalcValue } from "./result";

export type { CssEnv } from "./engine";
export type { CalcError, CalcValue } from "./result";
export { snapPx, trimNumber };

export type CalcRequest = {
  expression: string;
  mode?: "auto" | "math" | "css";
  vars?: Record<string, unknown>;
  env?: CssEnv;
};
export type CalcDeclaration = {
  property: string;
  source: string;
  resolved: string;
  line: number;
  important?: boolean;
  value?: CalcValue;
  error?: CalcError;
};
export type CalcResponse = {
  ok: boolean;
  mode: "math" | "css";
  input: string;
  environment: Record<string, unknown>;
  warnings: string[];
  result?: CalcValue;
  declarations?: CalcDeclaration[];
  error?: CalcError;
};

/* vars keys that collide with mathjs unit names: a key like `m` is read as metres, so the
   assignment is silently wrong — warn instead of pretending it took. */
export const UNIT_NAME_COLLISIONS: Record<string, true> = {
  m: true, cm: true, mm: true, km: true, in: true, ft: true, mi: true, yd: true,
  s: true, ms: true, min: true, h: true, Hz: true, kHz: true, MHz: true,
  deg: true, rad: true, grad: true, K: true, C: true, F: true, l: true, L: true,
  g: true, kg: true, N: true, J: true, W: true, Pa: true, bar: true, A: true, V: true,
  ohm: true, "Ω": true, lb: true, oz: true, ton: true, B: true, kB: true, MB: true, GB: true,
  Bq: true, mol: true, cd: true, lx: true, sr: true, G: true, T: true, H: true, S: true,
  atm: true, rpm: true, knot: true, mph: true,
};

const CSS_PREP = (text: string) => renameRoundKeywords(renameRemFn(expandPercentages(text)));

function environmentOf(e: Engine): Record<string, unknown> {
  const { env } = e;
  return {
    rootFontSizePx: env.rootFontSizePx, viewportWidthPx: env.viewportWidthPx, viewportHeightPx: env.viewportHeightPx,
    containerWidthPx: env.containerWidthPx, containerHeightPx: env.containerHeightPx, percentageBasisPx: env.percentageBasisPx,
    out: env.out, precision: env.precision, ...(env.dpr ? { dpr: env.dpr } : {}),
  };
}

const ANGLE_UNITS: Record<string, true> = { deg: true, rad: true, grad: true, turn: true };
/** Re-serialize a value after an explicit ` in <unit>` conversion.
    A dimensionless result with an ANGLE target reinterprets it as radians — that is what
    inverse trig returns (asin(0.5) in deg → 30deg). Any other number+unit mismatch is an
    honest error rather than a silently ignored conversion. */
function convert(engine: Engine, value: unknown, serialized: CalcValue, unit: string): CalcValue {
  if (serialized.kind === "number" && ANGLE_UNITS[unit] && typeof serialized.value === "number") {
    const angle = engine.m.unit(serialized.value, "rad").to(unit);
    const num = angle.toNumber(unit);
    return {
      kind: "unit", value: Number.isFinite(num) ? num : null, unit,
      formatted: engine.m.format(angle, { precision: engine.env.precision }),
      cssText: `${trimNumber(num, engine.env.precision)}${unit}`,
    };
  }
  if (serialized.kind !== "unit") throw new Error(`"${unit}" is not a unit of this value`);
  if (!engine.isUnit(value)) throw new Error(`"${unit}" is not a unit of this value`);
  const converted = value.to(unit);
  const num = converted.toNumber(unit);
  return {
    ...serialized,
    value: Number.isFinite(num) ? num : null,
    unit,
    formatted: engine.m.format(converted, { precision: engine.env.precision }),
    cssText: `${trimNumber(num, engine.env.precision)}${unit}`,
  };
}

export function calculate(req: CalcRequest): CalcResponse {
  const mode: "math" | "css" = req.mode && req.mode !== "auto" ? req.mode : looksLikeCss(req.expression) ? "css" : "math";
  const engine = createEngine({ out: mode === "css" ? "px" : "", ...req.env }, mode === "css");
  const { m, kw } = engine;
  const warnings: string[] = [];

  if (mode === "math") {
    /* One shared plain-object scope: m.evaluate reads it AND writes assignments back, so
       later lines see earlier ones (`x = 5` then `x * 2`). parser().evaluate ignores the
       scope object, so it cannot be used here. */
    const scope: Record<string, unknown> = { ...kw };
    for (const [k, v] of Object.entries(req.vars ?? {})) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) { warnings.push(`vars key "${k}" is not a valid identifier, ignored`); continue; }
      if (k in UNIT_NAME_COLLISIONS) warnings.push(`vars key "${k}" is a unit name; the parser reads it as a unit, rename the variable`);
      scope[k] = typeof v === "string" && /[a-zA-Z]/.test(v) ? m.evaluate(v, scope) : v;
    }
    try {
      const lines = req.expression.trim().split(/\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#") && !l.startsWith("//"));
      if (!lines.length) throw new Error("no expression found in input");
      let last: CalcValue | undefined;
      for (const line of lines) {
        const { expression, unit } = extractConversion(line);
        const value = m.evaluate(renameRemFn(expression), scope);
        const serialized = serialize(engine, value);
        last = unit ? convert(engine, value, serialized, unit) : serialized;
      }
      return { ok: true, mode, input: req.expression, environment: environmentOf(engine), result: last, warnings };
    } catch (err) {
      return { ok: false, mode, input: req.expression, environment: environmentOf(engine), warnings, error: toError(err) };
    }
  }

  const decls = splitDeclarations(req.expression);
  const table = new Map<string, string>();
  for (const d of decls) {
    if (!d.property.startsWith("--")) continue;
    if (table.has(d.property)) warnings.push(`${d.property} redefined at line ${d.line}; last declaration wins`);
    table.set(d.property, d.value);
  }
  for (const [k, v] of Object.entries(req.vars ?? {})) {
    if (!k.startsWith("--")) { warnings.push(`vars key ${k} ignored in CSS mode (custom properties must start with --)`); continue; }
    table.set(k, typeof v === "string" ? v : String(v));
  }

  if (!decls.length) {
    /* no `prop: value` syntax at all: the whole input is one CSS value */
    let substituted: string;
    try { substituted = substituteVars(req.expression.trim(), table); }
    catch (err) { return { ok: false, mode, input: req.expression, environment: environmentOf(engine), warnings, error: toError(err) }; }
    const { expression, unit } = extractConversion(unwrapParens(substituted));
    try {
      const value = m.evaluate(CSS_PREP(expression), kw);
      const result = serialize(engine, value);
      return {
        ok: true, mode, input: req.expression, environment: environmentOf(engine), warnings,
        result: unit ? convert(engine, value, result, unit) : result,
      };
    } catch (err) {
      return { ok: false, mode, input: req.expression, environment: environmentOf(engine), warnings, error: toError(err) };
    }
  }

  const out: CalcDeclaration[] = [];
  let ok = true;
  for (const d of decls) {
    let resolved: string;
    try { resolved = substituteVars(d.value, table); }
    catch (err) { ok = false; out.push({ property: d.property, source: d.value, resolved: d.value, line: d.line, important: d.important, error: toError(err) }); continue; }

    if (d.property.startsWith("--")) {
      /* custom properties are evaluated too; non-math values keep their resolved text */
      try {
        const value = m.evaluate(CSS_PREP(resolved), kw);
        out.push({ property: d.property, source: d.value, resolved, line: d.line, important: d.important, value: value === undefined ? { kind: "string", value: resolved, formatted: resolved, cssText: resolved } : serialize(engine, value) });
      } catch {
        out.push({ property: d.property, source: d.value, resolved, line: d.line, important: d.important, value: { kind: "string", value: resolved, formatted: resolved, cssText: resolved } });
      }
      continue;
    }

    const trimmed = unwrapParens(resolved);
    const { expression, unit: convUnit } = extractConversion(trimmed);
    const analysis = analyzeValue(unwrapParens(expression));

    if (isSingleValue(analysis)) {
      try {
        const value = m.evaluate(CSS_PREP(expression), kw);
        const serialized = serialize(engine, value);
        out.push({ property: d.property, source: d.value, resolved, line: d.line, important: d.important, value: convUnit ? convert(engine, value, serialized, convUnit) : serialized });
      } catch (err) {
        ok = false;
        out.push({ property: d.property, source: d.value, resolved, line: d.line, important: d.important, error: toError(err) });
      }
      continue;
    }

    /* shorthand: resolve math spans right-to-left, then substitute only lone <number><unit>
       components; anything else (keywords, colours, `1rem/1.5`) stays verbatim */
    let text = resolved;
    for (const sp of findMathSpans(text).reverse()) {
      try {
        const v = m.evaluate(CSS_PREP(sp.text), kw);
        text = text.slice(0, sp.start) + serialize(engine, v).cssText + text.slice(sp.end);
      } catch (err) {
        warnings.push(`left ${sp.text} unevaluated: ${err instanceof Error ? err.message.slice(0, 60) : String(err)}`);
      }
    }
    const components = splitTopLevel(text).map<CalcValue>((piece) => {
      const lone = LONE_UNIT_RE.test(piece);
      if (lone) {
        try {
          const v = m.evaluate(CSS_PREP(piece), kw);
          if (v !== undefined) return serialize(engine, v);
        } catch { /* keep verbatim */ }
      }
      return { kind: "string", value: piece, formatted: piece, cssText: piece };
    });
    out.push({
      property: d.property, source: d.value, resolved, line: d.line, important: d.important,
      value: { kind: "components", components, formatted: components.map((c) => c.formatted).join(" "), cssText: components.map((c) => c.cssText).join(" ") },
    });
  }
  return { ok, mode, input: req.expression, environment: environmentOf(engine), warnings, declarations: out };
}
