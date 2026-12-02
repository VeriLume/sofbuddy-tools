# Compile pipeline

The map lab uses the original Raven/Sof SDK tools from `sof-sdk/Bin/`:

```text
map source -> sofbsp -> sofvis -> sofarghrad -> .bsp
```

On Linux they run under Wine. The map lab's compiler stages the map under
`map-lab/work/compile/<name>/base/maps/` because `sofbsp` derives the game
directory from the path and needs a `base` segment. It also avoids a
**dot-prefixed staging directory**: the 2000-era vis tool fails to open files
below one (verified with `sofvis.exe` under Wine). This is why the staging path
is `work/compile`, not `work/.compile`.

## What EricW changes compared with the SDK

EricW-tools is not just a faster build of the same compiler. It uses different
BSP, visibility, and lighting programs. That can change the compiled map, but
which changes survive depends on the adapter mode:

| Route | EricW results kept in the final SoF BSP | What that means |
|---|---|---|
| Official SDK | None | SoF `sofbsp`, `sofvis`, and `sofarghrad` build SoF v46 directly. This is the verified release route. |
| EricW, no SoF post-process | EricW geometry, visibility, and light data | Uses all three EricW stages, but the converted BSP lacks SoF-only `LIGHTS` and region data and has not been validated in the game. |
| `--sof-light-only` | EricW geometry and visibility | SoF `sofarghrad` replaces EricW light data. The EricW visibility tree remains. |
| `--sof-postprocess` | EricW geometry only | SoF `sofvis` replaces EricW visibility and SoF `sofarghrad` replaces EricW light data. |

