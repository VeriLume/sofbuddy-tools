# Map lab tools

Dependency-free Node tools for the map loop. All paths are relative to the
repository root unless noted.

Convenience scripts from the repository root:

```bash
npm run map:validate -- map-lab/templates/ctf-arena.map
npm run map:compile -- --mode geometry map-lab/work/my-map/my-map.map
npm run map:preview -- map-lab/work/my-map/my-map.bsp
npm run map:bspinfo -- map-lab/work/my-map/my-map.bsp
npm run map:catalog
npm run map:decompile -- --out map-lab/work/decompiled map-lab/examples
npm run map:distill
npm run map:build -- map-lab/templates/blueprint-example.json --out map-lab/work/blueprint-example.map
npm run map:smoke
npm run map:mcp
```


## `mapcheck.mjs` — parse and lint

```bash
node map-lab/tools/mapcheck.mjs map-lab/work/my-map/my-map.map
node map-lab/tools/mapcheck.mjs --json map-lab/templates/ctf-arena.map
node map-lab/tools/mapcheck.mjs --strict map-lab/maps/my-map/my-map.map
```

Checks:

- entity/brush/side grammar, plane points, texture names, numeric fields
- worldspawn, world brushes, brush volume
- CTF flags/bases, team spawns, flag/base pairing
- spawn separation, flag distance, bounds, lights
- classnames against `sof-sdk/Bin/entities.def`

Exit code `1` for errors (or warnings with `--strict`). The parser is not a
full compiler: it does not know whether a brush is inside another brush, or
whether a spawn is embedded in a wall. Compile and preview next.

## `compile-map.mjs` — build

```bash
node map-lab/tools/compile-map.mjs --mode geometry <map>
node map-lab/tools/compile-map.mjs --mode fast <map>
node map-lab/tools/compile-map.mjs --mode full --gamedir /path/to/SoF/Base <map>
node map-lab/tools/compile-map.mjs --json --out map-lab/maps/my-map <map>
```

- `geometry`: `sofbsp` only, fastest layout loop.
- `fast`: `sofbsp` + `sofvis -fast` + fast `sofarghrad`.
- `full`: full vis + high-quality `sofarghrad`.
- `--gamedir`: game `Base` directory with `textures/`; helps colored lighting
  and removes missing `.m8` warnings.
- `--out`: output directory for `.bsp`/`.prt`.

Staging is under `map-lab/work/compile/<name>/base/maps/`. Logs:
`map-lab/work/compile/<name>/compile.log`.

### Experimental ericw-tools SoF BSP export

The pinned alpha11 source and license are in
[`ericw-tools/`](ericw-tools/README.md). Build it with CMake, TBB, and Embree 4:

```bash
GITHUB_REF_NAME=2.0.0-alpha11 cmake -S map-lab/tools/ericw-tools/upstream \
  -B map-lab/work/ericw-build \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_INSTALL_PREFIX="$PWD/map-lab/work/ericw-bin" \
  -DDISABLE_TESTS=ON -DDISABLE_DOCS=ON -DENABLE_LIGHTPREVIEW=OFF
cmake --build map-lab/work/ericw-build --parallel
cmake --install map-lab/work/ericw-build
npm run map:compile-ericw-sof -- --bin-dir map-lab/work/ericw-bin \
  --out map-lab/work/ericw-sof/my-map.bsp --sof-postprocess \
  map-lab/work/my-map.map
```

The command runs `qbsp -q2bsp`, `vis -fast`, and `light` as Quake II
`IBSP:38`, then converts the finished file to SoF `IBSP:46`. The exporter
rewrites the 44-byte SoF face and 32-byte leaf records and validates lump
bounds, record strides, and SoF's 1.5 MiB visibility and 2 MiB lighting
limits.

#### Adapter options

These are options for `compile-ericw-sof.mjs`; they are not the full set of
upstream EricW options:

| Option | Meaning |
| --- | --- |
| `--bin-dir <dir>` | Required directory containing EricW `qbsp`, `vis`, and `light`; defaults to `SOF_MAP_ERICW_BIN`. |
| `--out <file.bsp>` | Required SoF BSP output path. Existing output is preserved unless `--force` is given. |
| `--force` | Replace an existing output BSP. |
| `--timeout <ms>` | Per-tool timeout in milliseconds; default is no timeout. |
| `--nofill` | Pass `-nofill` to `qbsp`, skipping EricW's leak-sealing check. Use only after inspecting the geometry. |
| `--fit-sof-visibility` | If needed, drop PHS and point PHS offsets at PVS rows to fit SoF's 1.5 MiB limit; this reduces sound-visibility accuracy. |
| `--sof-postprocess` | Run official SoF `sofvis -fast` and `sofarghrad`. |
| `--sof-light-only` | Run official SoF lighting but retain EricW visibility; mutually exclusive with `--sof-postprocess`. |
| `--sof-bin-dir <dir>` | SoF SDK tool directory; defaults to `SOF_MAP_SDK_BIN` or `sof-sdk/Bin`. |
| `--gamedir <dir>` | SoF `Base` directory; required for either SoF post-processing mode. |

