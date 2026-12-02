# SoF `.map` format and brush rules

Soldier of Fortune uses the Quake II-style `.map` text format. It is plain
text, editable without an editor, which is why the map lab can generate and
validate it directly.

## Coordinates and scale

- Z is up. X/Y are the floor plane.
- 1 unit is roughly an inch.
- A standing player is about 56 units tall (`mins.z = -24`, `maxs.z = 32`).
  The eye is about 22 units above the entity origin.
- Standard grid: 16 for structure, 32 for large rooms, 8 for detail.
- Door openings: 64–96 units tall, 64–128 wide depending on traffic.
- Corridors: 96–128 units wide is comfortable; 64 is tight.
- Crates: 32/64/96 are the useful cover heights.
- Safe tested world size from the scene notes: **3400 x 3400 x 3528**.
  `3400 x 3400 x 3536` did not work. Treat ±4096 as the warning boundary.

Entity `origin` is an absolute world position. For player spawns it is
**24 units above the floor** (so the feet touch the floor). Item origins sit
near floor level. See [`entities-ctf.md`](entities-ctf.md).

## File structure

```text
{
"classname" "worldspawn"
"message" "My Map"
"sky" "ny"

// brush 0
{
( 0 0 0 ) ( 0 64 0 ) ( 64 64 0 ) set/texture 0 0 0 0.500000 0.500000 0 0 0
... five more sides ...
}
}

{
"classname" "info_player_team1"
"origin" "-256 0 24"
"angle" "0"
}
```

- `//` starts a comment.
- Keys and values are quoted strings.
- Brushes are blocks of sides. World brushes belong inside the worldspawn
  entity. Some older editors emit them before the first entity; the parser in
  this lab accepts both.
- Entity brushes (doors, triggers, breakables) are inside their entity block.

## Brush sides

A side is three points plus a texture and numeric fields:

```text
( x1 y1 z1 ) ( x2 y2 z2 ) ( x3 y3 z3 ) texture shiftX shiftY rotate scaleX scaleY contents flags value
```

### Plane point order

The point order matters. For a solid box brush, the three points of each side
must be ordered so `cross(p2 - p1, p3 - p1)` points **out of the solid**.

The verified generator in [`../tools/mapgen.mjs`](../tools/mapgen.mjs) emits
the correct order. If `sofbsp` reports:

```text
BRUSH- No visible sides on brush
```

the first thing to check is the point order. Swap the second and third point
on each side and recompile. The starter templates in `templates/` are verified
with this order.

### Numeric fields

| field | meaning | normal value |
|---|---|---|
| `shiftX`, `shiftY` | texture offset | `0 0` |
| `rotate` | texture rotation | `0` |
| `scaleX`, `scaleY` | texture scale | `0.500000 0.500000` |
| `contents` | collision/volume contents | `0` for a normal solid |
| `flags` | surface flags | `0` for a normal visible face |
| `value` | value for light/animation flags | `0` |

Order is **contents, flags, value**. The compiler uses the texture's default
contents/flags if these tokens are omitted, but explicit values win. Do not
write the three numbers in a different order.

## Contents values

These are decimal in `.map` files. They come from the SoF/Quake II flags.

| contents | value | use |
|---|---:|---|
| `CONTENTS_SOLID` | 1 | normal solid (normally left as `0` and supplied by the texture) |
| `CONTENTS_LAVA` | 8 | lava volume |
| `CONTENTS_SLIME` | 16 | slime volume |
| `CONTENTS_WATER` | 32 | water volume |
| `CONTENTS_PLAYERCLIP` | 65536 | blocks players only |
| `CONTENTS_MONSTERCLIP` | 131072 | blocks monsters only |
| `CONTENTS_ORIGIN` | 16777216 | removed before BSP |
| `CONTENTS_DEADMONSTER` | 67108864 | corpse collision |
| `CONTENTS_DETAIL` | 134217728 | detail brush, added after vis |
| `CONTENTS_TRANSLUCENT` | 268435456 | translucent volume |
| `CONTENTS_LADDER` | 536870912 | ladder volume |

Typical explicit examples:

- normal solid: `0 0 0`
- player clip: `65536 0 0` with a `clip` texture
- detail brush: `134217728 0 0`
- water: `32 8 0` (water + `SURF_WARP`)
- lava: `8 8 0`
- slime: `16 8 0`

## Surface flags