The adapter runs EricW in Quake II `IBSP:38` mode, converts core BSP records
to SoF v46, and fixes the upstream arguments to `qbsp -q2bsp -notex`,
`vis -fast`, and `light -quiet`. On Linux those stages run natively; optional
SoF post-processing still uses Wine. The adapter does not expose arbitrary
EricW flags. See the [adapter options and direct-tool route](../tools/README.md#adapter-options).

The benefits beyond elapsed time are specific, not automatic quality gains:

- **Different BSP geometry and topology.** EricW uses its own CSG, face merge,
  texture-projection subdivision, and minimum-weight triangulation passes.
  These can produce materially different face, edge, leaf, cluster, and portal
  counts from `sofbsp`. Those changes remain in every adapter mode because the
  converter keeps EricW's geometry. They can affect BSP size and later lighting
  work; more faces do not mean better geometry or lighting.
- **A different visibility result.** EricW `vis -fast` builds its own
  visibility data. It survives with no post-process or `--sof-light-only`, but
  `--sof-postprocess` replaces it with SoF `sofvis -fast`.
- **More lighting controls in upstream EricW.** The pinned light tool documents
  features such as dirtmapping (ambient-occlusion shadows in corners), sunlight
  penumbra, and switchable shadows. They are relevant only when EricW light
  data is retained; the adapter's `light -quiet` invocation is fixed, and its
  SoF post-process modes replace EricW lighting with `sofarghrad`. In addition,
  the converted direct-light output has not been checked in the SoF runtime.
- **Native Linux tools and measured time saving.** On the one local map
  benchmark below, the adapter with SoF post-processing took about 20% less
  time. This is the only measured benefit so far. It is not a like-for-like
  benchmark of equivalent BSPs: the toolchains produce different geometry and
  visibility, and the adapter's route includes extra EricW VIS/light stages
  before SoF recomputes those two outputs.

The pinned upstream project describes its wider Quake use cases in the
[vendored README](../tools/ericw-tools/upstream/README.md). Those features
should not be read as SoF-validated improvements.

In three local fast-build trials of `ctf-arena.map` (10,986 bytes), the EricW
route with SoF post-processing took a median 22.79 s; the official SDK route
took 28.54 s. That is about 20% less elapsed time for this map and machine,
not a general performance guarantee. The resulting BSPs differed (624 faces
for EricW versus 128 for the SDK build), so the timing does not establish
equivalent geometry or visual quality.

### Why the ctf-arena face counts differ

Both builds used the same 15-brush, 90-side, 42-entity MAP. Their final SoF
v46 files have the same bounds, 3 textures, 1 model, and entity counts, but
the BSP surface and visibility trees differ:

| Output stat | SoF SDK | EricW adapter with SoF post-processing |
|---|---:|---:|
| Faces | 128 | 624 |
| Vertices | 159 | 700 |
| Edges | 285 | 1,323 |
| Visibility clusters | 56 | 25 |
| Visibility portals | 156 | 52 |
| Final BSP size | 299,756 bytes | 371,104 bytes |

The face-count gap is mainly lightmap subdivision, not extra source geometry.
The SoF `sofbsp` log reports 144 faces made, 16 merged, 0 subdivided, and 0
faces added by its T-junction pass: 128 final faces. EricW's Q2 `qbsp` reports
110 made, 40 merged, and 493 subdivisions (563 after subdivision); its
minimum-weight triangulation pass then creates 61 more, for 624. Running that
same EricW build with `-subdivide 0` yields 84 faces. So subdivision adds 540
faces to EricW's result (493 direct splits plus 47 more from triangulation);
without it, EricW's compiler-specific partitioning and merging produce 44
fewer faces than the SDK. The adapter's Q2-to-SoF converter copies faces
one-for-one, and SoF vis/light post-processing leaves the count at 624.

The cause is EricW's Q2 target default: unless overridden, `qbsp -q2bsp` sets
the face-subdivision threshold to 496 texture-coordinate units (commonly
called texture luxels in the tool's help). Its face builder splits surfaces
whose texture-projected extent exceeds that threshold. In this MAP,
the large floor and ceiling are 1,600 by 1,088 units and use texture scale
0.5; EricW divides texture vectors by the scale, so those projections are
3,200 by 2,176 luxels and get split repeatedly. The pinned source shows the
[Q2 default](../tools/ericw-tools/upstream/qbsp/qbsp.cc#L769-L771),
[subdivision logic](../tools/ericw-tools/upstream/qbsp/faces.cc#L601-L685), and
[texture-scale conversion](../tools/ericw-tools/upstream/common/mapfile.cc#L254-L258).
Face count is therefore a compiler/topology metric here, not a measure of how
much geometry the MAP contains or a quality score. The different visibility
cluster/portal counts also mean the two compilers built different visibility
partitions.

### Lightmap luxels are a separate setting

The 624 EricW faces are **not** caused by denser lightmap sampling. These
numbers refer to different stages and different controls. The controls are
similar in direction: both EricW `-subdivide` and SoF `sofbsp -chop` are
face-size thresholds, so lowering the value within the same compiler generally
causes more splits. EricW's generic default is 240, but its Q2 target changes
that to 496; 496 is the effective default for this adapter. SoF's notes also
say higher `-chop` makes fewer, larger faces. The two tools do not define or
apply their thresholds identically, so 496 versus 1900 is not a direct ratio
of face size or resulting face count.

| Setting | Tool and default | What it controls |
|---|---|---|
| `qbsp -subdivide` | EricW generic default: **240** ([source](../tools/ericw-tools/upstream/qbsp/qbsp.cc#L465-L466)); Q2 target overrides it to **496 texture luxels** ([source](../tools/ericw-tools/upstream/qbsp/qbsp.cc#L769-L771)) | Maximum projected face extent before EricW splits a face. The adapter selects the Q2 target, so 496 is its effective default. It is a geometry-stage threshold, not the distance between lightmap samples. |
| `sofbsp -chop` | SoF BSP compiler: **1900** per the [local SoF compile notes](sources.md#local-scene-notes) | SoF's face-size threshold for surface-cache subdivision. Within `sofbsp`, lower values make more, smaller faces. Its implementation/measurement is not calibrated to EricW's luxel threshold. The SDK log for this MAP reports zero faces subdivided. |
| Lightmap scale / luxel pitch | Classic SoF lightmaps: **16 texture-space pixels per sample** by default ([local lighting notes](sources.md#local-scene-notes)). EricW light also defaults to scale **16** ([`LMSCALE_DEFAULT`](../tools/ericw-tools/upstream/include/common/bsputils.hh#L150)). | Spacing of samples across a face's lightmap. Matching defaults here do not make the BSP subdivision rules match. The SDK's `-help` lists `-scale` but does not define it; inherited Qrad behavior uses it as a light-brightness multiplier, not luxel spacing. |
| `sofarghrad -chop` | Stock ArghRad 2.02: **64** by default ([local compile notes](sources.md#local-scene-notes)) | Radiosity patch size used while calculating bounced/direct lighting; smaller patches cost more time and memory. This is not texture-luxel spacing and does not subdivide BSP faces. `-choplight`, `-chopcurve`, `-chopsky`, and `-chopwarp` are related patch-size controls. |
| Adapter's SoF lighting flags | Fast post-process explicitly passes `-chop 512 -choplight 512 -chopcurve 512 -chopsky 256 -chopwarp 512` | These override ArghRad's patch defaults for this iteration route. They do not change the EricW `qbsp` threshold or lightmap sample pitch. |

In short: the documented classic SoF default and EricW's source default are
both one lightmap sample per 16 texture-space pixels;
EricW's Q2 `qbsp` separately chops projected faces at 496, while SoF's BSP
compiler has its own `-chop` behavior. ArghRad's `-chop 64` is a fourth,
lighting-patch control. See [lighting notes](lighting.md#lightmaps-and-performance)
for the distinction between luxels, patches, `-scale`, and `-lightmip`.

Treat EricW as an experimental option for iteration and compiler experiments.
Its SoF v46 output has not been validated in the game runtime, and the exporter
does not generate SoF `REGIONFACES` or `REGIONS`; without SoF post-processing it
also lacks SoF `LIGHTS` data. Use the official SDK pipeline for release maps.
The [EricW adapter guide](../tools/README.md#experimental-ericw-tools-sof-bsp-export)
has build instructions, the benchmark commands, option limits, and other
format constraints.

## Quick commands

```bash
# layout check only (fastest; no vis/light)
node map-lab/tools/compile-map.mjs --mode geometry <map>

# normal iteration (fast vis + fast light)
node map-lab/tools/compile-map.mjs --mode fast <map>

# final lighting (slower)
node map-lab/tools/compile-map.mjs --mode full <map>

# texture/light lookup from a SoF install
node map-lab/tools/compile-map.mjs --gamedir /path/to/SoF/Base <map>
```

On Windows no Wine is needed. On Linux set `SOF_MAP_WINE` if `wine` is not on
`PATH`.

## What the modes do

| mode | commands | use |
|---|---|---|
| `geometry` | `sofbsp -leaktest -v` | fast layout iteration, no vis/light |
| `fast` | `sofbsp`, `sofvis -fast`, `sofarghrad` fast flags | normal preview loop |
| `full` | `sofbsp`, `sofvis`, `sofarghrad -extra -bounce 64` | final lighting |

The build results are copied to `map-lab/work/<name>/` by default. A source
already under `map-lab/maps/` keeps its build next to the source, and `--out`
overrides both:

- `<name>.bsp` — the playable map
- `<name>.prt` — vis portals (not shipped)
- `<name>.pts` — leak point file if a leak was found
- `<name>.lit` — external light data if produced

Compiler logs are in `map-lab/work/compile/<name>/compile.log`.

## `sofbsp`

```text
sofbsp.exe [-?|help] [-threads #] [-glview] [-v] [-noweld] [-nocsg]
 [-noshare] [-notjunc] [-nowater] [-noopt] [-noprune] [-nofill] [-nomerge]
 [-nosubdiv] [-nodetail] [-fulldetail] [-onlyents] [-micro #f] [-leaktest]
 [-verboseentities] [-chop #f] [-block # #] [-blocks # # # #] [-tmpout]
 filename.map
```

- `-leaktest` is always used by the map lab. A leak means `sofvis` cannot do
  meaningful visibility and the map is not shippable.
- `-v` prints brush/face/node counts. Use it to compare iterations.
- `-nocsg` / `-nosubdiv` can cause `Surface too large to map`; do not use them
  as a workaround.
- `-chop` defaults to 1900 in `sofbsp`; the practical max before the engine
  lighting path breaks is around **2033**. Higher values are not a quality
  win. See the original scene notes in
  `/home/dinda/storage/hive/Gaming/SoF/Mapping/Compiling + Decompiling.md`.
- `-onlyents` is useful for moving entities without rebuilding geometry.

## `sofvis`

```text
vis [-threads #] [-distcull x] [-fast] [-nosort] [-tmpin|out] [-v] bspfile
```

- `-fast` is for iteration; final builds should use full vis.
- `-distcull` can be used for huge maps, but test what disappears.
- A missing `.prt` means `sofbsp` failed or was run with `-noprune`/broken
  geometry.

## `sofarghrad`

The SDK binary identifies itself as ArghRad 2.02. The later ArghRad 3.00
features and the SoF BSP compatibility caveat are documented in
[`lighting.md`](lighting.md#arghrad-202-vs-300).

The scene compile scripts use variants of:

```bash
sofarghrad -gamedir <base> -extra -bounce 64 -chop 32 -chopsky 256 map.bsp
```

The map lab fast mode uses:

```bash
sofarghrad -lightmip 2 -chop 512 -choplight 512 -chopcurve 512 \
  -chopsky 256 -chopwarp 512 -gamedir . map.bsp
```

The full mode uses:

```bash
sofarghrad -extra -bounce 64 -chop 32 -chopsky 256 -gamedir <base> map.bsp
```

Important options:

| option | effect |
|---|---|
| `-gamedir <path>` | where to find `textures/`/paks; without it you get `.m8` missing texture warnings and flat lighting |
| `-lightmip <n>` | shrink lightmaps; use when hitting lightmap limits |
| `-chop`, `-choplight`, `-chopcurve`, `-chopsky`, `-chopwarp` | patch sizes; higher = faster/lower quality |
| `-extra` | extra quality, slower |
| `-bounce <n>` | bounced light samples/quality |
| `-scale <n>` | multiply light brightness; does not change face size or luxel spacing |
| `-ambienta <n>` | ambient light fallback; `255` is a fullbright map |
| `-update` | ArghRad 3.00+ only: apply supported post-processing to existing lightmaps without a full light trace; not supported by the SDK's 2.02 binary |

`-gamedir .` is the documented fix for colored lighting and `.m8` missing
texture warnings when the current directory is the game dir. The map lab
passes a proper `--gamedir` when provided.

## Verified error catalog

### `SetQdirFromPath: no 'base' in ...`

`sofbsp` could not find a `base` directory in the map's path. Stage the source
under `.../base/maps/` (the map lab does this) or run from a game tree.

### `BRUSH- No visible sides on brush` and a crash

The plane point order is wrong, or the brush has a degenerate side. Swap the
second and third point of each side. Use `mapgen.mjs` for box brushes. If one
brush is bad, the compiler can crash after printing many block lines.

### `leak` / `.pts` file

The world is not sealed. Find the point file, trace the leak, and close it with
solid brushes. `clip` does not seal. `nodraw` does seal. Check ceilings, floor
edges, doors and brush-entity gaps.

### `Couldn't load textures/<set>/<name>.m8`

`sofarghrad` has no game directory with textures. Pass `--gamedir` pointing at
the SoF `Base` directory (the one containing `textures/` and `pak0.pak`). This
is a warning in the fast loop but a final-build blocker if you need correct
lighting.

### `MAX_PATCHES`

Too many light patches. Increase `-chop`/`-choplight` values, reduce surface
count or use detail brushes and `nodraw` on hidden surfaces.

### `MAX_MAP_LIGHTING` / `LM_LoadBlock` / `LM_UploadBlock` / `MAX_LIGHTMAPS`

Too much lightmap data. Increase `-lightmip` (1–16), increase `-chop`, reduce
surface count, or split/simplify the map. The scene notes found `-chop 2033`
was the practical `sofbsp` maximum and that `-lightmip` is often the real fix.

### `Surface too large to map`

A face exceeds the lightmap/surface limit. Do not use `-nocsg`/`-nosubdiv` as
a workaround. Split the brush or increase `-chop` within the safe range.

### `HashVec point outside valid range`

Often a very thin brush or texture/UV problem. Fix the geometry instead of
changing compiler flags.

### Vis time explodes

Too many portals/leaves or a non-sealed/over-detailed map. Use detail brushes,
`nodraw` on hidden faces, `func_areaportal` for large separations, and full
vis only on the final pass.

## Map size notes

From the scene notes:

- `3400 x 3400 x 3528` worked.
- `3400 x 3400 x 3536` did not.
- Treat ±4096 on X/Y as a warning boundary.
- The map lab linter warns above these values but cannot guarantee a build.

## Final build checklist

- clean `mapcheck` (no errors; warnings reviewed)
- `sofbsp -leaktest` passes
- full `sofvis`
- `sofarghrad` with `--gamedir`, correct textures, no fatal warnings
- `.bsp` loaded in the viewer (textured preview if a pak is available)
- `bspinfo` face/texture counts reasonable
- playtested in SoF, not just previewed
