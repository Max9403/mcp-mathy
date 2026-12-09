import { describe, expect, test } from "bun:test";
import { calculate, type CalcResponse, type CssEnv } from "../../src/calculate";

const CSS = (expression: string, env?: CssEnv, vars?: Record<string, unknown>) =>
  calculate({ expression, mode: "css", env, vars });
const MATH = (expression: string, env?: CssEnv, vars?: Record<string, unknown>) =>
  calculate({ expression, mode: "math", env, vars });
/** cssText of a single-declaration run, or of the whole-value result. */
const css = (expression: string, env?: CssEnv, vars?: Record<string, unknown>) => {
  const r = CSS(expression, env, vars);
  if (r.declarations) {
    expect(r.declarations).toHaveLength(1);
    const d = r.declarations[0];
    if (d.error) throw new Error(`declaration error: ${d.error.message}`);
    return d.value?.cssText;
  }
  if (r.error) throw new Error(`error: ${r.error.message}`);
  return r.result?.cssText;
};

describe("CSS values (step-5 table)", () => {
  test("viewport/length arithmetic", () => {
    expect(css("calc(100vw - 2rem - 24px)")).toBe("1384px");
    expect(css("calc(100vw - 2rem - 24px)", { out: "rem" })).toBe("86.5rem");
    expect(css("calc(100vw - 2rem - 24px)", { viewportWidth: 1280, rootFontSize: 20 })).toBe("1216px");
    expect(css("calc(clamp(1rem, 2.5vw, 2rem))")).toBe("32px");
    expect(css("calc(min(100vw, 45ch + 2rem))")).toBe("392px");
    expect(css("calc(max(300px, 40vh))")).toBe("324px");
    expect(css("calc(max(1.2rem, 1.2vw))")).toBe("19.2px");
    expect(css("calc(1.5rem + 3vw)")).toBe("67.2px");
    expect(css("calc(2em * 5)")).toBe("160px");
    expect(css("calc(100px * sin(pi / 2))")).toBe("100px");
    expect(css("calc(45ch + 2rem)")).toBe("392px");
    expect(css("calc(1rem + 1em)")).toBe("32px");
  });
  test("round strategies", () => {
    expect(css("calc(round(117px, 25px))")).toBe("125px");
    expect(css("calc(round(up, 101px, 25px))")).toBe("125px");
    expect(css("calc(round(down, 122px, 25px))")).toBe("100px");
    expect(css("calc(round(to-zero, -105px, 10px))")).toBe("-100px");
    expect(css("calc(round(line-width, 17px))")).toBe("24px"); // nearest multiple of 1lh
    const nan = CSS("calc(round(117px, 0))").result!;
    if (nan.kind !== "number") throw new Error(`expected number, got ${nan.kind}`);
    expect(nan.value).toBeNull();
    expect(nan.cssText).toBe("NaN");
  });
  test("mod and rem()", () => {
    expect(css("calc(mod(19rem, 5rem))")).toBe("64px");
    expect(css("calc(mod(19rem, 5rem))", { out: "" })).toBe("4rem");
    expect(css("calc(rem(-70px, 20px))")).toBe("-10px");
    expect(css("calc(rem(-90deg, 20deg))")).toBe("-10deg");
    expect(css("calc(mod(-70deg, 20deg))")).toBe("10deg");
    expect(css("calc(mod(10turn, 18turn / 3))")).toBe("4turn");
    expect(css("calc(mod(20s / 2, 3000ms * 2))")).toBe("4s");
    expect(css("calc(mod(15%, 2%))", { percentageBasis: 100 })).toBe("1px");
    /* zero divisor → NaN (the CSS spec), and crucially a non-finite in a NON-px unit no
       longer throws `Unit "NaN" not found` — the tag extractor now strips NaN/Infinity. */
    expect(css("calc(mod(10px, 0px))")).toBe("NaNpx");
    expect(css("calc(rem(10px, 0px))")).toBe("NaNpx");
    expect(css("calc(mod(10deg, 0deg))")).toBe("NaNdeg");
    expect(MATH("mod(10, 0)").result?.cssText).toBe("NaN");
  });
  test("hypot / abs / sign / atan2", () => {
    expect(css("calc(hypot(3px, 4px))")).toBe("5px");
    expect(css("calc(hypot(3em, 4em))")).toBe("80px");
    expect(css("calc(hypot(-2em))")).toBe("32px");
    expect(MATH("hypot(3px*deg, 4px*deg)").result?.cssText).toBe("5px*deg"); // compound tag stays compatible
    expect(css("calc(abs(20px - 100px))")).toBe("80px");
    expect(CSS("calc(sign(20vh - 100px))").result).toMatchObject({ kind: "number", value: 1 });
    expect(css("calc(atan2(1px, 1px))")).toBe("45deg");
    /* the ratio must actually vary: dividing each operand by ITSELF made all of these 45deg */
    expect(css("calc(atan2(2px, 1px))")).toBe("63.43494882deg");
    expect(css("calc(atan2(1px, 2px))")).toBe("26.56505118deg");
    expect(css("calc(atan2(-1px, 1px))")).toBe("-45deg");
    expect(css("calc(atan2(3px, 4px))")).toBe("36.86989765deg");
    expect(css("calc(atan2(2em, 1px))")).toBe("88.21008939deg"); // mixed same-dimension units
  });
  test("ratios come out dimensionless", () => {
    expect(CSS("calc(100vw / 1px)").result).toMatchObject({ kind: "number", value: 1440 });
    expect(CSS("calc(2px / 4px)").result).toMatchObject({ kind: "number", value: 0.5 });
  });
  test("percentages against explicit bases", () => {
    expect(css("calc(100% - 30px)", { percentageBasis: 1000 })).toBe("970px");
    expect(css("calc(100% / 6)", { percentageBasis: 600 })).toBe("100px");
    expect(css("calc(min(50%, 32px))", { percentageBasis: 100 })).toBe("32px");
    expect(css("calc(min(1000px, calc(70% + 100px)))", { percentageBasis: 1000 })).toBe("800px");
  });
  test("number syntax variants", () => {
    expect(css("calc(.5rem)")).toBe("8px");
    expect(css("calc(1e3px)")).toBe("1000px"); // float noise 999.9999999999999 trimmed at precision 10
    expect(css("calc(2E2px)")).toBe("200px");
    expect(css("calc(pi * 2px)")).toBe("6.283185307px");
  });
  test("conversions", () => {
    expect(css("1in in px")).toBe("96px");
    expect(css("72pt in in")).toBe("1in");
    expect(css("6pc in in")).toBe("1in");
    expect(css("40Q in mm")).toBe("10mm");
    expect(css("width: 72pt in in")).toBe("1in");
    expect(css("width: calc(100vw - 2rem - 24px) in rem")).toBe("86.5rem");
  });
  test("Infinity and NaN serialize as value:null", () => {
    expect(CSS("calc(infinity * 1px)").result).toMatchObject({ kind: "unit", value: null, cssText: "Infinitypx" });
    // non-finite in ANY dimension: math-mode angles used to throw Unit "NaN"/"Infinity" not found
    expect(MATH("(0/0) * 1deg").result).toMatchObject({ kind: "unit", value: null, cssText: "NaNdeg" });
    expect(MATH("infinity * 1deg").result).toMatchObject({ kind: "unit", value: null, cssText: "Infinitydeg" });
    expect(MATH("-(1/0) * 1px").result).toMatchObject({ kind: "unit", value: null, cssText: "-Infinitypx" });
  });
  test("typed-arithmetic advisory", () => {
    const r = CSS("calc(100px * 45deg)").result!;
    expect(r.cssText).toBe("4500px*deg");
    expect(r.kind === "unit" && r.typed).toContain("a browser drops the declaration");
  });
  test("errors", () => {
    const mismatch = CSS("calc(1px + 1s)").error ?? CSS("calc(1px + 1s)").declarations?.[0].error;
    expect(mismatch?.message).toContain("Units do not match");
    const fr = calculate({ expression: "1fr" });
    expect(fr.error?.message).toBe("Undefined symbol fr");
    expect(fr.error?.hint).toContain("grid track");
  });
  test("shorthand lists keep their structure", () => {
    expect(css("padding: 6px 1.5em")).toBe("6px 24px");
    expect(css("padding: 6px 1.5em", { rootFontSize: 20 })).toBe("6px 30px");
    expect(css("border: 1px solid #2a7fbf")).toBe("1px solid #2a7fbf"); // `#` is a mathjs comment
    expect(css("transform: translateX(calc(cos(45deg) * 140px))")).toBe("translateX(98.99494937px)");
    expect(css("grid-template-columns: repeat(auto-fill, minmax(120px, 1fr))"))
      .toBe("repeat(auto-fill, minmax(120px, 1fr))");
    expect(css("background: linear-gradient(45deg, #2a7fbf, rgb(12 160 200 / 50%))"))
      .toBe("linear-gradient(45deg, #2a7fbf, rgb(12 160 200 / 50%))");
    expect(css("font: 1rem/1.5 system-ui")).toBe("1rem/1.5 system-ui");
    const r = calculate({ expression: "aspect-ratio: 16 / 9" });
    expect(r.declarations?.[0].value?.cssText).toBe("1.777777778");
  });
  test("custom properties resolve", () => {
    expect(css("width: calc(var(--gutter) * 2)", undefined, { "--gutter": "24px" })).toBe("48px");
    const cyc = calculate({ expression: "--a: calc(var(--a) + 1px)" });
    expect(cyc.ok).toBe(false);
    expect(cyc.declarations?.[0].error?.message).toContain("circular var() reference");
  });
  test("dpr snapping and precision", () => {
    const d2 = CSS("width: calc(100vw / 7)", { dpr: 2 }).declarations![0].value!;
    expect(d2.cssText).toBe("205.7142857px");
    expect(d2.kind === "unit" && d2.snappedCssText).toBe("205.5px");
    const d3 = CSS("width: calc(100vw / 7)", { dpr: 3 }).declarations![0].value!;
    expect(d3.kind === "unit" && d3.snappedCssText).toBe("205.6666667px");
    expect(css("calc(100vw / 7)", { precision: 3 })).toBe("206px");
  });
  test("out never converts across dimensions", () => {
    expect(css("calc(100vw - 2rem - 24px)", { out: "nope" })).toBe("96.11111111vw");
    expect(css("calc(100vw - 2rem - 24px)", { out: "" })).toBe("96.11111111vw");
  });
});

