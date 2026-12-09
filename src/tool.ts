import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { calculate, type CalcResponse } from "./calculate";

export const calcInputShape = {
  expression: z
    .string()
    .describe("math expression ('det([[1,2],[3,4]])', \"simplify('x+x+x')\") or raw CSS: a value, a declaration, or a whole rule block"),
  mode: z
    .enum(["auto", "math", "css"])
    .optional()
    .describe("auto routes on CSS markers (calc/var/%/declaration/block); force math or css to override"),
  vars: z
    .record(z.string(), z.union([z.string(), z.number(), z.array(z.union([z.array(z.number()), z.number()]))]))
    .optional()
    .describe("CSS custom properties (keys start with '--') or math symbols -> number | nested array | expression string ('60deg')"),
  env: z
    .object({
      rootFontSize: z.number().describe("px per rem/em (default 16)"),
      viewportWidth: z.number().describe("px (default 1440)"),
      viewportHeight: z.number().describe("px (default 810)"),
      containerWidth: z.number().describe("px for cqw/cqi (default = viewportWidth)"),
      containerHeight: z.number().describe("px for cqh/cqb (default = viewportHeight)"),
      percentageBasis: z.number().describe("px that 100% means (default = containerWidth)"),
      dpr: z.number().describe("device pixel ratio; adds snappedCssText to px results"),
      out: z.string().describe("output unit: 'px' (CSS default), 'rem', '' for natural unit, or any same-dimension unit"),
      precision: z.number().int().min(1).max(15).describe("significant digits (default 10)"),
    })
    .partial()
    .optional()
    .describe("the environment relative units resolve against; every response echoes it back"),
};

export const TOOL_DESCRIPTION =
  "Evaluate math or CSS in one expression: numbers, %, real units, matrices/vectors, complex, statistics, trig, light CAS (simplify/derivative take string args), CSS calc/min/max/clamp/round/mod/rem/hypot over every CSS unit family, var()/custom properties, and WHOLE CSS text (a value, a `prop: value` line, or a rule block with selectors/@media). Engine-unique: haversine([lat,lon],[lat,lon]) great-circle distance; unit-aware distance/norm/hypot (`norm([3px,4px])`→`5px`); game math lerp mix smoothstep mapRange wrapAngle rsqrt step fract; `in <unit>` converts and an angle target reads a plain number as radians (`asin(0.5) in deg`→`30deg`). mode:auto detects CSS. Call the `catalog` tool for the full list of functions, units, ratios and syntax rules — do not guess. No fr, colour math, or equation solving.";

/** One line per declaration (or `expr = value` in math mode) plus warnings/errors,
    so an agent reading only content[0].text still gets every answer. */
export function renderText(r: CalcResponse): string {
  const lines: string[] = [];
  if (r.declarations) {
    for (const d of r.declarations) {
      const prop = `${d.property}${d.important ? " !important" : ""}`;
      if (d.error) lines.push(`${prop}: ERROR ${d.error.message}${d.error.char ? ` (char ${d.error.char})` : ""}`);
      else lines.push(`${prop}: ${d.value?.cssText ?? ""}`);
    }
  } else if (r.result) {
    lines.push(`${r.input.trim()} = ${r.result.cssText}`);
  } else if (r.error) {
    lines.push(`ERROR ${r.error.message}${r.error.char ? ` (char ${r.error.char})` : ""}`);
  }
  if (r.error && r.declarations) lines.push(`ERROR ${r.error.message}`);
  for (const w of r.warnings) lines.push(`warning: ${w}`);
  return lines.join("\n");
}

export function registerCalcTool(server: McpServer): void {
  server.registerTool(
    "calc",
    {
      title: "Evaluate math or CSS",
      description: TOOL_DESCRIPTION,
      inputSchema: calcInputShape,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (args) => {
      const r = calculate(args);
      return {
        content: [{ type: "text" as const, text: renderText(r) }],
        structuredContent: r as unknown as Record<string, unknown>,
        isError: !r.ok,
      };
    },
  );
}
