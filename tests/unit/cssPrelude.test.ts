import { describe, expect, test } from "bun:test";
import {
  analyzeValue, expandPercentages, extractConversion, findMathSpans, isSingleValue,
  looksLikeCss, renameRemFn, renameRoundKeywords, splitDeclarations, splitTopLevel, substituteVars,
} from "../../src/cssPrelude";

const vars = (src: string, table: Record<string, string>) => substituteVars(src, new Map(Object.entries(table)));

describe("expandPercentages", () => {
  test("expands glued percentages, keeps modulo", () => {
    expect(expandPercentages("mod(15%, 2%)")).toBe("mod((15 * pct / 100), (2 * pct / 100))");
    expect(expandPercentages("17 % 5")).toBe("17 % 5");
    expect(expandPercentages("rgb(12 160 200 / 50%)")).toContain("(50 * pct / 100)");
    expect(expandPercentages("(2 + 3)%")).toBe("(2 + 3)%"); // documented limitation: )-glued % stays modulo
  });
});

describe("renameRemFn", () => {
  test("renames the rem() function only, idempotently", () => {
    expect(renameRemFn("margin: rem(21, 2)")).toBe("margin: cssrem(21, 2)");
    expect(renameRemFn(renameRemFn("margin: rem(21, 2)"))).toBe("margin: cssrem(21, 2)");
    expect(renameRemFn("width: calc(2rem * 3)")).toBe("width: calc(2rem * 3)");
  });
});

test("renameRoundKeywords canonicalizes strategy spellings", () => {
  expect(renameRoundKeywords("round(to-zero, -105px, 10px)")).toBe("round(tozero, -105px, 10px)");
  expect(renameRoundKeywords("round(line-width, 17px)")).toBe("round(linewidth, 17px)");
});

describe("substituteVars", () => {
  test("resolves nested definitions as text", () => {
    expect(vars("calc(100vw - var(--side))", { "--side": "calc(var(--gutter) * 2)", "--gutter": "24px" }))
      .toBe("calc(100vw - (calc((24px) * 2)))");
  });
  test("uses the fallback trimmed, preserves precedence", () => {
    expect(vars("var(--nope, 1rem + 4px)", {})).toBe("(1rem + 4px)");
    expect(vars("var(--a) * 2", { "--a": "1rem + 4px" })).toBe("(1rem + 4px) * 2");
  });
  test("throws on undefined property and on cycles", () => {
    expect(() => vars("var(--nope)", {})).toThrow("--nope is not defined");
    expect(() => vars("var(--a)", { "--a": "var(--a)" })).toThrow(/circular var\(\) reference: --a -> --a/);
  });
  test("resolves a fallback that itself nests a var() (balanced scan, not first-paren)", () => {
    // the old non-greedy regex stopped the fallback at the inner `)`, leaking "var(" → Undefined function var
    expect(vars("var(--nope, calc(1px + var(--b)))", { "--b": "5px" })).toBe("(calc(1px + (5px)))");
    expect(vars("calc(var(--x, calc(100% - var(--y))))", { "--y": "10px" })).toBe("calc((calc(100% - (10px))))");
    expect(vars("var(--nope, var(--also-nope, 3px))", {})).toBe("((3px))"); // two-level missing fallback
  });
  test("leaves non-custom-property env() calls for the engine", () => {
    expect(vars("env(safe-area-inset-top)", {})).toBe("env(safe-area-inset-top)");
    expect(vars("calc(env(vw) * 2)", {})).toBe("calc(env(vw) * 2)");
  });
  test("cycle through a nested fallback is caught", () => {
    expect(() => vars("var(--a, var(--b))", { "--b": "var(--a)" })).toThrow(/circular var\(\) reference/);
  });
});

test("extractConversion splits the trailing unit request", () => {
  expect(extractConversion("1m/s in km/h")).toEqual({ expression: "1m/s", unit: "km/h" });
  expect(extractConversion("1 + 2")).toEqual({ expression: "1 + 2" });
});

describe("looksLikeCss", () => {
  test("fires on CSS markers only, never on bare units", () => {
    expect(looksLikeCss("width: calc(100% - 4px)")).toBe(true);
    expect(looksLikeCss(".a { color: red }")).toBe(true);
    expect(looksLikeCss("1 + 2 * 3^2")).toBe(false);
    expect(looksLikeCss("2 m + 30 cm")).toBe(false);
    expect(looksLikeCss("1chain in m")).toBe(false);
    expect(looksLikeCss("x ? a : b")).toBe(false);
  });
});

describe("analyzeValue / isSingleValue", () => {
  test("separates single expressions from shorthand lists", () => {
    expect(isSingleValue(analyzeValue("1.5"))).toBe(true);
    expect(isSingleValue(analyzeValue("1rem + 2px"))).toBe(true);
    expect(isSingleValue(analyzeValue("calc(1rem + 2px)"))).toBe(true);
    expect(isSingleValue(analyzeValue("6px 1.5em"))).toBe(false);
    expect(analyzeValue("calc(1rem + 2px)")).toEqual({ pure: true, spans: 1, operators: 0, tokens: 0 });
    expect(analyzeValue("6px 1.5em")).toEqual({ pure: true, spans: 0, operators: 0, tokens: 2 });
  });
});

describe("splitTopLevel", () => {
  test("respects parens and strings", () => {
    expect(splitTopLevel("translateX(calc(1px + 2px)) 45deg")).toEqual(["translateX(calc(1px + 2px))", "45deg"]);
    expect(splitTopLevel("linear-gradient(45deg, #2a7fbf, rgb(12 160 200 / 50%))")).toEqual(["linear-gradient(45deg, #2a7fbf, rgb(12 160 200 / 50%))"]);
  });
});

describe("findMathSpans", () => {
  test("ignores hex colours, finds nested calls", () => {
    expect(findMathSpans("1px solid #2a7fbf")).toHaveLength(0);
    expect(findMathSpans("linear-gradient(calc(100% - 10px), red)")).toHaveLength(1);
  });
});

describe("splitDeclarations", () => {
  test("skips selectors, at-rule preludes, and comments", () => {
    expect(splitDeclarations("@media (min-width: 600px) { .card { width: calc(100% - 2rem); gap: round(up, 13px, 4px) } }").map((d) => d.property))
      .toEqual(["width", "gap"]);
    expect(splitDeclarations("width: calc(100% - 10px) !important"))
      .toEqual([{ property: "width", value: "calc(100% - 10px)", important: true, line: 1 }]);
    expect(splitDeclarations(":root {\n  --gutter: 24px;\n  width: 1px\n}").map((d) => [d.line, d.property] as const))
      .toEqual([[2, "--gutter"], [3, "width"]] as const);
    expect(splitDeclarations("a { /* c\n d */ width: 1px }"))
      .toEqual([{ property: "width", value: "1px", important: false, line: 2 }]);
  });
});
