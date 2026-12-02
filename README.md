# SoF Buddy Tools

Browser-based tools for **Soldier of Fortune 1**: edit BSP entities, inspect
server-demo recordings, and build maps with an AI-ready mapping workflow.

![3D replay viewer](public/replay/screenshot-3d.png)

## Tools

### BSP Entity Editor

Browse SoF maps, inspect and move entity markers in 3D, edit key/value pairs
and spawnflags, and export entity text. The editor runs at the app's home page.
See the [human guide](HUMANS.md) for a visual overview and architecture notes.

### `.sbd` Replay Viewer

Play back SoF server-side demos in top-down, flat first-person, or textured 3D
views. Drop in a recording and its BSP; load a game PAK for textures and sky.
The viewer is also available at `/replay/`.

**Details:** [Replay Viewer README](public/replay/README.md)

### SoF Map Lab

An AI-oriented workspace for making SoF maps: curated examples and design
references, MAP validation, BSP compilation and inspection, headless previews,
decompilation drafts, and deterministic blueprint-to-MAP generation.

**Start here:** [Map Lab README](map-lab/README.md) ·
[agent workflow](map-lab/AGENTS.md) ·
[example maps](map-lab/examples/README.md) ·
[mapping references](map-lab/reference/README.md)

#### Map validation, compilation, and previews

The command-line tools lint `.map` files, run the official SoF compiler tools,
inspect BSPs, and render previews. They also include map cataloguing and
starter-map generation.

**Details:** [Map Lab tools README](map-lab/tools/README.md)

#### BSP decompiler and map distillation

Recover SoF BSP v46 brush and entity data into editable analysis drafts, then
extract floorplans, map metrics, a style bible, and grouped-brush prefabs.
Decompiled MAPs are drafts, not original editor sources.

**Details:** [Map Lab README](map-lab/README.md#adding-examples) ·
[BSP decompile → edit → recompile walkthrough](map-lab/tools/README.md#bsp-decompile-edit-recompile-round-trip)

#### Experimental ericw-tools SoF BSP exporter

An opt-in pipeline that adapts ericw-tools' Quake II output to SoF BSP v46 and
can post-process it with the official SoF visibility and lighting tools. It is
experimental and has not been validated in the game runtime.

On `ctf-arena.map`, three local fast-build trials measured a 22.79 s EricW
median versus 28.54 s with the official SoF pipeline (about 20% less wall
time). The outputs differ in geometry detail, so this is a timing comparison,
not a quality-equivalence claim.

**Details:** [Export, options, and local speed comparison](map-lab/tools/README.md#experimental-ericw-tools-sof-bsp-export) ·
[Vendored source and SoF adapter guide](map-lab/tools/ericw-tools/README.md)
(including wrapper options and how to list upstream EricW options)

#### Map Lab MCP server

Expose map validation, compilation, BSP inspection, previewing, decompilation,
and blueprint generation as tools for MCP-compatible agents.

**Details:** [Map Lab MCP README](map-lab/tools/mcp/README.md)

## Quick start

Node.js 20+ is required. Install dependencies, then run the Vite app:

```bash
npm install
npm run dev
```

Open the URL printed by Vite (usually `http://localhost:5173/`). The entity
editor is at `/`; the replay viewer is at `/replay/`.

## Build, test, and deploy

```bash
npm run build
npm test                 # replay viewer and shared format tests
npm run test:map         # map-lab tests
```

The build produces static files in `dist/`, suitable for GitHub Pages,
Netlify, Vercel, Cloudflare Pages, or another static host. No backend is
required for normal editor and viewer use. Live entity-profile file writes are
available only through the local Vite development server; static deployments
export profile data as downloads instead.

For replay test details, see the
[replay test README](tools/tests/svdemo_viewer/README.md).

## Related project

The `.sbd` recorder runs in
[`d3nd3/sof_buddy-server`](https://github.com/d3nd3/sof_buddy-server). This
repository contains the browser-side viewer and parser.