const SNIPPET = `:root {
  --gutter: 24px;
  --side: calc(var(--gutter) * 2);
  --fluid: clamp(1rem, 2.5vw, 2rem);
}
.banner {
  width: calc(100vw - var(--side) - 2rem) !important;
  font-size: var(--fluid);
  padding: 6px 1.5em;
  border: 1px solid #2a7fbf;
  line-height: 1.5;
  aspect-ratio: 16 / 9;
  min-height: max(300px, 40vh);
  margin: round(up, 101px, 25px);
  rotate: mod(405deg, 360deg);
  inset-block-start: 10% + 8px;
  transform: translateX(calc(cos(45deg) * 140px));
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  color: rebeccapurple;
  background: linear-gradient(45deg, #2a7fbf, rgb(12 160 200 / 50%));
}`;
const resolved = (r: CalcResponse) => new Map((r.declarations ?? []).map((d) => [d.property, d.error ? `ERR:${d.error.message}` : d.value?.cssText]));

describe("whole snippet", () => {
  test("resolves every declaration at defaults", () => {
    const r = calculate({ expression: SNIPPET });
    expect(r.ok).toBe(true);
    expect(r.warnings).toEqual([]);
    const got = resolved(r);
    expect(got.get("--gutter")).toBe("24px");
    expect(got.get("--side")).toBe("48px");
    expect(got.get("--fluid")).toBe("32px");
    expect(got.get("width")).toBe("1360px");
    expect(r.declarations!.find((d) => d.property === "width")!.important).toBe(true);
    expect(got.get("font-size")).toBe("32px");
    expect(got.get("padding")).toBe("6px 24px");
    expect(got.get("border")).toBe("1px solid #2a7fbf");
    expect(got.get("line-height")).toBe("1.5");
    expect(got.get("aspect-ratio")).toBe("1.777777778");
    expect(got.get("min-height")).toBe("324px");
    expect(got.get("margin")).toBe("125px");
    expect(got.get("rotate")).toBe("45deg");
    expect(got.get("inset-block-start")).toBe("152px");
    expect(got.get("transform")).toBe("translateX(98.99494937px)");
    expect(got.get("grid-template-columns")).toBe("repeat(auto-fill, minmax(120px, 1fr))");
    expect(got.get("color")).toBe("rebeccapurple");
    expect(got.get("background")).toBe("linear-gradient(45deg, #2a7fbf, rgb(12 160 200 / 50%))");
  });
  test("alt environment shifts relative units only", () => {
    const r = calculate({ expression: SNIPPET, env: { rootFontSize: 20, viewportWidth: 1280, viewportHeight: 720, percentageBasis: 1000 } });
    expect(r.ok).toBe(true);
    const got = resolved(r);
    expect(got.get("width")).toBe("1192px");
    expect(got.get("padding")).toBe("6px 30px");
    expect(got.get("min-height")).toBe("300px");
    expect(got.get("inset-block-start")).toBe("108px");
    expect(got.get("aspect-ratio")).toBe("1.777777778");
    expect(got.get("rotate")).toBe("45deg");
  });
  test("@media block yields exactly its two declarations", () => {
    const r = calculate({ expression: "@media (min-width: 600px) { .card { width: calc(100% - 2rem); gap: round(up, 13px, 4px) } }", env: { percentageBasis: 800 } });
    expect(r.declarations).toHaveLength(2);
    expect(r.declarations!.map((d) => [d.property, d.value?.cssText])).toEqual([["width", "768px"], ["gap", "16px"]]);
  });
  test("redefined custom property warns and last wins", () => {
    const r = calculate({ expression: ":root { --g: 1px; --g: 2px } .x { width: var(--g) }" });
    expect(r.warnings.some((w) => w.includes("--g") && w.includes("redefined"))).toBe(true);
    expect(resolved(r).get("width")).toBe("2px");
  });
});