| flag | value | use |
|---|---:|---|
| `SURF_LIGHT` | 1 | texture emits light; `value` is strength |
| `SURF_SLICK` | 2 | slick physics |
| `SURF_SKY` | 4 | sky surface |
| `SURF_WARP` | 8 | turbulent liquid warp |
| `SURF_TRANS33_DEPREC` | 16 | legacy transparency |
| `SURF_TRANS66_DEPREC` | 32 | legacy transparency |
| `SURF_FLOWING` | 64 | scrolling liquid |
| `SURF_NODRAW` | 128 | invisible face, still solid, no lightmap |
| `SURF_NO_DETAIL` | 1024 | no detail texture |
| `SURF_ALPHA_TEXTURE` | 2048 | alpha cut-out texture |
| `SURF_ANIMSPEED` | 4096 | animation speed in `value` |
| `SURF_UNDULATE` | 8192 | undulating surface |
| `SURF_SKYREFLECT` | 16384 | liquid sky reflection |
| `SURF_MAP` | 32768 | automap |
| `SURF_REGION` | 65536 | region |

Common examples:

- `nodraw`: `0 128 0`
- sky: `0 4 0`
- light: `0 1 300` (strength 300)
- scrolling water: `32 72 0` (water + `SURF_WARP` 8 + `SURF_FLOWING` 64)
- alpha grate: `0 2048 0`

## Special textures

| texture | behavior |
|---|---|
| `clip` | invisible, blocks players/monsters, **does not seal the world**, does not block bullets |
| `skip` | removes the face entirely; the brush remains solid and sealing |
| `nodraw` | invisible face, still solid and sealing, no lightmap |
| `trigger` | trigger volume; use a real trigger entity |
| `water` / `lava` / `slime` | liquid content brushes; combine with the correct contents/surface flags |

Rules of thumb:

- **Seal with solid brushes**, not clip. A clip brush does not stop a leak.
- Use `nodraw` on the outside of roof/wall brushes to save lightmaps.
- Use `clip` for small steps and trim so players do not catch on geometry.
- Use `skip` only when the face is truly never visible; it is a stronger
  removal than `nodraw`.
- Liquids need a sealed volume and the correct contents; test in game.

## Textures

- Use the name without `textures/` and without `.m32`:
  `armory/1_concrete_floor`, not `textures/armory/1_concrete_floor.m32`.
- Stock texture sets live under `textures/<set>/` in `pak0.pak` and related
  paks. Common sets: `armory`, `castle`, `iraq`, `subway`, `ny`, `japan`,
  `ugan`, `sock-desert`.
- Keep one set per zone. Red/blue base accents should be readable.
- Do not invent a texture name. Check `pak0.pak` or an example map first.
- Animated texture chains and special flags are already encoded in `.m32`
  metadata; the `.map` side flags override them if present.

## Brushes and CSG

- Brushes must be convex. Do not make an L-shaped brush; use two boxes.
- Do not overlap solid brushes. Coincident faces cause z-fighting and extra
  BSP splits.
- A brush needs at least four sides to enclose a volume; boxes have six.
- Seal the world with a closed shell. A single gap makes `sofvis` treat the
  outside as one giant leak volume.
- Detail brushes (`CONTENTS_DETAIL`) are added after vis; use them for trim and
  small cover so they do not cut vis portals.
- Curved surfaces are not first-class `patchDef` geometry in the SoF maps
  here. Use brush steps/trim or a model; do not assume Quake III patches.
- `func_group` is an entity grouping tool. Put related brushes inside it when
  the editor needs them together; it does not become a mover.

## Movers and triggers

Only add these after the static route works:

- `func_door`, `func_door_rotating`, `func_plat`, `func_train`
- `trigger_multiple`, `trigger_once`, `trigger_push`, `trigger_hurt`
- `func_breakable_brush`
- `target_speaker`, `target_laser`, `target_explosion`

See [`entities-ctf.md`](entities-ctf.md) and the QUAKED blocks in
`sof-sdk/Bin/entities.def` for keys and spawnflags. Do not guess keys; every
entity has explicit fields.

## What the tools check

`map-lab/tools/mapcheck.mjs` parses this grammar and checks:

- balanced entities/brushes, planes and texture fields
- worldspawn and at least one world brush
- CTF flags/bases and team spawns
- flag/base pairing and spawn separation
- map bounds, lighting, unknown classnames

It cannot check whether a brush is inside another brush, whether a spawn is in
a wall, or whether a route is fun. Those need a compile, a preview and a
playtest.
