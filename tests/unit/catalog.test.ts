import { describe, expect, test } from "bun:test";
import { createEngine } from "../../src/engine";
import { CATALOG, filterCatalog } from "../../src/catalog";
import { stem } from "../../src/stemmer";

/* The catalog is a promise made to the model: "these names work". This test is the only
   thing keeping that promise honest — a rename in engine.ts or a mathjs upgrade that drops
   a unit fails here, not in an agent's session. */
describe("catalog contract", () => {
  const engine = createEngine({}, false);
  const member = engine.m as unknown as Record<string, unknown>;

  test("every listed function exists on the engine", () => {
    const missing: string[] = [];
    for (const group of CATALOG.functions) {
      for (const entry of group.entries) {
        for (const name of (entry.engineName ?? entry.display).trim().split(/\s+/)) {
          if (typeof member[name] !== "function") missing.push(`${group.title} → ${name}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  test("every listed unit token evaluates as a unit", () => {
    const broken: string[] = [];
    for (const family of CATALOG.units) {
      for (const token of family.units.split(/\s+/)) {
        if (token === "%" || !/^[A-Za-z]+$/.test(token)) continue;
        try {
          const value = engine.m.evaluate(`1 ${token}`) as { toString(): string };
          if (!value.toString().startsWith(`1 ${token}`)) broken.push(`${family.family}/${token} → ${value}`);
        } catch (e) {
          broken.push(`${family.family}/${token} → ${(e as Error).message}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });

  test("the shadowed minute unit is documented, not silently listed", () => {
    // `min` LOOKS like a legal time unit and must never appear in a units list:
    // the CSS min() override shadows mathjs' minute, so `1 min` throws.
    expect(CATALOG.units.some((u) => u.units.split(/\s+/).includes("min"))).toBe(false);
    expect(() => engine.m.evaluate("1 min")).toThrow();
  });
});

describe("catalog search: stemming + spelling", () => {
  const F = (q: string) => filterCatalog(q).functions.flatMap((g) => g.entries.map((e) => e.display));
  const S = (q: string) => filterCatalog(q).syntax.map((s) => s.topic);
  test("inflected and British spellings reach the same entries as the base form", () => {
    expect(S("colours")).toEqual(S("colour")); // colour↔color fold + -s strip
    expect(S("colours")).toContain("not supported"); // its note says "colour math"
    expect(F("distances")).toEqual(F("distance")); // -s strip
    expect(F("quantiles")).toEqual(["mean median std quantileSeq"]); // -s strip to "quantil"
    expect(F("rounding strategies")[0]).toBe("round"); // -ing strip + plural
  });
  test("stemming must NOT over-merge unrelated words (regression guard)", () => {
    // tested at the stemmer: the search results don't contain most of these words, so only the
    // stem comparison proves a naive stemmer hasn't collapsed distinct catalog concepts
    expect(stem("matrix")).toBe(stem("matrices")); // the one irregular we fold on purpose
    const distinct: [string, string][] = [["mod","mode"],["sign","signal"],["sign","design"],["pow","power"],["unit","unity"],["run","range"],["matrix","matter"],["root","route"]];
    for (const [a, b] of distinct) expect(stem(a)).not.toBe(stem(b));
  });
});

describe("catalog search", () => {
  /* Every expectation below is the MEASURED ranked output, not a guess — the ranking is
     IDF + phrase-bonus + stopword-floor, and these are the queries that broke under the
     earlier AND-filter and plain-OR designs. Changing a weight re-ranks; these catch it. */
  const F = (q?: string) => filterCatalog(q).functions.flatMap((g) => g.entries.map((e) => e.display));
  const U = (q?: string) => filterCatalog(q).units.map((u) => u.family);
  const S = (q?: string) => filterCatalog(q).syntax.map((s) => s.topic);

  test("empty or whitespace query returns the full inventory", () => {
    expect(filterCatalog().functions.length).toBe(CATALOG.functions.length);
    expect(filterCatalog().units.length).toBe(CATALOG.units.length);
    expect(filterCatalog().syntax.length).toBe(CATALOG.syntax.length);
    expect(filterCatalog("   ")).toEqual(filterCatalog());
  });

  test("a stopword-only query returns everything (right answer for 'what units exist?')", () => {
    expect(filterCatalog("units")).toEqual(filterCatalog());
    expect(filterCatalog("functions")).toEqual(filterCatalog());
  });

  test("matches descriptions, not just names — top hit is the intended one", () => {
    expect(F("great circle")[0]).toBe("haversine"); // hyphen "great-circle" reached via separator
    expect(F("moon radius")).toEqual(["haversine"]); // the radius note
    expect(F("least squares")[0]).toBe("det inv pinv"); // rsqrt joins below via "squares"~"square"
    expect(F("fast inverse square root")[0]).toBe("rsqrt"); // phrase bonus beats inv/roots noise
    expect(F("sign of a")[0]).toBe("mod"); // its literal note; IDF stops the "a" flood
  });

  test("unit families rank correctly despite generic words", () => {
    expect(U("viewport")).toEqual(["viewport", "container"]); // container default IS the viewport
    expect(U("viewport units")).toEqual(["viewport", "container"]); // "units" is a stopword, not a discriminator
    expect(U("minute")).toEqual(["time"]); // the documented "no min" note
    expect(U("container query")).toEqual(["container", "percent"]);
  });

  test("syntax rules are searchable by their own text", () => {
    expect(S("radians")).toEqual(["conversion"]);
    expect(S("cascade")).toEqual(["not supported"]);
    expect(S("dpr")).toEqual(["environment"]);
    expect(S("grid")).toEqual(["not supported"]);
  });

  test("no match, no regex magic", () => {
    expect(F("zzz bogus")).toEqual([]);
    expect(filterCatalog("zzz bogus").units).toEqual([]);
    expect(F("a.b")).toEqual([]); // "." is a literal, not "any char"
    expect(F("quantile")).toEqual(["mean median std quantileSeq"]); // substring, not whole-word
    expect(S("quantile")).toEqual([]);
  });

  test("results are ranked best-first across categories, not declaration order", () => {
    // rsqrt's group sorts AFTER det's group in the source, yet its phrase-matched score wins:
    expect(F("fast inverse square root")[0]).toBe("rsqrt");
    expect(F("distance")[0]).toBe("distance"); // exact whole-word beats haversine's substring
  });
});
