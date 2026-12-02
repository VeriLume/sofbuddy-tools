# SoF Map Lab MCP server

`server.mjs` is a dependency-free MCP stdio server. It exposes the map loop as
tools so an agent can go from brief to compiled preview without hand-writing
shell commands.

## Configure

This repository already wires the server into
[`../../.cursor/mcp.json`](../../.cursor/mcp.json). Other clients can use the
same block:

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

If the client starts servers from another directory, use an absolute path to
`map-lab/tools/mcp/server.mjs`.

Start manually:

```bash
node map-lab/tools/mcp/server.mjs
```

It speaks JSON-RPC on stdin/stdout and writes diagnostics to stderr.

## Tools

| tool | what it does |
|---|---|
| `sof_map_lab_status` | workspace, Wine, Chrome, compiler presence, example/work/map counts |
| `sof_map_examples` | example catalog, filtered by size category |
| `sof_map_read` | read `.map`/`.md`/`.json`/`.txt` under the repo |
| `sof_map_write` | write `.map`/`.md`/`.json`/`.txt` under `work/` or `maps/` |
| `sof_map_validate` | parse + CTF lint a `.map` |
| `sof_map_compile` | `sofbsp` → `sofvis` → `sofarghrad` |
| `sof_map_bsp_info` | compiled BSP stats and CTF counts |
| `sof_map_preview` | headless 3D/top/first-person PNG, returned as an MCP image |
| `sof_map_catalog` | rebuild `examples/CATALOG.json` + `CATALOG.md` |
| `sof_map_decompile` | recover SoF BSP v46 geometry to `.map` drafts under `work/` (.NET 8 required) |
| `sof_map_distill` | map DNA, elevation floorplans, texture/entity style bible and grouped-brush prefabs |
| `sof_map_build_blueprint` | deterministically build a sealed `.map` from rooms, doorways, entities and prefabs |
| `sof_map_overview` / `sof_map_list_entities` / `sof_map_get_entity` | inspect map bounds, entity brushes/textures, properties and `_tb_*` metadata |
| `sof_map_add_entity`, `sof_map_set_entity_properties`, `sof_map_delete_entity` | edit point/brush entity keys and entities |
| `sof_map_add_brush_box`, `sof_map_delete_brush`, `sof_map_translate_entity` | make backed-up brush/entity geometry edits |
| `sof_map_preview_svg` | render true brush-plane intersections in top/front/side orthographic SVG |
| `sof_map_fgd_classes` | parse FGD class declarations and inherited base properties |
| `sof_map_undo_last_edit` / `sof_map_list_backups` | inspect snapshots and undo edits |
| `sof_map_compile_ericw` | run the existing experimental ericw Q2 → SoF v46 pipeline and return diagnostics |
| `sof_map_launch` | install a compiled BSP and launch a configured engine without overwriting an existing game map |

Write access is intentionally limited to `map-lab/work/` and `map-lab/maps/`.
Examples and reference docs are read-only to agents.

Every map-edit tool snapshots the source under `map-lab/work/.mcp-backups/`
before writing. `sof_map_undo_last_edit` restores the latest unconsumed edit
snapshot; `sof_map_list_backups` lists edit and undo snapshots. Editor IDs
are `_tb_id` keys when present, otherwise the current `entity-N` index IDs.
Overwriting an existing `.map` through `sof_map_write` or
`sof_map_build_blueprint` also snapshots its previous contents; non-map writes
retain their existing behavior.

The orthographic SVG renderer intersects brush side half-spaces to recover
their vertices and face polygons; it does not treat the three points written
on each side as the brush bounds.

For FGD lookup, pass a repository-local `.fgd` path or set `SOF_MAP_FGD`.
Inherited properties are merged from each `base(...)` chain, with derived
definitions overriding duplicate property names.

