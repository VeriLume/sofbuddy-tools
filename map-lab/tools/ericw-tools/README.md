# ericw-tools integration

The `upstream/` directory is the unmodified `ericwa/ericw-tools` release
`2.0.0-alpha11`, commit `c243aa348c9e5a1838bb69cf6c3ff20bebd94a8a`, including
its GPL license and pinned source submodules (fmt `407c905e`, jsoncpp
`89e2973c`, nanobench `26a9c089`, pareto `47f491ee`). Local integration code
lives outside that snapshot.

The map-lab exporter runs upstream `qbsp`, `vis`, and `light` in Quake II
`IBSP:38` mode, then converts the resulting file to the SoF `IBSP:46` header
and core record layouts. It expands face records to 44 bytes, leaf records to
32 bytes, recomputes face texture extents, and validates all 22 lump ranges,
core record strides, and SoF's `MAX_MAP_VISIBILITY` and `MAX_MAP_LIGHTING`
limits. `--nofill` passes EricW's `-nofill` to `qbsp` for MAPs whose native SoF
fill behavior produces a leak in EricW; this skips the leak-sealing check and
should be used only after inspecting the geometry. The adapter's supported
options and defaults are listed in the
[map-lab tool guide](../README.md#adapter-options).

For oversized Q2 visibility data, `--fit-sof-visibility` is an explicit,
lossy fallback: it drops PHS data and points each PHS row at its PVS row to
fit SoF's 1.5 MiB visibility limit. This can reduce sound propagation
accuracy. `--sof-light-only` runs official SoF lighting but keeps EricW's
visibility, avoiding a SoF `sofvis` pass that may overflow on complex maps.
The SoF SDK also limits `LIGHTING` to 2 MiB; an oversized lightmap lump cannot
be repaired by the visibility fallback and is rejected before output. These
options are intended for diagnostics and are not a substitute for testing the
resulting map.

This is an experimental structural export, not yet game-validated. A sample
export was accepted and rewritten by the official SoF `sofvis` and
`sofarghrad` tools, but has not been loaded in the game. Without
`--sof-postprocess` or `--sof-light-only`, SoF-specific `LIGHTS` data is not
generated, and face lightmap atlas coordinates are initialized to zero. The
exporter does not currently synthesize `REGIONFACES` or `REGIONS`. Use the
official SoF SDK compiler pipeline for release maps until runtime testing
confirms the export.

The upstream build needs CMake, TBB, and Embree 4. See
`map-lab/tools/README.md` for build and invocation instructions. Each
executable supports `-help`, `-h`, and `-?` to list its options; `-rst` prints
reStructuredText documentation. For example, run `qbsp -help`, `vis -help`,
or `light -help` from the installed `bin` directory to see the options for
that build.

## Run the SoF adapter

The vendored upstream binaries do not write SoF BSPs directly. Use the
repository wrapper, which invokes `qbsp`, `vis`, and `light` in Q2 mode,
converts the BSP layout, and optionally runs the official SoF post-process:

```bash
export SOF_MAP_ERICW_BIN="$PWD/map-lab/work/ericw-bin"
export SOF_MAP_SDK_BIN="$PWD/sof-sdk/Bin"
export SOF_MAP_WINE=wine

npm run map:compile-ericw-sof -- \
  --bin-dir "$SOF_MAP_ERICW_BIN" \
  --sof-bin-dir "$SOF_MAP_SDK_BIN" \
  --gamedir "$HOME/.wine/drive_c/users/$USER/Soldier of Fortune/Base" \
  --sof-postprocess \
  --out map-lab/work/ericw-sof/example.bsp \
  map-lab/work/example.map

npm run map:bspinfo -- map-lab/work/ericw-sof/example.bsp
npm run map:preview -- map-lab/work/ericw-sof/example.bsp
```

For maps that fail EricW's seal/fill check or exceed SoF's visibility limit,
an opt-in diagnostic route is:

```bash
npm run map:compile-ericw-sof -- \
  --bin-dir "$SOF_MAP_ERICW_BIN" \
  --sof-bin-dir "$SOF_MAP_SDK_BIN" \
  --gamedir "$HOME/.wine/drive_c/users/$USER/Soldier of Fortune/Base" \
  --nofill --fit-sof-visibility --sof-light-only \
  --out map-lab/work/ericw-sof/diagnostic.bsp \
  map-lab/work/example.map
```

`--fit-sof-visibility` cannot be combined with `--sof-postprocess`, because
that mode recomputes visibility and may hit the same SoF vis limit again.

For BSP-only input, first create a MAP draft with
[`map:decompile`](../README.md#bsp-decompile-edit-recompile-round-trip), then
validate and inspect it before compiling. The wrapper converts UTF-8 MAP text
to SoF's single-byte text charset, so legacy custom-font glyphs survive the
round trip; unsupported Unicode is an explicit error. Intermediate BSPs and
compiler logs are retained under `map-lab/work/ericw-sof/`. See the full
[decompile/recompile walkthrough](../README.md#bsp-decompile-edit-recompile-round-trip)
for the official-SDK comparison path and limitations.