describe("math mode (step-5 table)", () => {
  const m = (e: string, env?: CssEnv, vars?: Record<string, unknown>) => {
    const r = MATH(e, env, vars);
    if (r.error) throw new Error(`error: ${r.error.message}`);
    return `${r.result!.kind}:${r.result!.cssText}`;
  };
  test("arithmetic and functions", () => {
    expect(m("1 + 2 * 3^2")).toBe("number:19");
    expect(m("17 % 5")).toBe("number:2");
    expect(m("e^2")).toBe("number:7.389056099");
    expect(m("log(100, 10)")).toBe("number:2");
    expect(m("sqrt(-1)")).toBe("complex:i");
    expect(m("arg(1+i)")).toBe("number:0.7853981634");
    expect(m("round(2.567, 2)")).toBe("number:2.57");
    expect(m("round(2.5)")).toBe("number:3");
    expect(m("floor(2.71828, 3)")).toBe("number:2.718");
    expect(m("mod(21, -4)")).toBe("number:-3");
    expect(m("hypot(3, 4)")).toBe("number:5");
    expect(m("clamp(1, 5, 3)")).toBe("number:3");
    expect(m("quantileSeq([1,2,3,4,5], 0.5)")).toBe("number:3");
    expect(m("combinations(52, 5)")).toBe("number:2598960");
  });
  test("units keep their natural form", () => {
    expect(m("2 m + 30 cm")).toBe("unit:2.3m");
    expect(m("1h in min")).toBe("unit:60min");
    expect(m("1m/s in km/h")).toBe("unit:3.6km/h");
    const turn = MATH("45deg in turn").result!;
    expect(turn.cssText).toBe("0.125turn");
    expect(turn.kind === "unit" && turn.typed).toBeUndefined(); // advisory is CSS-mode only
    expect(m("1chain in m")).toBe("unit:20.1168m");
    expect(m("1pint in ml")).toBe("unit:473.176473ml");
    expect(m("45ch + 2rem")).toBe("unit:49ch");
    expect(m("1rem + 1em")).toBe("unit:2rem");
    expect(m("1.5px")).toBe("unit:1.5px");
  });
  test("linear algebra and calculus", () => {
    expect(m("det([[1,2],[3,4]])")).toBe("number:-2");
    expect(m("cross([1,0,0],[0,1,0])")).toBe("matrix:[0, 0, 1]");
    expect(m("dot([1,2,3],[4,5,6])")).toBe("number:32");
    expect(m("norm([3,4])")).toBe("number:5");
    expect(m("inv([[4,7],[2,6]])")).toBe("matrix:[[0.6, -0.7], [-0.2, 0.4]]");
    expect(m("lusolve([[4,7],[2,6]],[1,1])")).toBe("matrix:[[-0.1], [0.2]]");
    expect(m("eigs([[2,1],[1,2]])")).toBe(
      "expression:{ values: [1, 3], eigenvectors: [{ value: 1, vector: [0.7071067812, -0.7071067812] }, { value: 3, vector: [0.7071067812, 0.7071067812] }] }");
    expect(m("polynomialRoot(-4,0,-1,1)")).toBe("matrix:[-0.5 + 1.322875656i, 2, -0.5 - 1.322875656i]");
  });
  test("distances", () => {
    expect(m("distance([1,2],[4,6])")).toBe("number:5");
    expect(m("distance([1px,2px],[4px,6px])")).toBe("unit:5px");
    expect(m("norm([3px,4px])")).toBe("unit:5px");
    expect(m("norm([4m,5m]) in km")).toBe("unit:0.006403124237km");
    expect(m("hypot([3px,4px])")).toBe("unit:5px");
    expect(MATH("norm([3px,4s])").error?.message).toContain("Units do not match");
  });
  test("light CAS", () => {
    const s = MATH("simplify('x + x + x')").result!;
    if (s.kind !== "expression") throw new Error(`expected expression, got ${s.kind}`);
    expect(s.cssText).toBe("3 * x");
    expect(s.latex).toBeTruthy();
    expect(m("derivative('x^3 * sin(x)', 'x')")).toBe("expression:3 * x ^ 2 * sin(x) + x ^ 3 * cos(x)");
    expect(m("rationalize('1/x + 1/y')")).toBe("expression:(y + x) / (x * y)");
    expect(m("symbolicEqual('x*(1+x)','x+x^2')")).toBe("string:true");
  });
  test("game helpers", () => {
    expect(m("lerp(0, 10, 0.25)")).toBe("number:2.5");
    expect(m("smoothstep(0, 1, 0.5)")).toBe("number:0.5");
    expect(m("mapRange(0.5, 0, 1, 10, 20)")).toBe("number:15");
    expect(m("wrapAngle(405)")).toBe("number:45");
    expect(m("toDegrees(pi)")).toBe("number:180");
  });
  test("inverse trig answers in any angle unit", () => {
    expect(m("asin(0.5) in deg")).toBe("unit:30deg");
    expect(m("atan(1) in deg")).toBe("unit:45deg");
    expect(m("atan2(3, 4) in deg")).toBe("unit:36.86989765deg");
    expect(m("atan2(2px, 1px)")).toBe("unit:63.43494882deg"); // unit-aware, ratio actually varies
    expect(m("asin(0.5) in turn")).toBe("unit:0.08333333333turn");
    expect(m("asin(0.5)")).toBe("number:0.5235987756"); // still radians untouched
    expect(MATH("5 in px").error?.message).toBe('"px" is not a unit of this value');
  });
  test("haversine great-circle distance", () => {
    expect(m("haversine([0deg,0deg],[0deg,90deg]) in km")).toBe("unit:10007.5434km"); // quarter equator, R=6371
    expect(m("haversine([0,0],[0,90]) in km")).toBe("unit:10007.5434km");              // bare numbers = degrees
    expect(m("haversine([51.5072deg,-0.1276deg],[48.8566deg,2.3522deg]) in km")).toBe("unit:343.5298655km"); // London→Paris ≈ 344
    expect(m("haversine([0deg,0deg],[0deg,90deg], 3389.5) in km")).toBe("unit:5324.21415km"); // Moon radius
    expect(m("haversine([0deg,0deg],[0deg,90deg]) in mi")).toBe("unit:6218.399173mi");
    expect(MATH("haversine([0deg],[0deg,90deg])").error?.message).toContain("each point must be [lat, lon]");
    expect(MATH("haversine([0m,0deg],[0deg,90deg])").error?.message).toContain("must be an angle");
  });
  test("assignments share one scope", () => {
    expect(m("x = 5\ny = x * 2\ny - 3")).toBe("number:7");
  });
  test("vars seed the scope", () => {
    expect(m("matA * matB", undefined, { matA: [[1, 2], [3, 4]], matB: [[1, 0], [0, 1]] })).toBe("matrix:[[1, 2], [3, 4]]");
    expect(m("2 * tan(fov / 2) * near", undefined, { fov: "60deg", near: 0.1 })).toBe("number:0.1154700538");
  });
  test("vars key warnings", () => {
    const collide = MATH("m + 1", undefined, { m: 5 });
    expect(collide.warnings.some((w) => w.includes('"m"') && w.includes("unit name"))).toBe(true);
    const badkey = MATH("1 + 1", undefined, { "bad key": 5 });
    expect(badkey.warnings.some((w) => w.includes("not a valid identifier"))).toBe(true);
  });
  test("errors", () => {
    expect(MATH("2 +").error).toMatchObject({ message: "Unexpected end of expression (char 4)", char: 4 });
    expect(MATH("  \n#c\n//x\n ").error?.message).toBe("no expression found in input");
  });
  test("mode override keeps arithmetic honest", () => {
    expect(CSS("1 + 2 * 3^2").result?.cssText).toBe("19"); // whole-value fallback
  });
});

