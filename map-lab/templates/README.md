# Templates

| file | use |
|---|---|
| [`ctf-arena.map`](ctf-arena.map) | verified symmetric 4v4-ish arena with bases, mid cover, items and lights |
| [`tiny-box-ctf.map`](tiny-box-ctf.map) | verified compact 2v2/3v3 box CTF layout |
| [`map-brief.md`](map-brief.md) | fill before building |
| [`map-review.md`](map-review.md) | fill after playtesting |
| [`example-analysis.md`](example-analysis.md) | one card per reference map |

Both `.map` files compile with the map lab tools. They use stock `armory`
textures, 4 spawns per team, one flag/base per team, lights and a small item
set. They are intentionally plain: copy them into `work/<name>/`, change the
layout, and use them as a known-good brush/entity baseline.

Regenerate them with:

```bash
node map-lab/tools/mapgen.mjs tiny-box --out map-lab/templates/tiny-box-ctf.map
node map-lab/tools/mapgen.mjs arena --out map-lab/templates/ctf-arena.map
```

Do not edit the generated files by hand unless you also update `mapgen.mjs`;
hand-editing plane points is where "No visible sides" bugs come from.