For ericw builds, set `SOF_MAP_ERICW_BIN` to a directory containing `qbsp`,
`vis` and `light`. The tool also requires the SoF SDK (`SOF_MAP_SDK_BIN` can
override `sof-sdk/Bin`) and a SoF `Base` directory (`gameBaseDir` or
`SOF_GAME_BASE`). By default it runs official SoF visibility and lighting;
`lightOnly: true` retains EricW visibility, and `nofill: true` skips EricW's
leak-sealing check for diagnostic builds. `fitSofVisibility: true` may be used
with `lightOnly` to omit oversized PHS data, at the cost of sound-visibility
accuracy. SoF SDK limits are validated before output; the visibility fallback
does not repair oversized lighting data. The tool reports compiler errors,
grouped warnings and recovered leak-point coordinates. UTF-8 MAP text is
converted to SoF's single-byte text charset before compilation, preserving
legacy font glyphs; characters outside that charset are rejected rather than
silently corrupted. The exporter remains experimental; use the standard SoF
compiler for release maps until runtime validation.

`sof_map_launch` requires `SOF_GAME_MAPS_DIR` and `SOF_ENGINE`. On Linux,
Windows `.exe` engines also require `SOF_ENGINE_RUNNER` (commonly `wine`).
`SOF_ENGINE_ARGS` can contain a JSON array of extra engine arguments. Values
can also be passed per call. The tool refuses to overwrite an existing
`<map>.bsp` in the configured game maps directory, and returns an explicit
error when the engine is missing or exits before startup can be verified.
Each attempt writes combined engine stdout/stderr to a unique persistent log
under `map-lab/work/launch/`. The response includes the log path and a bounded
diagnostic tail; launch is reported successful only if the engine remains
alive through the one-second startup window. If it exits or cannot spawn
during that window, the tool returns an error with the captured diagnostics
and log path instead of reporting success.

## BSP decompile → recompile walkthrough

The MCP tools can run the complete experiment without editing the original
example BSP. Set up the optional tools first:

```bash
export SOF_MAP_DOTNET=/path/to/dotnet
export SOF_MAP_ERICW_BIN=/path/to/ericw-tools/bin
export SOF_MAP_SDK_BIN="$PWD/sof-sdk/Bin"
export SOF_MAP_WINE=wine
```

In the agent, call:

1. `sof_map_bsp_info` on `examples/small/example/example.bsp` to record the
   original BSP version, bounds, textures, and entity counts.
2. `sof_map_decompile` with
   `{ "paths": ["examples/small/example/example.bsp"], "outputDir": "work/recovered" }`.
   The single-file output is `work/recovered/example.map`; decompiling a
   directory preserves each path relative to that directory.
3. `sof_map_overview` and `sof_map_list_entities` on the recovered MAP. Use
   `sof_map_preview_svg` for top/front/side geometry views, then
   `sof_map_validate` before editing. `sof_map_distill` can additionally
   generate floorplans and map DNA.
4. Keep any edits in `work/`, using the edit tools so each operation has a
   snapshot. Compare with the original BSP preview; decompiled brushes are
   recovered geometry, not original editor source.
5. Recompile with the official tools as the baseline:
   `sof_map_compile` with
   `{ "path": "work/recovered/example.map", "mode": "geometry" }`, then use
   `mode: "fast"` for a lit build. Set `gamedir` to a SoF `Base` directory
   when texture assets are available.
6. To test the experimental path, call `sof_map_compile_ericw` with
   `{ "path": "work/recovered/example.map", "outPath": "work/roundtrip/example.bsp", "gameBaseDir": "/path/to/SoF/Base" }`.
   It runs the ericw Q2 pipeline, converts to SoF v46 and performs official
   SoF vis/light post-processing. It returns errors, grouped warnings and
   leak coordinates; inspect the full logs if a warning needs context.
7. Run `sof_map_bsp_info` and `sof_map_preview` on the output BSP. If a
   configured game is available, `sof_map_launch` installs it under
   `SOF_GAME_MAPS_DIR` and starts `SOF_ENGINE`. The tool refuses to overwrite
   an existing game map and returns startup diagnostics/log path.

