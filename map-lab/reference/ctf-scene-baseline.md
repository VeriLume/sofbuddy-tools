# CTF scene baseline

Measured from the per-map entity dumps already in this repository
(`ent_files/`, one `.txt` entity dump per map). These are **entity budgets**,
not geometry quality. Use them to sanity-check a new layout before playtesting.

`flags` and `bases` show team 1 / team 2. `spawns` are
`info_player_team1` / `info_player_team2`. `weapons` counts all
`item_weapon_*`; `items` counts every `item_*` entity (weapons, ammo, health,
armor, equipment). `size` is the X/Y spread of entity origins, not the exact
brush extents.

## Tiny (1v1 / 2v2 / 3v3)

| map | spawns | flags | bases | weapons | items | lights | size |
|---|---:|---:|---:|---:|---:|---:|---|
| `dm/chctf1` | 4 / 4 | 1 / 1 | 1 / 1 | 10 | 24 | 9 | 1728 x 1248 |
| `dm/chctf2` | 6 / 7 | 1 / 1 | 4 / 4 | 17 | 30 | 7 | 2384 x 356 |
| `dm/sthctf1` | 6 / 6 | 1 / 1 | 1 / 1 | 4 | 19 | 9 | 1992 x 1488 |
| `dm/closekarters` | 4 / 4 | 1 / 1 | 1 / 1 | 5 | 21 | 9 | 1161 x 1011 |
| `dm/snqpctf2b` | 8 / 8 | 1 / 1 | 1 / 1 | 16 | 28 | 2 | 728 x 1912 |
| `dm/jpntclx` | 6 / 6 | 1 / 1 | 1 / 1 | 8 | 38 | 74 | 1792 x 2227 |
| `dm/gicctf` | 7 / 7 | 1 / 1 | 1 / 1 | 8 | 73 | 18 | 3778 x 1533 |
| `dm/sewerctf1` | 4 / 4 | 1 / 1 | 1 / 1 | 8 | 27 | 0 | 1264 x 2208 |
| `dm/valleyctf` | 4 / 5 | 1 / 1 | 1 / 1 | 8 | 19 | 7 | 1764 x 838 |
| `dm/simplectf2` | 3 / 3 | 1 / 1 | 1 / 1 | 9 | 42 | 29 | 2576 x 768 |
| `dm/iraq_small` | 4 / 4 | 1 / 1 | 1 / 1 | 9 | 44 | 9 | 804 x 2722 |
| `dm/bordelctf` | 7 / 7 | 1 / 1 | 4 / 4 | 16 | 45 | 12 | 470 x 2816 |
| `dm/husoctf1` | 7 / 8 | 1 / 1 | 1 / 1 | 10 | 37 | 41 | 1856 x 1140 |

**Tiny range:** 3–8 spawns/team, 4–17 weapons, 19–73 items, 0–74 lights.
The extra `bases` in `chctf2`/`bordelctf` are likely CTF variants or visual
bases; one matching base per flag is the safe baseline.

## Small (3v3 / 4v4)

| map | spawns | flags | bases | weapons | items | lights | size |
|---|---:|---:|---:|---:|---:|---:|---|
| `dm/iraq_final` | 6 / 5 | 1 / 1 | 4 / 4 | 12 | 44 | 13 | 2840 x 1192 |
| `dm/subwayctf1` | 4 / 4 | 1 / 1 | 1 / 1 | 8 | 31 | 30 | 844 x 2720 |
| `exp/fractf2` | 10 / 10 | 1 / 1 | 1 / 1 | 13 | 42 | 5 | 2803 x 3106 |
| `dm/the_ramp` | 8 / 8 | 1 / 1 | 1 / 1 | 12 | 46 | 9 | 2732 x 984 |
| `dm/japan` | 7 / 7 | 1 / 1 | 1 / 1 | 14 | 52 | 8 | 1557 x 1568 |
| `dm/aztec2` | 10 / 10 | 1 / 1 | 1 / 1 | 18 | 67 | 0 | 3137 x 2006 |
| `dm/sibctf2` | 8 / 8 | 1 / 1 | 1 / 1 | 12 | 78 | 52 | 1022 x 3652 |
| `dm/snqpctf3` | 7 / 7 | 1 / 1 | 1 / 1 | 12 | 37 | 25 | 1164 x 3854 |

**Small range:** 4–10 spawns/team, 8–18 weapons, 31–78 items, 0–52 lights.

## Medium (4v4 / 5v5)

| map | spawns | flags | bases | weapons | items | lights | size |
|---|---:|---:|---:|---:|---:|---:|---|
| `exp/mexctf1` | 9 / 9 | 1 / 1 | 1 / 1 | 19 | 66 | 2 | 2938 x 2176 |
| `dm/nycctf2` | 8 / 8 | 1 / 1 | 1 / 1 | 17 | 85 | 310 | 2893 x 3003 |
| `exp/gerctf2` | 10 / 10 | 1 / 1 | 1 / 1 | 23 | 76 | 57 | 2892 x 6352 |
| `dm/marocctf1` | 6 / 7 | 1 / 1 | 1 / 1 | 21 | 99 | 43 | 2768 x 5483 |
| `dm/gf_iraqctf` | 5 / 5 | 1 / 1 | 1 / 1 | 9 | 47 | 31 | 5312 x 1731 |
| `dm/jpn2014` | 5 / 5 | 1 / 1 | 1 / 1 | 12 | 34 | 2 | 2006 x 2302 |
| `dm/irq2014` | 10 / 10 | 1 / 1 | 1 / 1 | 13 | 35 | 49 | 1582 x 2300 |

**Medium range:** 5–10 spawns/team, 9–23 weapons, 34–99 items, 2–310 lights.

## Large (5v5 / 6v6)

| map | spawns | flags | bases | weapons | items | lights | size |
|---|---:|---:|---:|---:|---:|---:|---|
| `dm/bronx` | 11 / 13 | 1 / 1 | 1 / 1 | 26 | 133 | 24 | 4032 x 4036 |
| `dm/dust2001` | 12 / 12 | 1 / 1 | 1 / 1 | 25 | 80 | 20 | 5293 x 5628 |
| `dm/dust2002` | 10 / 10 | 1 / 1 | 1 / 1 | 26 | 83 | 0 | 4301 x 4645 |
| `dm/getdustedfinal` | 9 / 9 | 1 / 1 | 1 / 1 | 16 | 76 | 5 | 3906 x 4396 |

**Large range:** 9–13 spawns/team, 16–26 weapons, 76–133 items, 5–24 lights.

## How to use this

- Match the **spawn count, item count and footprint** to the category first.
- Compare the **ratio** of health/armor to weapons. Tiny maps often have more
  health per player because fights are constant; large maps have more ammo
  because rotations are long.
- The light count is not a quality score. Some successful maps use almost no
  point lights because they are outdoor/sunlit; others use many small lights.
- A map with 1/1 flags and bases but multiple bases in the dump is not
  automatically broken; inspect the example before copying its pattern.
- Re-run the catalog after adding examples; the imported playlist maps are now
  in `examples/`, and `examples/CATALOG.json` has their measured metrics. This
  table remains the hand-measured baseline from `ent_files/`.
- The imported set spans the full `size_A`–`size_G` playlists, so it is wider
  than the hand-picked table above; use the catalog for the exact map you are
  studying.

The raw entity dumps are in `ent_files/` in this repository. Use
`tools/bspinfo.mjs` or `tools/analyze-examples.mjs` for compiled maps.
