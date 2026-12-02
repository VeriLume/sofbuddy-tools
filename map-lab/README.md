# SoF Map Lab

A self-contained workspace for **AI agents building new Soldier of Fortune 1
CTF maps** at the quality and size of the community maps people still play.

The examples in [`examples/`](examples/) are the taste reference. The folder is
preloaded with the 116 maps from the entity editor's `size_A`–`size_G` CTF
playlists, imported from [`plowsof/sof1maps`](https://github.com/plowsof/sof1maps);
see [`examples/SOF1MAPS.md`](examples/SOF1MAPS.md). The reference docs describe
the verified toolchain and the CTF design rules distilled from the scene. The
tools turn a `.map` into a playable `.bsp`, warn about broken layouts, and
render headless previews so an agent can iterate without a human opening
Radiant. BSP-only examples can optionally be converted to editable `.map`
drafts for analysis.

> This folder is deliberately **not** a general modding SDK. It is an
> opinionated map-making loop: source → validate → compile → preview → review.

Paths in this README are relative to `map-lab/`; the shell commands are run
from the repository root.

## Start here

1. Read [`AGENTS.md`](AGENTS.md) (the agent contract).
2. Read [`reference/ctf-design.md`](reference/ctf-design.md) and the relevant
   example analyses in [`examples/analysis/`](examples/analysis/).
3. Pick a size: `tiny`, `small`, `medium`, `large`.
4. Copy a brief from [`templates/map-brief.md`](templates/map-brief.md) into
   `work/<map-name>/brief.md` and fill it in.
5. Start from [`templates/tiny-box-ctf.map`](templates/tiny-box-ctf.map) or
   [`templates/ctf-arena.map`](templates/ctf-arena.map), use
   [`templates/blueprint-example.json`](templates/blueprint-example.json) with
   [`tools/blueprint-map.mjs`](tools/blueprint-map.mjs), or generate a shell
   with [`tools/mapgen.mjs`](tools/mapgen.mjs).
6. Run the loop:

```bash
# from the repository root
node map-lab/tools/mapcheck.mjs map-lab/work/my-map/my-map.map
node map-lab/tools/compile-map.mjs --mode geometry map-lab/work/my-map/my-map.map
node map-lab/tools/preview-map.mjs map-lab/work/my-map/my-map.bsp
```

7. When the layout is good, do a full compile, playtest, fill in
   [`templates/map-review.md`](templates/map-review.md), and move the finished
   files to [`maps/`](maps/).

## Layout

```
map-lab/
  AGENTS.md              # hard rules and workflow for the AI agent
  README.md              # this file
  examples/              # curated reference maps: 116 sof1maps imports + additions
    tiny/ small/ medium/ large/
    analysis/            # one note per example, written by the agent
    CATALOG.json/.md     # generated metrics for every example
  reference/             # distilled, verified mapping knowledge
  templates/             # starter .map files and briefs/reviews
  tools/                 # validator, compiler, previewer, cataloguer, MCP
  work/                  # scratch; ignored by git
  maps/                  # finished maps and packages; tracked
```

## Requirements

- Node 20+ for the tools.
- Wine on Linux for the Windows SoF SDK tools. On Windows the tools run
  directly.
- .NET 8 SDK only for optional BSP decompilation.
- The compiler executables are already in this repository:
  `sof-sdk/Bin/sofbsp.exe`, `sofvis.exe`, `sofarghrad.exe`.
- A SoF game directory with `textures/` (and optionally a `.pak`) is needed
  for textured previews and final lighting. Without it the geometry still
  compiles and previews with checker textures.
- Chrome/Chromium for `preview-map.mjs` and `sof_map_preview` (headless).

Set `SOF_MAP_WINE` if `wine` is not on `PATH`, and `CHROME_BIN` if
Chrome/Chromium is not one of the usual names.

## Tools

| command | purpose |
|---|---|
| `node map-lab/tools/mapcheck.mjs <map>` | parse + CTF lint |
| `node map-lab/tools/compile-map.mjs [--mode geometry\|fast\|full] <map>` | compile |
| `node map-lab/tools/bspinfo.mjs <bsp>` | inspect compiled BSP |
| `node map-lab/tools/preview-map.mjs <bsp>` | headless screenshot |
| `node map-lab/tools/analyze-examples.mjs` | rebuild example catalog |
| `node map-lab/tools/decompile-bsp.mjs <bsp-or-directory...>` | recover SoF BSP v46 brush/entity data as `.map` drafts |
| `node map-lab/tools/distill-examples.mjs` | map DNA, floorplans, style bible and grouped-brush prefabs |
| `node map-lab/tools/blueprint-map.mjs <blueprint.json> --out <map.map>` | build sealed room-and-connection geometry |
| `node map-lab/tools/mapgen.mjs tiny-box\|arena` | regenerate starter maps |

See [`tools/README.md`](tools/README.md) for examples and exit codes.

## MCP server

The local MCP server gives an agent the whole loop as tools. Cursor is already
configured through [`.cursor/mcp.json`](../.cursor/mcp.json); other clients can
use:

```json
{
  "mcpServers": {
    "sof-map-lab": {
      "command": "node",
      "args": ["map-lab/tools/mcp/server.mjs"]
    }
  }
}
```

Tools: `sof_map_lab_status`, `sof_map_examples`, `sof_map_read`,
`sof_map_write`, `sof_map_validate`, `sof_map_compile`, `sof_map_bsp_info`,
`sof_map_preview`, `sof_map_catalog`, `sof_map_decompile`,
`sof_map_distill`, `sof_map_build_blueprint`, `sof_map_overview`,
`sof_map_list_entities`, `sof_map_get_entity`, `sof_map_add_entity`,
`sof_map_set_entity_properties`, `sof_map_delete_entity`,
`sof_map_add_brush_box`, `sof_map_delete_brush`,
`sof_map_translate_entity`, `sof_map_preview_svg`,
`sof_map_fgd_classes`, `sof_map_undo_last_edit`,
`sof_map_list_backups`, `sof_map_compile_ericw`, `sof_map_launch`.

The preview tool returns the screenshot as an MCP image, so a vision-capable
model can look at its own layout. See [`tools/mcp/README.md`](tools/mcp/README.md)
and the MCP recommendation table there (including when Blender MCP is useful
and when it is not).

## Adding examples

The folder is already populated from the curated `sof1maps` playlists. To add
more, keep one folder per map:

```
examples/small/iraq_small/
  iraq_small.map          # best: editable source
  iraq_small.bsp          # compiled, for preview/inspection
  entities.txt            # entity dump if source is unavailable
  screenshot.png          # optional
  notes.md                # why this map is a good reference
  SOURCE.txt              # author, source URL, license/permission note
```

The imported set is BSP-only because the upstream zips contain compiled maps,
not `.map` source. Add your own `.map` sources when you have them. To recover
brushes and entities from the SoF v46 BSPs for analysis:

```bash
npm run map:decompile -- --out map-lab/work/decompiled map-lab/examples
npm run map:distill -- --out map-lab/work/decompiled-intel map-lab/work/decompiled
```

The Fowler-derived decompiler is vendored under `tools/sof-bsp-decompiler/`
and requires the .NET 8 SDK (`SOF_MAP_DOTNET` can select its executable).
Decompiled files are recovered geometry, not original editor source: grouping,
brush intent and some compiler artifacts are lost, and recompilation may leak
or alter faces. Keep the BSP as the reference; inspect, lint and run
`sofbsp -leaktest` before treating a recovered `.map` as usable. Custom
textures/sounds from the map archives are not copied; use a SoF install or PAK
for a textured preview.

For a complete decompile → inspect/edit → recompile walkthrough, including
official-SDK and experimental ericw commands, logs, output paths and
limitations, see
[`tools/README.md#bsp-decompile-edit-recompile-round-trip`](tools/README.md#bsp-decompile-edit-recompile-round-trip).
The short version is:

```bash
npm run map:decompile -- --out map-lab/work/recovered map-lab/examples/small
npm run map:validate -- map-lab/work/recovered/<map>/<map>.map
npm run map:compile -- --mode geometry \
  map-lab/work/recovered/<map>/<map>.map
```

Use the Ericw export only for experiments; it converts UTF-8 MAP text to the
single-byte charset expected by SoF and reports unsupported characters.

Then run:

```bash
node map-lab/tools/analyze-examples.mjs
```

The catalog records team spawn counts, flag/base pairs, item/weapon budgets,
bounds, faces and warnings. The agent uses those metrics to choose a target
budget instead of guessing.

Read [`examples/README.md`](examples/README.md) for the full intake rules.

## Design goals

- **Same shape, not the same rooms.** Learn route structure, sightlines,
  timings, item placement, spawn safety and pacing from the examples. Do not
  copy geometry, textures or names.
- **Community map quality.** Aim for the `tiny`/`small`/`medium` maps listed in
  the scene notes, not a first box map. Every map needs a reason to move:
  height, cover, flank, weapon timing, flag route.
- **Different group sizes.** A 1v1/2v2 map is not a cut-down 5v5 map. Tiny maps
  are compact, readable and fast; large maps need rotation lanes and
  transport/height decisions.
- **Stock assets only** unless the user explicitly supplies a custom asset pack.
  The map must run with a stock SoF install.

## What "done" means

A finished entry in [`maps/`](maps/) has:

- `.map` source and compiled `.bsp`
- `brief.md` and `review.md`
- at least one 3D preview screenshot
- a clean `mapcheck` run (or documented warnings)
- a successful `bspinfo`
- a completed [`templates/map-review.md`](templates/map-review.md) covering
  spawn safety, flag routes, item balance, lighting, performance and playtest
- packaging notes (map name, size category, load command, dependencies)
