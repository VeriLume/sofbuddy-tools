# Sources and confidence

This library is a distillation, not a copy of the original tutorials. The raw
material lives outside this repository:

## Local scene notes

`/home/dinda/storage/hive/Gaming/SoF/Mapping/`

Used for:

- `CTF Maps.md`, `TINY CTF MAPS.md` — categories, map names, scene taste
- `Compiling + Decompiling.md` — `sofbsp`/`sofvis`/`sofarghrad` flags, chop and
  lightmap limits, decompiler warnings. It identifies `sofbsp -chop` as the
  surface-cache face-splitting threshold (default 1900), separate from
  ArghRad's radiosity-patch `-chop` (default 64).
- `ArghRad 3.0.md` — sun/light/bmodel keys and command-line options
- `Lighting.md`, `Mapping Lights.md`, `Lighting Gourard Shading.md` — lightmap
  behavior and diagnostics. `Lighting.md` records the classic SoF density of
  one lightmap sample per 16 texture-space pixels.
- `CLIP TEXTURE.md`, `SKIP TEXTURE.md`, `NODRAW TEXTURE.md` — special surfaces
- `Fixing Spawn Camping.md` — spawn separation, air-spawn height, anti-camp
- `Constructing Bot Route Files.md` — waypoint rules
- `Entity List.md`, `spawn fields.md` — entity vocabulary and keys
- `Curved Surfaces.md` — the SoF curve situation (not native patches)
- `Map Dependency Parser _ Futuristic CRC based Downl.md` — packaging ideas
- `Missing Files _ _.md` — stock asset gaps and community resources
- `SOF BSP VERSION 46.md` — BSP version note

## Example material

`/home/dinda/storage/Hobbies/reverse-engineering/soldier-of-fortune/mapping/sof_mapping/`

- `test.map`, `dende.map`, `boxmax.map`, `house.map`, `tsr1.map` — real `.map`
  syntax, brush and entity examples
- `mapping/compile.bat`, `compileds.bat` — historical compile lines
- `map_dimension_limits.txt` — tested map size limits

`ent_files/` in this repository:

- 998 per-map entity dumps. The baseline metrics in
  [`ctf-scene-baseline.md`](ctf-scene-baseline.md) are derived from these.
- These are entity-only: no geometry. Use them for budgets, spawn/flag
  relationships and item counts, not for brush layout.

## SDK

`sof-sdk/Bin/entities.def` — the canonical QUAKED entity list and keys.
`sof-sdk/Source/Game` — game code for entity behavior (solid types, spawn
logic, damage, items). The map lab uses the headers and entity def; it does
not copy Raven code.

## ArghRad versions

- The SDK compiler identifies itself as ArghRad 2.02 in its `-help` output
  and in [`compile.log`](../work/compile/ctf-arena/compile.log); its switch
  list is saved in [`sofarghrad-2.02-help.txt`](../work/sofarghrad-2.02-help.txt).
- The local `ArghRad 3.0.md` note records Tim Wright's 3.00 test-build
  changelog. The preserved [ArghRad manual](https://www.bspquakeeditor.com/arghrad/introduction.html)
  and its [version history](https://www.bspquakeeditor.com/arghrad/history.html)
  mark when individual features were added. The [downloads page](https://www.bspquakeeditor.com/downloads.php)
  describes 3.0 as the latest test version.
- The SoF game header defines BSP version 46; the SDK's Quake II-format tools
  header defines version 38. This is why generic ArghRad 3.00 support is not
  assumed to mean SoF BSP support. No 3.00 binary was tested on a SoF BSP.
- `reference/lighting.md` summarizes the potential lighting benefits and the
  compatibility limit; it distinguishes documented feature differences from
  locally verified SoF behavior.

## EricW compiler comparison

The vendored `map-lab/tools/ericw-tools/upstream/` snapshot is pinned to
ericw-tools `2.0.0-alpha11` (`c243aa3`). The generic `qbsp` subdivision
default (240), its Q2-target override (496), face subdivision, and texture
scale conversion are documented in its
`qbsp/qbsp.cc`, `qbsp/faces.cc`, and `common/mapfile.cc`; `qbsp/tjunc.cc`
records the minimum-weight triangulation stage. The comparison in
[`compile.md`](compile.md#why-the-ctf-arena-face-counts-differ) was reproduced from
the same `ctf-arena.map` with the pinned build and the SDK binaries. The
compile logs and BSPs are retained under `map-lab/work/` for inspection.
The EricW light source defines `LMSCALE_DEFAULT=16` in
`include/common/bsputils.hh`; this is the lightmap sample scale, distinct from
the Q2 `qbsp` face-subdivision threshold of 496.

## `-scale` option meaning

The SDK ArghRad 2.02 `-help` output lists `-scale` but does not document its
meaning or default. The inherited Quake II `qrad3` source parses this option
as the global `lightscale` value, not as lightmap density; the source is
[available in id Software's Quake II tools](https://github.com/id-Software/Quake-2-Tools/blob/master/bsp/qrad3/qrad3.c).
The stock SoF build does not expose its source here, so this attribution is
based on the shared Qrad lineage and the SoF compile notes' example commands.

## OpenMerc

`/home/dinda/storage/Hobbies/reverse-engineering/soldier-of-fortune/decompilation/openmerc/`

Useful for engine/renderer behavior and clean-room specs, especially BSP v46
and entity/network semantics. It is not a mapping editor or a map compiler.
The map lab does not copy OpenMerc code or assets.

## Verified vs unverified

Verified locally:

- the `.map` grammar accepted by `sofbsp`
- brush plane point order for box brushes (`mapgen.mjs` produces compiling
  brushes; swapping the second/third point breaks them)
- Wine behavior: `sofbsp`/`sofvis`/`sofarghrad` run; hidden staging directories
  break `sofvis`; `.bsp` must be in a `base/maps` path
- contents tokens such as `65536` (playerclip) and `134217728` (detail), and
  the `0 128 0` nodraw side pattern from real maps
- `mapcheck`/`bspinfo`/preview loop on generated CTF templates

Unverified / taste-dependent:

- exact per-map brush geometry and design intent of examples (the entity dumps
  do not contain geometry)
- whether every `light_generic_*` key behaves identically in every build
- exact bot command names across all bot/server forks
- server-specific map-list formats
- any custom asset pack licensing

When a fact is unverified, the map lab docs say so. Do not promote a guess to
a rule.