describe("response shape", () => {
  test("environment echoed in full", () => {
    const r = calculate({ expression: "calc(100vw - 2rem)", env: { rootFontSize: 20, dpr: 2 } });
    expect(r.environment).toEqual({
      rootFontSizePx: 20, viewportWidthPx: 1440, viewportHeightPx: 810,
      containerWidthPx: 1440, containerHeightPx: 810, percentageBasisPx: 1440,
      out: "px", precision: 10, dpr: 2,
    });
  });
  test("css vars keys that are not custom properties warn", () => {
    const r = calculate({ expression: "width: 1px", vars: { notdash: "5px" } });
    expect(r.warnings.some((w) => w.includes("notdash") && w.includes("must start with --"))).toBe(true);
  });
  test("auto-routing: markers → css, bare → math", () => {
    expect(calculate({ expression: "mod(19rem, 5rem)" }).mode).toBe("math");
    expect(calculate({ expression: "mod(19rem, 5rem)" }).result?.cssText).toBe("4rem");
    expect(calculate({ expression: "round(to-zero, -105px, 10px)" }).mode).toBe("css");
    expect(calculate({ expression: "round(to-zero, -105px, 10px)" }).declarations?.[0].value?.cssText ??
      calculate({ expression: "round(to-zero, -105px, 10px)" }).result?.cssText).toBe("-100px");
  });
});

