# Agent contract — SoF Map Lab

You are building **Soldier of Fortune 1 CTF maps** for the community. The bar
is "a map people would keep in the rotation", not "a valid BSP".

All commands below run from the **repository root**; map paths start with `map-lab/`.

Read this file before touching anything. Then read:

1. [`reference/ctf-design.md`](reference/ctf-design.md)
2. [`reference/map-format.md`](reference/map-format.md)
3. [`reference/compile.md`](reference/compile.md)
4. [`examples/CATALOG.md`](examples/CATALOG.md) and the matching
   `examples/analysis/*.md` cards
5. [`reference/testing.md`](reference/testing.md)

## Non-negotiables

- **Stock game assets only.** Do not invent texture names, models or sounds.
  Use names that exist in a stock SoF install or in `sof-sdk/Bin/entities.def`.
  Do not copy examples' geometry, art or names.
- **CTF first.** Every layout needs one flag and one matching base per team,
  team spawns, two viable routes out of each base, and a readable flag room.
- **No spawn camping.** Spawns are separated, have cover and multiple exits,
  and are not visible from the enemy flag approach.
- **No leaks.** The world must be sealed. `sofbsp -leaktest` must pass.
- **Validate before compiling.** Fix parser/lint errors first; compiler errors
  are slower and less specific.
- **Preview every layout change.** Use `preview-map.mjs` or
  `sof_map_preview`. If you have a vision tool, look at the image; do not
  assume the geometry matches the numbers.
- **Stay inside `map-lab/`.** Scratch work in `map-lab/work/`, finished work in
  `map-lab/maps/`, never edit `examples/` or `reference/` unless the task is to
  maintain the lab itself.
- **One source of truth.** Keep the `.map` text as the editable source. Do not
  decompile a BSP and pretend it is clean source.
- **Ask before guessing on assets.** If textures or `gamedir` are missing and
  the task requires a final textured build, stop and ask the user.

## The default loop

Use this order. Do not skip the cheap steps.

### 1. Brief

Create `map-lab/work/<map-name>/brief.md` from
[`templates/map-brief.md`](templates/map-brief.md). Pick one size:

- `tiny` — 1v1 / 2v2 / 3v3
- `small` — 3v3 / 4v4
- `medium` — 4v4 / 5v5
- `large` — 5v5 / 6v6

State the route plan, flag rooms, spawn plan, item budget and target match
length. Vague briefs produce vague maps.

### 2. Reference study

Choose **two or three** examples from `examples/CATALOG.md` in the target
category. Read their `.map` if available and their entity dump. Most imported
`sof1maps` examples are BSP-only (`examples/SOF1MAPS.md`), so use
`map-lab/tools/bspinfo.mjs` and the `entities.txt` dump. If geometry analysis
is useful, optionally recover drafts with
`npm run map:decompile -- --out map-lab/work/decompiled map-lab/examples`;
these are not original source maps and may not round-trip leak-free. Write one
`examples/analysis/<name>.md` card only if it does not exist, using
[`templates/example-analysis.md`](templates/example-analysis.md). Extract:

- spawn count and placement pattern
- flag/base relationship
- number and placement of weapons, armor, health and ammo
- main / flank / risky routes
- sightlines, height changes and cover rhythm
- why the map works (or fails)

Do not copy rooms. Copy the *reasoning*.

