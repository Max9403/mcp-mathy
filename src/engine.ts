import { create, all } from "mathjs";
import type { CreateUnitOptions, FormatOptions, MathNode, Unit, UnitDefinition } from "mathjs";
import { naturalUnit } from "./result";

export type CssEnv = {
  rootFontSize?: number;
  viewportWidth?: number;
  viewportHeight?: number;
  containerWidth?: number;
  containerHeight?: number;
  percentageBasis?: number;
  dpr?: number;
  out?: string;
  precision?: number;
};
export const CSS_DEFAULTS = { rootFontSize: 16, viewportWidth: 1440, viewportHeight: 810 } as const;

/* mathjs' own MathJsInstance types are wide but rigid (element-wise overloads everywhere).
   The engine only ever passes heterogeneous runtime values through a handful of entry
   points, so the instance is narrowed to exactly those — this is the single boundary
   where mathjs typing is relaxed; nothing `any` escapes it. */
type UnknownFn = (...args: unknown[]) => unknown;
export interface MathjsInstance {
  createUnit(definitions: Record<string, UnitDefinition | Unit>, options?: CreateUnitOptions): unknown;
  unit(value: string): Unit;
  unit(value: number, unit: string): Unit;
  import(definitions: Record<string, unknown>, options?: { override?: boolean }): void;
  evaluate(expression: string, scope?: Record<string, unknown>): unknown;
  format(value: unknown, options?: FormatOptions): string;
  parse(expression: string): MathNode;
  NaN: number;
  round: UnknownFn;
  floor: UnknownFn;
  ceil: UnknownFn;
  fix: UnknownFn;
  sqrt: UnknownFn;
  norm: UnknownFn;
  distance: UnknownFn;
  max: UnknownFn;
  min: UnknownFn;
  add: UnknownFn;
  subtract: UnknownFn;
  multiply: UnknownFn;
  divide: UnknownFn;
}

export type Pristine = {
  round: UnknownFn; floor: UnknownFn; ceil: UnknownFn; fix: UnknownFn; sqrt: UnknownFn;
  norm: UnknownFn; distance: UnknownFn; max: UnknownFn; min: UnknownFn;
  add: UnknownFn; subtract: UnknownFn; multiply: UnknownFn; divide: UnknownFn;
};

export type EngineEnv = {
  rootFontSizePx: number;
  viewportWidthPx: number;
  viewportHeightPx: number;
  containerWidthPx: number;
  containerHeightPx: number;
  percentageBasisPx: number;
  dpr?: number;
  out: string;
  precision: number;
  cssMode: boolean;
};
export type Engine = {
  m: MathjsInstance;
  pristine: Pristine;
  isUnit: (x: unknown) => x is Unit;
  kw: Record<string, unknown>;
  env: EngineEnv;
};

/* NEVER import a function named `deg`, `rad`, `grad`, `min`, `step`, `in`, `s`…: those are
   mathjs UNITS and the parser reads `45deg` as `45 * deg`, so a same-named function import
   breaks unit literals. Free names verified for our helpers: lerp mix smoothstep mapRange
   wrapAngle rsqrt step fract toDegrees toRadians clamp calc cssrem getvar. `pt`/`pc`/`Q`/`ch`
   redefinitions are accepted collisions: `1chain in m` and `1pint in ml` still work because
   those are distinct names, not aliases. */
export function isUnit(x: unknown): x is Unit {
  return !!x && typeof x === "object" && "toNumber" in x && typeof x.toNumber === "function" && "dimensions" in x && Array.isArray(x.dimensions);
}
const isMatrix = (x: unknown): x is { toArray: () => unknown; size: () => number[] } =>
  !!x && typeof x === "object" && "toArray" in x && typeof x.toArray === "function" && "size" in x && typeof x.size === "function";