describe("oversized matrix preview (LLM context budget)", () => {
  test("a 128×128 ships as a 4×4 corner with the true shape and a how-to-fetch note", () => {
    const r = MATH("ones(128,128)").result!;
    expect(r.kind).toBe("matrix");
    if (r.kind !== "matrix") return;
    expect(r.shape).toEqual([128, 128]); // shape reports the FULL result even though rows are shrunk
    expect(r.rows).toHaveLength(4);
    expect((r.rows[0] as unknown[])).toHaveLength(4);
    expect(r.cssText.endsWith("…")).toBe(true);
    expect(r.note).toContain("128×128");
    expect(r.note).toContain("16384 elements"); // 128×128
  });
  test("≤1024 elements ship whole, unpreviewed", () => {
    const r = MATH("ones(32,32)").result!; // exactly 1024
    expect(r.kind === "matrix" && "note" in r).toBe(false);
    expect(r.kind === "matrix" && r.shape).toEqual([32, 32]);
    if (r.kind === "matrix") expect(r.rows).toHaveLength(32);
  });
  test("a 33×33 (1089) crosses the threshold and previews", () => {
    const r = MATH("ones(33,33)").result!;
    expect(r.kind === "matrix" && "note" in r).toBe(true);
  });
  test("a wide vector gets 8 leading values; 2-D vars report true shape", () => {
    const v = MATH("v", undefined, { v: Array.from({ length: 1536 }, (_, i) => i) }).result!;
    if (v.kind !== "matrix") throw new Error("expected matrix");
    expect(v.shape).toEqual([1536]);
    expect(v.rows).toHaveLength(8);
    expect(v.note).toContain("1536");
    const big = { A: Array.from({ length: 200 }, (_, i) => Array.from({ length: 200 }, (_, j) => i + j)) };
    const m2 = MATH("A", undefined, big).result!;
    expect(m2.kind === "matrix" && m2.shape).toEqual([200, 200]); // not [200]
  });
  test("small matrix results are never previewed (eigs / det / polyroots)", () => {
    expect(MATH("eigs([[2,1],[1,2]])").result).not.toHaveProperty("note");
    expect(MATH("polynomialRoot(6,-5,1)").result).not.toHaveProperty("note");
  });
});