For a deliberate BSP → MAP → BSP experiment, follow the
[round-trip walkthrough](tools/README.md#bsp-decompile-edit-recompile-round-trip)
before compiling a recovered draft. It documents both the official SDK
baseline and the experimental ericw adapter.

### 3. Layout

Start from `map-lab/templates/tiny-box-ctf.map` or `map-lab/templates/ctf-arena.map`,
use `map-lab/templates/blueprint-example.json` with `blueprint-map.mjs`, or use
`map-lab/tools/mapgen.mjs`. Build the sealed shell first, then the route skeleton:

1. floor plan and outer walls
2. two bases, flag rooms, spawn exits
3. mid and flank routes
4. height change and cover
5. entity placement
6. detail and lighting last

Keep the first compile boring: stock textures, simple additive boxes, no
movers. Get the flow working before detail.

### 4. Validate

```bash
node map-lab/tools/mapcheck.mjs map-lab/work/<map-name>/<map-name>.map
```

The linter checks geometry syntax, worldspawn, CTF entities, flag/base
pairing, spawn separation, bounds, lights and unknown classnames. Fix errors.
Treat warnings as design feedback, not noise.

### 5. Compile

```bash
# fast layout loop
node map-lab/tools/compile-map.mjs --mode geometry map-lab/work/<map-name>/<map-name>.map

# lit preview
node map-lab/tools/compile-map.mjs --mode fast map-lab/work/<map-name>/<map-name>.map
```

Use `--gamedir <sof-base>` when stock textures are available. `full` is for
the final lighting pass, not for every iteration.

### 6. Preview

```bash
node map-lab/tools/preview-map.mjs map-lab/work/<map-name>/<map-name>.bsp
node map-lab/tools/preview-map.mjs --view top map-lab/work/<map-name>/<map-name>.bsp
node map-lab/tools/preview-map.mjs --pak <pak> --cam 0,-600,80,90,-4 <map>.bsp
```

Inspect the screenshot. Check: Is the route readable? Is the flag room a
death box? Are the spawns exposed? Are the cover pieces doing anything? Does
the map look like a place? If you have an image-capable model, actually look at
the PNG. If not, use `bspinfo` and the top-down projection and ask the user
for a visual check.

### 7. Playtest and review

Run a real SoF client or a demo. Record what happened. Fill in
[`templates/map-review.md`](templates/map-review.md). Kill the map if it has:

- one dominant sightline or one unavoidable chokepoint
- spawn-to-flag camping
- a flag room with one entrance and no escape
- an item room that decides the match by itself
- a route that is never worth taking
- less than ~4 spawns per team on anything above 2v2
- a leak or a compile that only works with special flags

### 8. Ship

Move the final source and build to `map-lab/maps/<name>/`:

```
map-lab/maps/<name>/
  <name>.map
  <name>.bsp
  brief.md
  review.md
  preview-3d.png
  preview-top.png
  README.md          # load command, size, dependencies
```

Update the map's `README.md` with the final entity counts and the exact compile
line. Packaging notes: [`reference/packaging.md`](reference/packaging.md).

## Size budgets (starting points)

These are ranges, not laws. The baseline in
[`reference/ctf-scene-baseline.md`](reference/ctf-scene-baseline.md) comes from
successful scene maps.

| size | team spawns / side | flags | bases | weapons | total items | lights | footprint guide |
|---|---:|---:|---:|---:|---:|---:|---|
| tiny | 3–8 | 1+1 | 1+1 | 4–17 | 19–73 | 2–74 | longest span up to ~3800 |
| small | 4–10 | 1+1 | 1+1 | 8–18 | 31–78 | 0–52 | up to ~3100 x 3900 |
| medium | 5–10 | 1+1 | 1+1 | 9–23 | 34–99 | 2–310 | up to ~5400 x 6500 |
| large | 9–13 | 1+1 | 1+1 | 16–26 | 76–133 | 0–24 | up to ~5400 x 5700 |

Use the upper end only if the extra space has a real route or decision.

## Entity rules

- `item_ctf_flag` `count` 1 or 2, one per team.
- `misc_ctf_base` matching count, one per team. Put the base trigger on the
  floor at the flag.
- `info_player_team1` / `info_player_team2`: 4+ per team for anything above
  2v2; place origin **24 units above the floor**.
- `info_player_start` is the editor/preview spawn; origin 24 above floor.
- Items sit near floor level; flags are usually a few units above the floor.
- `worldspawn` needs `message` and usually `sky`, plus `_sun_*` for outdoor
  light. See [`reference/entities-ctf.md`](reference/entities-ctf.md).
- Use `func_group` to keep source organized. Use `func_door`, `func_plat`,
  `trigger_multiple`, `trigger_push` only after the static layout works.

## Map file hygiene

- Use a consistent grid (16 or 32) for structural brushes; detail can use 8.
- Keep brushes convex; never overlap solid brushes where faces can z-fight.
- Seal the world with solid brushes. `clip` does not seal; `nodraw` does.
- Use `nodraw` on hidden faces, `skip` to remove a face entirely, `clip` for
  player-only collision. Do not use them interchangeably.
- Texture names are `set/name`, without `textures/` and without `.m32`.
- The side token order is:
  `texture shiftX shiftY rotate scaleX scaleY contents flags value`.
  See [`reference/map-format.md`](reference/map-format.md) before hand-writing
  unusual sides.
- Prefer a small verified brush generator or the template over hand-typing
  plane points. If a brush compiles with `No visible sides`, the plane point
  order is wrong.

## Tool use

If the MCP server is available, prefer it:

- `sof_map_lab_status` first
- `sof_map_validate` before every compile
- `sof_map_compile` for geometry/fast/full
- `sof_map_preview` and **look at the image**
- `sof_map_bsp_info` for face/texture/entity counts

Shell fallback is in [`tools/README.md`](tools/README.md).

## Escalation

Stop and ask the user when:

- the game `base` directory / textures are unavailable and a final lit build
  is required
- a map needs a custom texture, model, sound or map-specific asset
- playtesting requires a running SoF server/client that is not available
- the requested design conflicts with the CTF rules above
- a compile fails in a way that the error catalog in
  [`reference/compile.md`](reference/compile.md) does not explain

Do not silently lower the bar. A clean tiny map is better than a broken large
map.
