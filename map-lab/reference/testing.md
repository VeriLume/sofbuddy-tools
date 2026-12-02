# Testing and QA

Two different tests: **technical validity** and **is it fun**. Do not confuse a
successful compile with a playable map.

## 1. Static checks

```bash
node map-lab/tools/mapcheck.mjs map-lab/work/<name>/<name>.map
```

Must pass with no errors. Review every warning:

- unknown classname — typo or unsupported entity
- flag/base too far apart — carrier/trigger mismatch
- spawn too close to own flag — camping risk
- spawns too close to each other — one rocket kills the team
- flags too close — tiny map, or a layout mistake
- no lights/sun — black map
- bridge/height limits — BSP/lightmap risk

## 2. Compile checks

```bash
node map-lab/tools/compile-map.mjs --mode geometry <map>
node map-lab/tools/compile-map.mjs --mode fast <map>
node map-lab/tools/bspinfo.mjs <map>.bsp
```

- `sofbsp` exits 0, no leak, no "No visible sides" or crash.
- `sofvis` exits 0. If it is instant with zero portals, the map is not sealed
  or has no vis data.
- `sofarghrad` exits 0, no fatal lightmap/patch errors.
- `bspinfo` reports the expected flags/bases/spawns and a sane face count.
- Compare face count and texture count across iterations; a jump usually means
  a chopped brush or accidental detail.

## 3. Preview checks

```bash
node map-lab/tools/preview-map.mjs --view 3d <map>.bsp
node map-lab/tools/preview-map.mjs --view top <map>.bsp
```

- Does the top-down silhouette look like the intended routes?
- Is the flag room readable from the approach?
- Are spawns away from the enemy approach?
- Does a route dead-end or drop into a trap?
- Does the lighting/readability match the design?
- Does the map look like a place, not a box test?

Use `--pak` with a stock pak for textured previews. Without it the checker is
still useful for silhouette and depth.

## 4. In-game technical test

Load the map in SoF (listen server or local game) and check:

- map loads from the correct folder and appears in the map list
- no missing textures/models/sounds in the console
- player spawns on the floor, not in geometry
- flag can be picked up, carried, dropped, returned and capped
- both bases trigger for the correct team only
- team spawns work for both teams
- all items can be picked up and respawn
- doors/lifts/triggers move and do not crush or trap players
- no fall-through, no invisible walls in the play space
- no visible HOM, z-fighting or missing faces
- no `MAX_LIGHTMAPS`/black surfaces in game
- performance is acceptable at full player count
- no crash on map restart or team switch

Record the exact `sv_`/`cl_` settings if a test depends on them.

## 5. Playtest protocol

Run at least:

- a 1v1 or 2v2 movement test (even on a medium map) to check routes and
  readability
- a full-team test at the intended size
- one test where one team holds mid for 60 seconds
- one test with a flag carrier trying each exit
- one test with defenders retaking the flag room

Capture:

- spawn-to-mid and spawn-to-flag times
- first-fight location
- which route players actually take
- where players die without a chance to react
- which item decides the match
- any spot where a player can watch a spawn
- any spot where a flag carrier is guaranteed to die
- any route that is never used

### Red flags

- one team reaches the enemy flag before the other team leaves spawn
- a single sniper covers two routes and the flag
- the flag room has one entrance and no cover
- the only power weapon is on a spawn
- mid is a flat empty floor
- both teams fight in one corridor for the whole match
- players get lost on the way back with the flag
- the map is decided by a lift/door timing rather than a fight

## 6. Performance

- Watch `r_speeds`/frame rate at full player count, looking from each base
  toward mid and from mid toward each flag.
- Check for vis leaks: if one room sees the whole map, vis is not working.
- Large open maps need `nodraw` on hidden faces, detail brushes and possibly
  `func_areaportal`.
- Many small lightmapped faces are expensive; merge structural geometry.
- Test on a machine similar to the community's, not just a high-end dev box.

## 7. Demo/replay

Record a short `.sbd` server demo or a client demo of:

- a flag run
- a retake
- a mid fight
- a spawn exit

The replay viewer is useful for reviewing positions and flow, but it is not a
substitute for playing.

## 8. Release gate

Do not ship until all of these are true:

- `mapcheck` no errors
- compile clean, no leak
- `bspinfo` sane
- 3D/top preview reviewed
- in-game test passed
- playtest notes written in `review.md`
- final `.bsp` and `.map` in `maps/<name>/`
- packaging notes written
- stock assets only (or documented custom pack with permission)

## Useful in-game diagnostics

From the scene notes:

- `r_speeds` / frame time — performance
- `gl_lightmap 1` — inspect lightmaps
- `gl_monolightmap C` — color-average lightmap view
- `gl_modulate` — brightness multiplier
- `gl_saturatelighting` — world texture lighting behavior
- `vid_restart` after lightmap cvar changes
- `developer 1` — console diagnostics; do not ship with it forced on

If the map only looks right with a non-default client cvar, fix the map.