The CLI equivalent, including exact environment variables, output paths and
limitations, is in the
[BSP round-trip guide](../README.md#bsp-decompile-edit-recompile-round-trip).
The ericw exporter is experimental, not a substitute for runtime testing.
UTF-8 MAP text is converted to SoF's single-byte text charset for compilation;
unsupported Unicode is reported instead of being silently mangled.

## Typical agent sequence

1. `sof_map_lab_status`
2. `sof_map_examples { "category": "small" }`
3. If references are BSP-only, `sof_map_decompile { "paths": ["examples"] }`
4. `sof_map_distill { "paths": ["work/decompiled"] }` to build map-intelligence assets
5. `sof_map_read { "path": "templates/blueprint-example.json" }`
6. `sof_map_write { "path": "work/my-map/blueprint.json", "content": "..." }`
7. `sof_map_build_blueprint { "blueprintPath": "work/my-map/blueprint.json", "outputPath": "work/my-map/my-map.map" }`
8. `sof_map_validate { "path": "work/my-map/my-map.map" }`
9. `sof_map_compile { "path": "work/my-map/my-map.map", "mode": "geometry" }`
10. `sof_map_preview { "path": "work/my-map/my-map.bsp", "view": "3d" }`
11. inspect the returned image, change the blueprint, rebuild and repeat
12. compile `fast`/`full`, run `bspinfo`, write `review.md`, move to `maps/`

Decompilation is optional and is for analysis or a starting draft only. BSP
compilation loses editor organization and can make reconstructed maps leak or
change faces; retain the compiled BSP as the visual/gameplay reference and
verify every recovered `.map` before use.

## MCP value ranking for this task

The custom server is the highest-value MCP because it encodes the SoF-specific
loop: parser, CTF lint, Wine compiler staging and viewer preview. Generic MCPs
are useful around it, not instead of it.

| MCP / capability | value | use |
|---|---:|---|
| **`sof-map-lab` (this server)** | **critical** | validate/compile/preview/catalog in one loop |
| **Filesystem** | high | read examples, write `.map`/notes outside the custom tools; broad repo work |
| **Shell / terminal** | high | run compile commands, inspect logs, use `wine`, `zip`, `git`; the custom server wraps the common path |
| **Chrome/Playwright/browser** | high | interactive viewer checks, console errors, multi-angle screenshots; `sof_map_preview` covers the simple screenshot |
| **Vision / image input** | high | look at previews and example screenshots; a model that cannot see its map is flying blind |
| **Git** | medium | branch per map, commit iterations, diff `.map` changes |
| **Blender MCP** | medium / optional | concept blockout, scale/ratio study, a rendered flythrough or mood board; see below |
| **Memory / notes** | optional | persist design decisions between sessions |
| **IDA SoF Buddy** | not for mapping | engine reverse-engineering; irrelevant to brush/entity authoring |

## Blender MCP: when it helps, when it doesn't

Blender is **not** a SoF BSP editor. There is no direct "Blender scene → SoF
`.map` brush" path in this lab. Do not promise one.

Use a Blender MCP when:

- you need a **concept blockout** or a rendered top-down/3D image to discuss
  route shape and scale before touching `.map`
- you want a **flythrough or mood render** for the map brief
- you need to inspect proportions of a real-world space (rooms, roofs,
  warehouses) and translate the numbers into SoF units
- you have a custom mesh workflow that exports to a supported model format

Do not use it when:

- the task is to produce the actual BSP — use `.map` + `sofbsp`
- you would have to manually retype Blender geometry into brushes; use
  `mapgen.mjs` or the templates instead
- it adds a second source of truth for the layout

If a Blender MCP is available, ask it for **reference images and measurements**,
not a "map export". Keep the `.map` authoritative.

## Other MCP suggestions

- **Filesystem** for broad repo navigation and docs; keep the custom server's
  write sandbox for map edits.
- **Shell** for long compiles and log inspection; the custom compile tool already
  stages correctly under `base/maps`.
- **Browser/Playwright** when you need console errors or a sequence of camera
  positions; the built-in preview is one screenshot per call.
- **Git** for per-map branches and review diffs, especially when an agent makes
  many small layout edits.
- **Vision** is not optional in practice. The preview tool returns an image; a
  text-only model should ask a human or a vision model to check it.

## Security and safety

- The server only writes under `map-lab/work/` and `map-lab/maps/`.
- It rejects paths outside the repository.
- It will not overwrite an existing file unless `overwrite: true`.
- Compile runs the bundled Windows SDK tools through Wine; it does not download
  or execute arbitrary binaries.
- Preview only serves the repository over localhost and only runs the detected
  Chrome/Chromium binary.