On Linux, SoF executables run through `wine` by default; set `SOF_MAP_WINE` to
override the runner. The adapter currently invokes SoF tools with fixed
arguments:

| Tool | Arguments used by the adapter |
| --- | --- |
| `sofvis` | `-fast <bsp>` (only with `--sof-postprocess`) |
| `sofarghrad` | `-lightmip 2 -chop 512 -choplight 512 -chopcurve 512 -chopsky 256 -chopwarp 512 -gamedir <Base> <bsp>` |

These are the adapter's selected settings, not the complete SoF SDK option
list. The adapter does not currently forward arbitrary SoF tool arguments.

Oversized lighting data is rejected at SoF's 2 MiB limit; visibility fitting
does not reduce it. `--fit-sof-visibility` cannot be combined with
`--sof-postprocess`, because that mode recomputes visibility and can hit the
same SoF limit again.

#### Upstream EricW options

EricW's `qbsp`, `vis`, and `light` each have many native options, grouped by
purpose in their generated help. After building/installing the tools, list
the options supported by that exact build with:

```bash
map-lab/work/ericw-bin/qbsp -help
map-lab/work/ericw-bin/vis -help
map-lab/work/ericw-bin/light -help
```

`-h` and `-?` are aliases for `-help`; `-rst` prints the tool's reStructuredText
option documentation. On Windows builds, use the corresponding `.exe` names.
The adapter currently fixes the upstream invocations to `qbsp -q2bsp -notex`,
`vis -fast`, and `light -quiet`; it does not accept arbitrary EricW flags.
To experiment with other upstream options, add or replace arguments when
running the tools directly, then convert the resulting Q2 BSP:

```bash
map-lab/work/ericw-bin/qbsp -q2bsp -notex input.map map-lab/work/compiled-q2.bsp
map-lab/work/ericw-bin/vis -fast map-lab/work/compiled-q2.bsp
map-lab/work/ericw-bin/light -quiet map-lab/work/compiled-q2.bsp
npm run map:export:sof46 -- map-lab/work/compiled-q2.bsp \
  --out map-lab/work/compiled-sof-v46.bsp
```

The direct route bypasses the adapter's MAP text encoding conversion and
SoF-specific post-processing; ensure the input uses a compatible single-byte
charset. `map:export:sof46` can also fit oversized visibility with
`--fit-sof-visibility` and replace an existing output with `--force`.

This is experimental and **not yet validated in the SoF runtime**. Without
`--sof-postprocess` or `--sof-light-only`, SoF-only `LIGHTS` data is not
generated, and face lightmap atlas coordinates are initialized to zero.
Post-processing can fill SoF lighting data, but region lumps are still empty
for this exporter. Use the official `sofbsp` → `sofvis` → `sofarghrad` pipeline
for release maps until runtime testing confirms the export is playable.

#### Local compile-time comparison

Both fast pipelines successfully compiled the same
`map-lab/templates/ctf-arena.map` (10,986 bytes) on Linux. The SDK tools ran
through Wine; EricW 2.0.0-alpha11 ran natively, with its optional SoF
post-process using Wine. Three sequential wall-clock trials gave:

| Pipeline | Trial times | Median |
| --- | --- | --- |
| Official SoF: `map:compile --mode fast` | 29.50 s, 28.54 s, 27.20 s | 28.54 s |
| EricW adapter: `--sof-postprocess` | 23.41 s, 22.79 s, 22.44 s | 22.79 s |

On this map and machine, the EricW route took about **20% less elapsed time**
(1.25× speed ratio). To repeat the comparison, use the same MAP and
`--gamedir` for both commands, and use fresh output paths:

```bash
npm run map:compile -- --mode fast --gamedir "$SOF_GAME_BASE" \
  --out map-lab/work/bench/sof-fast map-lab/templates/ctf-arena.map

npm run map:compile-ericw-sof -- \
  --bin-dir "$SOF_MAP_ERICW_BIN" --sof-bin-dir "$SOF_MAP_SDK_BIN" \
  --gamedir "$SOF_GAME_BASE" --sof-postprocess \
  --out map-lab/work/bench/ericw-fast.bsp map-lab/templates/ctf-arena.map
```