export function createEngine(env: CssEnv = {}, cssMode = true): Engine {
  const m = create(all, { number: "number", matrix: "Matrix" }) as unknown as MathjsInstance;

  /* Overrides below must call these captured originals: an imported override that calls its
     own name through `m` self-recurses (stack overflow). */
  const pristine: Pristine = {
    round: m.round, floor: m.floor, ceil: m.ceil, fix: m.fix, sqrt: m.sqrt,
    norm: m.norm, distance: m.distance, max: m.max, min: m.min,
    add: m.add, subtract: m.subtract, multiply: m.multiply, divide: m.divide,
  };

  const rf = env.rootFontSize ?? CSS_DEFAULTS.rootFontSize;
  const vw = env.viewportWidth ?? CSS_DEFAULTS.viewportWidth;
  const vh = env.viewportHeight ?? CSS_DEFAULTS.viewportHeight;
  const cw = env.containerWidth ?? vw;
  const ch = env.containerHeight ?? vh;
  const pb = env.percentageBasis ?? cw;

  /* Relative units must be REGISTERED units, never scope symbols: a scope entry holding a
     Unit silently loses its dimension inside products. px is defined first — every other
     unit is expressed in px. String definitions containing `/` are rejected by createUnit;
     a Unit instance definition is accepted. */
  m.createUnit({ px: { definition: m.unit(1 / 96, "inch"), prefixes: "none" } }, { override: true });
  const px = (n: number): UnitDefinition => ({ definition: m.unit(n, "px"), prefixes: "none" });
  const u = (n: number, unit: string): UnitDefinition => ({ definition: m.unit(n, unit), prefixes: "none" });
  m.createUnit({
    pt: u(1 / 72, "inch"),
    pc: u(1 / 6, "inch"),
    Q: u(0.25, "mm"),
    dpi: u(1 / 96, "px"),
    dppx: u(1, "px"),
    dpcm: u(2.54 / 96, "px"),
    turn: u(2 * Math.PI, "rad"),
    em: px(rf), rem: px(rf), ex: px(rf / 2), ch: px(rf / 2), cap: px(rf * 0.64), ic: px(rf), lh: px(rf * 1.5),
    rcap: px(rf * 0.64), rch: px(rf / 2), rex: px(rf / 2), ric: px(rf), rlh: px(rf * 1.5),
    vw: px(vw / 100), svw: px(vw / 100), lvw: px(vw / 100), dvw: px(vw / 100),
    vh: px(vh / 100), svh: px(vh / 100), lvh: px(vh / 100), dvh: px(vh / 100),
    vi: px(vw / 100), svi: px(vw / 100), lvi: px(vw / 100), dvi: px(vw / 100),
    vb: px(vh / 100), svb: px(vh / 100), lvb: px(vh / 100), dvb: px(vh / 100),
    vmin: px(Math.min(vw, vh) / 100), svmin: px(Math.min(vw, vh) / 100), lvmin: px(Math.min(vw, vh) / 100), dvmin: px(Math.min(vw, vh) / 100),
    vmax: px(Math.max(vw, vh) / 100), svmax: px(Math.max(vw, vh) / 100), lvmax: px(Math.max(vw, vh) / 100), dvmax: px(Math.max(vw, vh) / 100),
    cqi: px(cw / 100), cqw: px(cw / 100), cqb: px(ch / 100), cqh: px(ch / 100),
    cqmin: px(Math.min(cw, ch) / 100), cqmax: px(Math.max(cw, ch) / 100),
    pct: px(pb), // 1%: the textual `N%` expansion divides by 100
    lhbase: px(rf * 1.5),
  }, { override: true });

  /* Natural-unit extraction lives in result.ts (naturalUnit / firstUnitWord) so engine and
     serializer cannot drift — a private copy here once lacked NaN/Infinity handling and made
     math-mode angle results throw `Unit "NaN" not found`. */
  const sameBase = (a: Unit, b: Unit) => JSON.stringify(a.dimensions) === JSON.stringify(b.dimensions);
  /** The dimensionless quotient a/b, or throw when the operands cancel no dimension. */
  const scalarQuotient = (q: unknown): number => {
    if (typeof q === "number") return q;
    if (!isUnit(q)) return Number(q);
    if (q.dimensions.some((d) => d !== 0)) throw new Error("mod()/rem(): both operands must have the same type");
    return q.value;
  };
  const strategy = (s: unknown): UnknownFn =>
    s === "up" ? pristine.ceil : s === "down" ? pristine.floor : s === "tozero" ? pristine.fix : pristine.round;
  const strategyKind = (s: unknown): "ceil" | "floor" | "fix" | "round" =>
    s === "up" ? "ceil" : s === "down" ? "floor" : s === "tozero" ? "fix" : "round";
  const snapUnit = (v: Unit, kind: "ceil" | "floor" | "fix" | "round"): Unit => {
    const px = v.toNumber("px");
    /* JS Math has no `fix`: to-zero == trunc */
    const snapped = kind === "ceil" ? Math.ceil(px) : kind === "floor" ? Math.floor(px) : kind === "fix" ? Math.trunc(px) : Math.round(px);
    return m.unit(snapped, "px");
  };
  const isZero = (x: unknown): boolean => {
    try { return Number(isUnit(x) ? x.toNumber(naturalUnit(x) || "px") : Number(x)) === 0; } catch { return false; }
  };
  /** mathjs min/max take scalars only (`Scalar values expected` on arrays); flatten plain
      arrays AND matrices into one scalar list, delegating min/max-with-matrices to the originals. */
  const flatArgs = (a: unknown[]): unknown[] => a.flatMap((x) => (Array.isArray(x) ? x : isMatrix(x) ? (x.toArray() as unknown[]).flat(Infinity) : [x]));
  /** Euclidean magnitude that respects units: one reference unit (the first operand's),
      result keeps that unit; mixed dimensions throw "Units do not match" honestly. */
  const magnitude = (items: unknown[]): unknown => {
    const first = items.find(isUnit);
    if (!first) return Math.hypot(...items.map(Number));
    const tag = naturalUnit(first) || "px"; // full phrase: compound operands (px*deg) stay compatible
    return m.unit(Math.hypot(...items.map((c) => (isUnit(c) ? c.toNumber(tag) : Number(c)))), tag);
  };

  m.import({
    calc: (x: unknown) => x,
    clamp: (lo: unknown, v: unknown, hi: unknown) => pristine.max(lo, pristine.min(v, hi)),
    min: (...a: unknown[]) => (a.some(isMatrix) ? pristine.min(...a) : flatArgs(a).reduce((acc, x) => pristine.min(acc, x))),
    max: (...a: unknown[]) => (a.some(isMatrix) ? pristine.max(...a) : flatArgs(a).reduce((acc, x) => pristine.max(acc, x))),
    hypot: (...a: unknown[]) => {
      const items = flatArgs(a);
      if (!items.length) return 0;
      return magnitude(items);
    },
    /* mathjs norm rejects Unit entries (addScalar type error); Euclidean only for vectors. */
    norm: (v: unknown, p?: unknown) => {
      const items = flatArgs([v]);
      if (items.some(isUnit)) {
        if (p !== undefined && Number(p) !== 2) throw new Error("norm(): unit vectors support only the Euclidean (p = 2) norm");
        return magnitude(items);
      }
      return pristine.norm(v, ...(p === undefined ? [] : [p]));
    },
    /* mathjs distance rejects Unit entries ("All values of an array should be numbers").
       Unit-aware point↔point only; point/line/plane forms stay numeric (pristine). */
    distance: (a: unknown, b: unknown) => {
      const va = flatArgs([a]);
      const vb = flatArgs([b]);
      if (va.some(isUnit) || vb.some(isUnit)) {
        if (va.length !== vb.length) throw new Error("distance(): unit inputs must be two points of the same dimension");
        return magnitude(va.map((x, i) => pristine.subtract(x, vb[i])));
      }
      return pristine.distance(a, b);
    },
    mod: (a: unknown, b: unknown) => pristine.subtract(a, pristine.multiply(Math.floor(scalarQuotient(pristine.divide(a, b))), b)),
    cssrem: (a: unknown, b: unknown) => pristine.subtract(a, pristine.multiply(Math.trunc(scalarQuotient(pristine.divide(a, b))), b)),
    round: (...a: unknown[]) => {
      if (a.length === 3) {
        const interval = a[2] === "linewidth" ? m.unit(1, "lh") : a[2];
        if (isZero(interval)) return m.NaN;
        const step = a[0] === "linewidth" ? "nearest" : a[0];
        return pristine.multiply(strategy(step)(pristine.divide(a[1], interval)), interval);
      }
      if (a.length === 2 && typeof a[0] === "string") {
        if (!isUnit(a[1])) return strategy(a[0])(a[1]);
        if (a[0] === "linewidth") return pristine.multiply(strategy("nearest")(pristine.divide(a[1], m.unit(1, "lh"))), m.unit(1, "lh"));
        return snapUnit(a[1], strategyKind(a[0]));
      }
      if (a.length === 2 && isUnit(a[1])) return pristine.multiply(pristine.round(pristine.divide(a[0], a[1])), a[1]);
      if (a.length === 2 && isUnit(a[0]) && typeof a[1] === "number") {
        if (a[1] === 0) return m.NaN;
        const interval = m.unit(a[1], naturalUnit(a[0]) || "px");
        return pristine.multiply(pristine.round(pristine.divide(a[0], interval)), interval);
      }
      if (a.length === 1 && isUnit(a[0])) return snapUnit(a[0], "round");
      return pristine.round(...a);
    },
    floor: (...a: unknown[]) => (a.length === 1 && isUnit(a[0]) ? snapUnit(a[0], "floor") : pristine.floor(...a)),
    ceil: (...a: unknown[]) => (a.length === 1 && isUnit(a[0]) ? snapUnit(a[0], "ceil") : pristine.ceil(...a)),
    /* mathjs rejects Units in atan2; the CSS form atan2(<length>, <length>) yields a ratio → deg.
       Both operands convert to the FIRST operand's natural unit (px-deg-aware: "px deg"), then the
       scalars feed Math.atan2. Bug history: this once divided y/y and x/x (each by ITSELF) — every
       unit atan2 returned 45deg regardless of the arguments. */
    atan2: (y: unknown, x: unknown) => {
      if (!isUnit(y) && !isUnit(x)) return Math.atan2(Number(y), Number(x));
      if (!isUnit(y) || !isUnit(x) || !sameBase(y, x)) throw new Error("atan2(): both operands must have the same type");
      const tag = naturalUnit(y) || "px"; // full phrase of the reference operand ("px", "px*deg"); to() would lose it for compounds
      return m.unit(Math.atan2(y.toNumber(tag), x.toNumber(tag)) * (180 / Math.PI), "deg");
    },
    getvar: (name: unknown, ...fallback: unknown[]) => {
      if (!fallback.length) throw new Error(`${String(name)} is not defined`);
      return fallback[0];
    },
    /* env(vw) evaluates `vw` to a length before reaching us; env("name") resolves by name. */
    env: (name: unknown, fallback?: unknown) => {
      if (typeof name === "string") {
        const named: Record<string, () => unknown> = {
          vw: () => m.unit(vw, "px"), vh: () => m.unit(vh, "px"),
          dvw: () => m.unit(vw, "px"), dvh: () => m.unit(vh, "px"),
          svw: () => m.unit(vw, "px"), svh: () => m.unit(vh, "px"),
          "root-font-size": () => m.unit(rf, "px"),
          "line-width": () => m.unit(1, "lh"),
          "text-size-adjust": () => 100,
        };
        const hit = named[name.toLowerCase()];
        if (hit) return hit();
        if (fallback !== undefined) return fallback;
        throw new Error(`${name} is not defined`);
      }
      return name;
    },
    lerp: (a: number, b: number, t: number) => a + (b - a) * t,
    mix: (a: number, b: number, t: number) => a + (b - a) * t,
    smoothstep: (e0: number, e1: number, x: number) => {
      const u = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
      return u * u * (3 - 2 * u);
    },
    mapRange: (v: number, inMin: number, inMax: number, outMin: number, outMax: number) =>
      outMin + ((v - inMin) / (inMax - inMin)) * (outMax - outMin),
    wrapAngle: (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180,
    toDegrees: (rad: number) => (rad * 180) / Math.PI,
    toRadians: (deg: number) => (deg * Math.PI) / 180,
    rsqrt: (x: number) => 1 / Math.sqrt(x),
    step: (edge: number, x: number) => (x < edge ? 0 : 1),
    fract: (x: number) => x - Math.floor(x),
    /* Great-circle (sphere) distance — the curved one, not the flat chord. Accepts angles
       as mathjs units (deg/rad/turn/grad) so a silent deg-passed-as-rad can't happen; a bare
       number is degrees, the lat/lon convention. Radius: bare number = km, or any length
       unit; default mean Earth 6371 km. Result is a km length, so `... in mi` chains. */
    haversine: (a: unknown, b: unknown, radius?: unknown) => {
      const angleToRad = (x: unknown): number => {
        if (isUnit(x)) { try { return x.toNumber("rad"); } catch { throw new Error("haversine(): coordinate must be an angle (deg/rad/turn/grad)"); } }
        if (typeof x === "number") return (x * Math.PI) / 180;
        throw new Error("haversine(): coordinate must be a number (degrees) or an angle");
      };
      const pt = (p: unknown): [number, number] => {
        const v = Array.isArray(p) ? p : isMatrix(p) ? (p.toArray() as unknown[]).flat() : null;
        if (!v || v.length !== 2) throw new Error("haversine(): each point must be [lat, lon]");
        return [angleToRad(v[0]), angleToRad(v[1])];
      };
      const [lat1, lon1] = pt(a);
      const [lat2, lon2] = pt(b);
      const dLat = lat2 - lat1, dLon = lon2 - lon1;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
      const c = 2 * Math.asin(Math.min(1, Math.sqrt(h))); // central angle, radians
      let radiusKm: number;
      if (radius === undefined) radiusKm = 6371;
      else if (isUnit(radius)) { try { radiusKm = radius.toNumber("km"); } catch { throw new Error("haversine(): radius must be a length"); } }
      else if (typeof radius === "number") radiusKm = radius;
      else throw new Error("haversine(): radius must be a number (km) or a length unit");
      return m.unit(radiusKm * c, "km");
    },
  }, { override: true });

  /* round() strategies are bare identifiers in CSS; the scope seeds them as strings. */
  const kw: Record<string, unknown> = {
    up: "up", down: "down", nearest: "nearest", tozero: "tozero", linewidth: "linewidth",
    infinity: Infinity, NaN: NaN,
  };
  return {
    m,
    pristine,
    isUnit,
    kw,
    env: {
      rootFontSizePx: rf, viewportWidthPx: vw, viewportHeightPx: vh,
      containerWidthPx: cw, containerHeightPx: ch, percentageBasisPx: pb,
      dpr: env.dpr, out: env.out ?? "px", precision: env.precision ?? 10, cssMode,
    },
  };
}
