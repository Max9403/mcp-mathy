import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerCalcTool } from "./tool";
import { registerCatalogTool } from "./catalog";

/* Nothing may write to stdout outside the transport; logs go to stderr. */
export const log = (...parts: unknown[]) => process.stderr.write(`${parts.map((p) => String(p)).join(" ")}\n`);

const INSTRUCTIONS = [
  "Two tools. `calc` evaluates math expressions and CSS text (values, declarations, whole rule blocks). `catalog` lists every supported function, unit and syntax rule — no arguments for everything, or `query` searched across names AND descriptions; call it rather than guessing whether a capability exists.",
  "Default environment: rootFontSize 16px, viewport 1440x810, percentage basis = container width (1440px).",
  "Relative units resolve against the `env` parameter; every calc response echoes the environment it used.",
  "Output unit `out` defaults to px in CSS mode and the natural unit in math mode; ` in <unit>` also converts.",
  "CSS custom properties go in `vars` with '--' keys; math symbols use identifier keys (values may be numbers, nested arrays, or expression strings like '60deg').",
  "`fr` grid tracks, colour math and symbolic equation solving are unsupported; geodesics are spherical (haversine), not WGS84.",
].join("\n");

const server = new McpServer(
  { name: "mcp-mathy", version: "0.1.0" },
  { capabilities: { tools: {} }, instructions: INSTRUCTIONS },
);
registerCalcTool(server);
registerCatalogTool(server);
await server.connect(new StdioServerTransport());
log("mcp-mathy listening on stdio");