Treat this as a local timing result, not a like-for-like quality claim: the
EricW route also runs Q2 visibility and lighting before SoF post-processing,
and produces a different BSP. For this input, both outputs have the same
bounds, textures, model count, and entities, but the SDK output has 128 faces,
159 vertices, and 285 edges; EricW has 624 faces, 700 vertices, and 1,323
edges. The SDK visibility tree has 56 clusters and 156 portals; EricW has 25
clusters and 52 portals. Final file sizes were 299,756 and 371,104 bytes
respectively.

The face difference is mostly explained by EricW's default Q2 face subdivision
to keep lightmap surface extents within limits. The SDK log records 144 made
faces, 16 merged, no subdivisions,
and no faces added by T-junction processing, yielding 128. EricW records 110
made, 40 merged, 493 subdivided, then 61 faces created by its minimum-weight
triangulation pass, yielding 624. The pinned Q2 target sets `-subdivide` to
496 texture luxels by default; large faces in this MAP use 0.5 texture scale,
which EricW converts to doubled texture vectors, so their projected extents
cross that threshold. Recompiling the same MAP with `-subdivide 0` yields 84
faces; disabling subdivision removes 540 faces from the EricW result. The
remaining difference reflects the compilers' different BSP partitioning and
merging. The exporter preserves the Q2 face count when it writes SoF v46, and
the SoF vis/light post-process does not change it. See the detailed
[compiler comparison](../reference/compile.md#why-the-ctf-arena-face-counts-differ).

Face count here measures how the BSP compiler split and stored surfaces, not
how much source geometry the MAP contains or which output is higher quality.
EricW remains experimental and its SoF region extension lumps are not
generated.

EricW `qbsp`'s generic subdivision default is 240, but selecting its Q2 target
sets the default to 496; this adapter uses that Q2 target. Both it and
`sofbsp -chop` are face-size thresholds, so lowering either value within its
own compiler generally creates more splits. The 496 is a `qbsp` face-splitting
threshold, not a lightmap sample spacing.
Classic SoF lightmaps and EricW light both default to one sample per 16
texture-space pixels. Stock SoF `sofbsp -chop` has its own reported 1900 face
subdivision setting. Stock `sofarghrad -chop` defaults to 64 radiosity
patches; this adapter explicitly sets its SoF post-process patch sizes to
512/256. The face, luxel, and patch controls are separate, so their numbers
cannot be compared as a direct size ratio or quality measure. The table in
[`compile.md`](../reference/compile.md#lightmap-luxels-are-a-separate-setting)
also explains which EricW results each adapter mode keeps.

## `bspinfo.mjs` — inspect a compiled map

```bash
node map-lab/tools/bspinfo.mjs map-lab/work/my-map/my-map.bsp
node map-lab/tools/bspinfo.mjs --json map-lab/examples/small/*.bsp
```

Reports version, faces, vertices, texinfo/textures, models, bounds, entity
classes and CTF counts. Uses the replay viewer's BSP parser.

## `preview-map.mjs` — headless screenshots

```bash
node map-lab/tools/preview-map.mjs map-lab/work/my-map/my-map.bsp
node map-lab/tools/preview-map.mjs --view top map-lab/work/my-map/my-map.bsp
node map-lab/tools/preview-map.mjs --view 3d --pak map-lab/work/pak0.pak <bsp>
node map-lab/tools/preview-map.mjs --cam 0,-600,80,90,-4 <bsp>
```

- Starts a local static server for `public/replay/`, renders the BSP, writes a
  PNG and closes the server.
- Without a PAK it uses checker textures; layout/depth still work.
- `--view top` is the best quick read of route shape.
- `--cam x,y,z,yaw,pitch` overrides the map spawn camera.
- `--out` sets the PNG path.
- Chrome/Chromium is required; set `CHROME_BIN` if not found.

The screenshot is written under `map-lab/work/<name>/preview-<view>.png` by
default.

## `analyze-examples.mjs` — catalog

```bash
node map-lab/tools/analyze-examples.mjs
```

Scans `map-lab/examples/**` and writes `examples/CATALOG.json` and
`CATALOG.md`. For `.map` it lints and counts; for `.bsp` it uses `bspinfo`; for
`.txt` entity dumps it summarizes. If a folder has a `.bsp` or `.map`, the
entity dump is not listed as a second row. `notes.md`, `SOURCE.txt` and the
`SOF1MAPS.*` manifests are skipped. Re-run after adding examples.

## `distill-examples.mjs` — source-map design intelligence

```bash
# Distill all editable .map sources under examples/
npm run map:distill

# Or analyze selected maps or recursively scan a directory
node map-lab/tools/distill-examples.mjs --out map-lab/work/intel map-lab/work/decompiled
```

Writes compact per-map DNA JSON, top-down SVGs for inferred floor elevations,
a combined `style-bible.json`, and normalized prefab candidates from brushes
inside `func_group` entities. Geometry bounds are computed by intersecting
brush planes rather than treating the three defining points on each face as
the brush bounds. The style bible explicitly excludes BSP-only references;
their entity and BSP metrics remain available through `analyze-examples.mjs`.
Outputs default to `map-lab/work/distilled/`.

## `decompile-bsp.mjs` — recover BSP geometry

```bash
# Recover all SoF BSP v46 maps while preserving their paths under the input root
npm run map:decompile -- --out map-lab/work/decompiled map-lab/examples

# Then distill the recovered map drafts
npm run map:distill -- --out map-lab/work/decompiled-intel map-lab/work/decompiled
```

This headless CLI wraps the vendored Fowler `bsp-decompiler`/LibBSP core and
requires the .NET 8 SDK. Set `SOF_MAP_DOTNET` if `dotnet` is not on `PATH`.
Only SoF BSP v46 inputs are accepted; unsupported BSP variants are reported
per file, and existing outputs are preserved unless `--force` is passed.
Recovered `.map` files are analysis/editing drafts, not the original source:
the compiler's BSP data does not retain editor grouping or authoring intent.
Always inspect the output and run `mapcheck` plus `sofbsp -leaktest`; a clean
decompile is not a guarantee of a leak-free round trip.

## BSP decompile → edit → recompile round trip

This is the reproducible path for studying a compiled SoF map and trying a
rebuild. Keep the original BSP untouched: a decompiler can recover brush and
entity data, but cannot restore the mapper's original groups, brush intent, or
all compiler-only surface information.

### 1. Inspect and decompile

Start with a BSP v46 file inside the repository or a directory of BSPs:

```bash
npm run map:bspinfo -- map-lab/examples/small/example/example.bsp
npm run map:decompile -- --out map-lab/work/recovered \
  map-lab/examples/small/example/example.bsp
```

For a directory of BSPs, pass its parent directory instead; paths are mirrored
relative to that input root. To select a local .NET SDK explicitly, prefix the
command with `SOF_MAP_DOTNET=/path/to/dotnet`. The single-file command above
produces `map-lab/work/recovered/example.map`.

### 2. Inspect and validate the recovered MAP

```bash
npm run map:validate -- map-lab/work/recovered/example.map
npm run map:bspinfo -- map-lab/examples/small/example/example.bsp
npm run map:preview -- map-lab/examples/small/example/example.bsp
npm run map:distill -- --out map-lab/work/recovered-intel \
  map-lab/work/recovered/example.map
```

Open the MAP in a compatible editor and compare it with the original BSP
preview. Correct invalid brushes, leaks, texture alignment, or entity placement
in a separate working copy. Keep the input under `examples/` read-only. The
decompiler recovers BSP brush models and entities; it does not promise a
leak-free editable source.

### 3. Recompile with the official SoF SDK

Use the official tools as the compatibility baseline:

```bash
npm run map:compile -- --mode geometry \
  --out map-lab/work/recovered-build/geometry \
  map-lab/work/recovered/example.map

npm run map:compile -- --mode fast --gamedir /path/to/SoF/Base \
  --out map-lab/work/recovered-build/official \
  map-lab/work/recovered/example.map
```

`geometry` is the quick BSP/leak check. `fast` adds visibility and lighting;
use `full` only for a later lighting pass. The standard pipeline runs
`sofbsp`, `sofvis`, and `sofarghrad`. On Linux it uses Wine; set
`SOF_MAP_WINE` if the command is not named `wine`.

### 4. Optional: recompile through ericw-tools

The experimental path compiles through ericw's Q2 tools, converts the result
to SoF v46, then post-processes it with the official SoF visibility and
lighting tools:

```bash
export SOF_MAP_ERICW_BIN="$PWD/map-lab/work/ericw-bin"
export SOF_MAP_SDK_BIN="$PWD/sof-sdk/Bin"
export SOF_MAP_WINE=wine

npm run map:compile-ericw-sof -- \
  --bin-dir "$SOF_MAP_ERICW_BIN" \
  --sof-bin-dir "$SOF_MAP_SDK_BIN" \
  --sof-postprocess \
  --out map-lab/work/recovered-build/ericw/example.bsp \
  map-lab/work/recovered/example.map
```

The compiler writes its logs and intermediate Q2 BSP under
`map-lab/work/ericw-sof/`. UTF-8 MAP text is converted to SoF's single-byte
text charset before compilation, preserving legacy font glyphs; characters
outside that charset are rejected. `--sof-postprocess` is important for this
pipeline, but does not make the export game-validated or regenerate the
SoF-specific region lumps.

### 5. Compare, then test in-game

```bash
npm run map:bspinfo -- map-lab/work/recovered-build/official/example.bsp
npm run map:bspinfo -- map-lab/work/recovered-build/ericw/example.bsp
npm run map:decompile -- --out map-lab/work/recovered-build/redecompiled \
  map-lab/work/recovered-build/ericw/example.bsp
npm run map:preview -- map-lab/work/recovered-build/ericw/example.bsp
```

Compare bounds, entity/item counts, face counts, and the preview with the
original BSP; the second decompile is a useful way to inspect what survived
the round trip. A matching entity count does not prove matching gameplay or
geometry. Review compiler warnings (including crunched faces), missing texture
assets, leaks, and alignment changes. The ericw export is experimental; only
load it in SoF after inspecting it, and keep the original BSP available for
comparison. See the [SoF BSP exporter notes](ericw-tools/README.md) for its
format limits and the [MCP guide](mcp/README.md) for the equivalent agent
workflow.

## `blueprint-map.mjs` — deterministic JSON-to-map builder

```bash
node map-lab/tools/blueprint-map.mjs map-lab/templates/blueprint-example.json \
  --out map-lab/work/blueprint-example.map
node map-lab/tools/mapcheck.mjs map-lab/work/blueprint-example.map
```

The blueprint lists axis-aligned rooms (`bounds.min`/`bounds.max`), doorway
connections between touching rooms, entities, and optional prefab placements.
Structural coordinates and doorway dimensions are snapped to the configured
grid. The builder rejects disconnected room graphs, non-adjacent connections,
overlapping rooms/doorways and invalid prefab references. This version supports
same-floor rectangular doorways; ramps, stairs and lifts remain hand-authored.
Existing outputs are preserved unless `--force` is passed.

To stamp extracted grouped-brush prefabs, generate a catalog with
`map:distill`, then provide it with `--prefabs <catalog.json>` and list
`{ "id": "<prefab-name>", "origin": [x, y, z], "rotation": 0 }` placements in
the blueprint. Rotations are quarter turns around the prefab's normalized
origin.

## `mapgen.mjs` — brush/template generator

```bash
node map-lab/tools/mapgen.mjs tiny-box --out map-lab/work/my-map/my-map.map
node map-lab/tools/mapgen.mjs arena --out map-lab/work/my-map/my-map.map
```

Exports `boxBrush`, `roomBrushes`, `crate`, `entity`, `pointEntity`, `light`,
`writeMap`, `tinyBoxCtf`, `arenaCtf`. Use it instead of hand-writing plane
points. The box plane order is verified against `sofbsp`.

## `smoke.mjs` — end-to-end check

```bash
node map-lab/tools/smoke.mjs
```

Validates both starter templates, compiles their geometry with the real SDK
tools, inspects the BSP and, when Chrome is available, renders one top-down
preview. Requires Wine on Linux; Chrome is optional. Use this after changing
the parser, compiler or preview tools.

## `maplib.mjs`

Shared implementation used by the CLIs and MCP server. Do not duplicate parser
or compile logic in a new script; extend this module.

## MCP

See [`mcp/README.md`](mcp/README.md). Start:

```bash
node map-lab/tools/mcp/server.mjs
```

## Known environment quirks

- **Wine**: the SoF tools are Windows binaries. Set `SOF_MAP_WINE` if needed.
- **Hidden staging dirs**: `sofvis.exe` fails to open files below a
  dot-prefixed directory. Use `work/compile`, not `work/.compile`.
- **Chrome + Node server**: Chrome must be spawned asynchronously while the
  Node HTTP server runs in the same process. The preview tool does this.
- **Chrome child processes**: output is redirected to
  `preview-chrome.log`; piping Chrome stdio can hang.
- **No PAK**: the viewer renders a checker; this is expected, not an error.
- **No gamedir**: `sofarghrad` prints `Couldn't load textures/...m8`; geometry
  still compiles but lighting may be flat/black.
