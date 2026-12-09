# mcp-mathy

MCP stdio server with **two** tools. `calc` evaluates math and CSS through a single
expression syntax — an expression, a CSS value, a declaration, or a whole rule block — and
answers with exact numbers. `catalog` answers the "can it do X?" question with the full
capability inventory, so the model never has to guess.

```
calc({ expression: "calc(100vw - 2rem - 24px)" })   → 1384px
calc({ expression: "padding: 6px 1.5em" })          → 6px 24px
calc({ expression: "det([[1,2],[3,4]])" })          → -2
calc({ expression: "simplify('x + x + x')" })       → 3 * x
```

Built on Bun + TypeScript + [mathjs](https://mathjs.org). Every response carries
human-readable text *and* `structuredContent` (exact values plus the environment it used).

## MCP client config

Generic `mcpServers` block (works in most clients):

```json
{
  "mcpServers": {
    "mathy": { "command": "bun", "args": ["run", "/absolute/path/to/mcp-mathy/src/index.ts"] }
  }
}
```

On omp: put the same block in `~/.omp/agent/mcp.json` for every project (already registered),
or in `<repo>/.mcp.json` to check it into one repo. A per-session test mount without any
file: `o2ctl mcp mount mathy --cwd /absolute/path/to/mcp-mathy -- bun run src/index.ts`.

## The `catalog` tool

No required arguments. Returns the authoritative inventory — every supported function with
its signature and an example, every unit family with its default ratios, the syntax rules —
as text *and* `structuredContent` (~6 KB).

| call | what comes back |
| --- | --- |
| `catalog()` | everything |
| `catalog({ query: "great circle" })` | `haversine`, found through its description |
| `catalog({ query: "round strategy" })` | `round` with the full strategy list |
| `catalog({ query: "moon radius" })` | `haversine` — matched by the radius note |
| `catalog({ query: "datetime" })` | "no matches — try one word" (it genuinely has no date support) |

Search is **ranked**, not a filter: any word that appears (case-insensitive substring, or by
**stem**) in an item's name, description, unit list or note counts, and results sort
best-matching first — including whole categories, so a phrase-matched helper never hides
below noise. Ranking is IDF (ubiquitous words like "a"/"of" carry no signal and can't pull an
entry in alone) plus a bonus when the whole query appears verbatim. A light Porter stemmer +
British/American fold widen recall: `colours`↔`color`, `distances`→`distance`,
`rounding`→`round`, `analyse`↔`analyze` — while keeping distinct concepts distinct (`mod`≠`mode`,
`pow`≠`power`; guarded by tests). Hyphens are separators, so `"great-circle"` and `"great circle"`
behave alike; a query of only generic words (`"units"`) returns everything, which is the right
answer to "what units exist?". Deliberately not a regex. `tests/unit/catalog.test.ts` fails if
any listed function or unit stops existing on a real engine, and pins the ranking for queries
that broke under earlier AND-filter and plain-OR designs, so the catalog cannot drift.

## `calc` parameters

| param | meaning |
| --- | --- |
| `expression` | math expression or raw CSS (value, declaration, declaration list, rule block) |
| `mode` | `auto` (default) routes on CSS markers: `{}`, a `prop:` line, `calc( var( env( minmax( clamp(`, `round(<strategy>,`, a glued `50%`, `!important`. Bare-unit math (`2 m + 30 cm`) stays math. Force `math`/`css` to override. |
| `vars` | CSS: custom properties, keys must start with `--`. Math: symbols bound to numbers, nested arrays, or expression strings (`{"fov": "60deg"}`). |
| `env` | the environment relative units resolve against (below) |

### Environment defaults — echoed back in every response

| key | default | drives |
| --- | --- | --- |
| `rootFontSize` | `16` px | `rem em` (`ex ch` = ½, `cap` = 0.64, `ic` = 1, `lh` = 1.5 — typographic stand-ins, mirrored as `rcap rch rex ric rlh`) |
| `viewportWidth` / `viewportHeight` | `1440` × `810` px | `vw vh vi vb vmin vmax` + `sv* lv* dv*` variants |
| `containerWidth` / `containerHeight` | = viewport | `cqi cqw cqb cqh cqmin cqmax` |
| `percentageBasis` | = container width | what `100%` means |
| `dpr` | unset | adds `snappedCssText` to px results (what a display actually paints) |
| `out` | `"px"` (CSS) / natural unit (math) | output unit; never converts across dimensions |
| `precision` | `10` | significant digits |

## Supported syntax

**CSS functions:** `calc min max clamp round mod rem hypot abs sign` (`rem(` is the CSS
remainder function; mathjs' `%` stays modulo when spaced: `17 % 5 = 2`).
`round` supports the strategy forms: `round(up, 101px, 25px)`, `round(to-zero, -105px, 10px)`,
`round(line-width, 17px)` (nearest multiple of `1lh`), `round(117px, 25px)`.
`atan2(<length>, <length>)` → angle in deg, same-dimension units mixed freely:
`atan2(1px, 1px)` → `45deg`, `atan2(2px, 1px)` → `63.43494882deg`, `atan2(2em, 1px)` → `88.21deg`.

**Units:** `px pt pc Q dpi dppx dpcm em rem ex ch cap ic lh rcap rch rex ric rlh
vw vh vi vb vmin vmax (sv/lv/dv variants) cqi cqw cqb cqh cqmin cqmax
turn deg rad grad s ms %` plus everything mathjs ships (`m cm km in ft mi lb kg N J W Pa A V Hz …`)
— `1chain in m` still works. `fr` is deliberately unsupported (grid track fraction: the
error says so).

**Conversion:** append ` in <unit>` — `1m/s in km/h` → `3.6km/h`, `72pt in in` → `1in`.
A plain number with an angle target is read as radians, so inverse trig answers in degrees
directly: `asin(0.5) in deg` → `30deg`, `atan(1) in deg` → `45deg`. Any other
number+unit mismatch is an honest error (`5 in px`).

**Math (math mode):** matrices `det inv pinv eigs qr lusolve lsolve usolve cross dot norm transpose reshape`,
trig `sin cos tan asin acos atan atan2 sec csc cot` + hyperbolic (`atan2(3px, 4px)` → `36.87deg`),
distances `distance([1,2],[4,6])` / `norm([3px,4px])` / `hypot` — all unit-aware, so
`norm([4m,5m]) in km` → `0.006403124237km`,
`haversine([lat,lon],[lat,lon])` — great-circle (curved-surface) distance: coordinates as
`61.2deg`/`1.07rad` or bare numbers (degrees), returns a km length (` in mi` chains),
optional radius number (km) or length unit; sphere model (mean Earth 6371 km), not
ellipsoid/WGS84 (≈0.2% off at city scale):
`haversine([51.5072deg,-0.1276deg],[48.8566deg,2.3522deg])` → `343.5298655km`.
statistics `mean median std quantileSeq corr`, combinatorics `combinations factorial`,
complex (`sqrt(-1)` → `i`), and light CAS with string arguments:
`simplify('x + x + x')`, `derivative('x^3*sin(x)', 'x')`, `rationalize('1/x + 1/y')`,
`symbolicEqual('x*(1+x)','x+x^2')`, `polynomialRoot(-4,0,-1,1)`.
Game helpers: `lerp mix smoothstep mapRange wrapAngle rsqrt step fract toDegrees toRadians`.
Multi-line input shares one scope (`x = 5` then `x * 2` works).

**Big results — context budget.** This server answers LLM agents, and nobody reads 16,384
numbers one at a time — a raw 128×128 is ~35K tokens that evict the caller's own context. So
past **1024 elements** (32×32, the largest a human scans by eye) the response ships the
top-left **4×4 corner** (a wide vector: first 8 values) with `shape` still reporting the true
size and a `note` explaining it. The value is computed in full; each call is *stateless*, so
to get more, ask in ONE expression: slice a block (`A[1:8, 1:8]`), reduce to a scalar
(`sum A`, `trace A`, `norm(A)`, `mean A`), lower `precision`, or define `A` via `vars` / the
same multi-line input. A ≤1024-element result (and every `eigs`/`det`/`polynomialRoot`) ships
whole and unannotated. mathjs is dense and single-threaded: an `n=256` product is ~28 ms,
`n=512` ~215 ms — fine for spot-checks, but a 512×512 *result* is exactly what this caps.

**CSS text:** throw a whole block at it — selectors, `@media` preludes and comments are
skipped structurally; custom properties resolve in source order; shorthand lists
(`padding: 6px 1.5em`, `border: 1px solid #2a7fbf`) are rewritten component-wise, so
keywords, colours, and `font: 1rem/1.5 system-ui` survive untouched.

## Not implemented

- CSS cascade, specificity, `@media` *conditions*, container queries — declarations are
  evaluated in source order with one global custom-property table.
- Colour math (`rgb(... / 50%)` stays verbatim).
- Symbolic equation solving — mathjs has no `solve()`; use `polynomialRoot`, `lusolve`,
  `symbolicEqual`. A real CAS would be a second engine.
- `fr` grid-track distribution — arithmetic over the free space belongs to the caller.
- Geodesics are spherical (haversine), not ellipsoid/WGS84 — ≈0.2% off at city scale;
  for millimetre-grade geodesy use a dedicated Vincenty library.

## Development

```sh
bun install
bun run check   # tsc --noEmit
bun run lint    # oxlint
bun test        # 67 tests: prelude rules, the acceptance table, matrix preview, the catalog contract + stemmer
```

Engine cost ≈ 10 ms build, ≈ 8 ms per evaluation; built per call because relative units
are registered per `env` (a scope symbol would silently lose its dimension in products).
