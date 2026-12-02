# Reference examples

These are the maps the agent studies **before** building. They are read-only
reference material. The folder is preloaded with the maps from the entity
editor's `size_A`–`size_G` playlists (imported from
[`plowsof/sof1maps`](https://github.com/plowsof/sof1maps)); see
[`SOF1MAPS.md`](SOF1MAPS.md). A suggested subset is in
[`SHORTLIST.md`](SHORTLIST.md).

The imported set is BSP-only: the upstream zips contain compiled maps, not
`.map` source. Each imported folder has the `.bsp`, the BSP entity lump as
`entities.txt`, `SOURCE.txt` and `notes.md`. Some maps use custom
textures/sounds from their original zip; those assets are not copied into the
lab. Use a SoF install or a PAK for textured previews. The downloaded zips are
kept in the ignored `work/import-cache/` until you clean it.

Add editable sources manually when you have them.

## Intake

Keep one folder per map, placed in the size category it belongs to:

```
examples/
  tiny/
    iraq_small/
      iraq_small.map
      iraq_small.bsp
      entities.txt
      screenshot.png
      notes.md
      SOURCE.txt
  small/
  medium/
  large/
  unfiled/             # imported maps that are not CTF (DM/control-point)
```

### What to include

- **`.map` source** — strongly preferred. The agent can read geometry,
  entities and texture choices.
- **`.bsp`** — useful for `bspinfo`/preview even when source is unavailable.
- **entity dump `.txt`** — if the map is only available compiled, a QUAKED
  entity dump is the next best thing.
- **`notes.md`** — why this map is a reference: routes, pacing, item flow,
  what makes it fun.
- **`SOURCE.txt`** — author, source URL, permission/license. Do not commit a
  map without knowing its distribution terms.
- screenshots/demos are optional but useful.

If only a `.bsp` is available, mark it in `notes.md`. The agent must not
pretend it can edit the geometry; it can study entity layout and metrics, and
use the pattern, not the geometry.

## Categories

- `tiny/` — 1v1, 2v2, 3v3; compact, fast, readable.
- `small/` — 3v3, 4v4; two or three lanes, mid control.
- `medium/` — 4v4, 5v5; multiple routes, a dedicated flag room.
- `large/` — 5v5, 6v6; rotations, height/transport, larger item economy.
- `unfiled/` — imported maps without CTF flags/bases (DM or control-point);
  layout reference only, not CTF examples.

The imported playlist mapping is `size_A`/`size_B`/`size_C` → `tiny`,
`size_D`/`size_E` → `small`, `size_F` → `medium`, `size_G` → `large`.

Use the scene categories in
[`../reference/ctf-scene-baseline.md`](../reference/ctf-scene-baseline.md).

## Do not

- do not edit example files to make a new map
- do not copy their geometry, names or art into a new map
- do not add maps without permission/license clarity
- do not turn this into a general map archive; the imported set is the
  curated playlists, not all of `sof1maps`

## Catalog

After adding examples:

```bash
node map-lab/tools/analyze-examples.mjs
```

This writes `CATALOG.json` and `CATALOG.md` in this folder. The catalog is
generated; edit the examples, not the catalog.

The agent should write one `analysis/<map>.md` card per chosen reference using
[`../templates/example-analysis.md`](../templates/example-analysis.md).
