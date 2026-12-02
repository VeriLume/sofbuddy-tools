# Textures and surfaces

Stock SoF textures live in `textures/<set>/<name>.m32` inside the base paks.
The `.map` refers to them as `<set>/<name>`.

## Common stock sets

These are the sets most CTF maps draw from:

- `armory` — concrete, metal, industrial interiors, warehouse
- `castle` — stone, wood, old walls, dungeon/castle
- `iraq` — desert, sandstone, market, military
- `subway` — tiles, train station, urban underground
- `ny` — New York streets, brick, urban
- `japan` — Japanese/urban set
- `ugan` — jungle/outdoor set (also used as a generic outdoor set)
- `sock-desert` — dust/desert large maps
- `bos` — Bosnia/outdoor set
- `train`, `tok2`, `expsea`, `irq1`, `morningdew` — sky/outdoor variants used by
  examples

Names and available sets depend on the installed paks. Check an example map or
the pak directory before using a new set. Do not invent names.

## Naming and paths

- `.map`: `armory/1_concrete_floor`
- pak: `textures/armory/1_concrete_floor.m32`
- Never write `textures/...` or the `.m32` extension in the `.map` texture
  field.

## Special textures

| texture | purpose | seals world? | blocks bullets? |
|---|---|---|---|
| `clip` | player/monster collision only | no | no |
| `skip` | remove a face from the BSP | yes, brush stays solid | yes |
| `nodraw` | invisible face, no lightmap | yes | yes |
| `trigger` | trigger volume | no | no |
| `water` / `lava` / `slime` | liquid content | per contents | depends |

Rules:

- Seal with solid brushes. `clip` does not seal.
- `nodraw` is the safe invisible face. It still blocks visibility, movement
  and bullets.
- `skip` removes the face entirely. Use it only when the face is never visible;
  it is stronger than `nodraw`.
- `clip` is for small collision fixes: steps, trim, railings, ledges. A
  clip brush must be fully textured with `clip`.
- Liquids need a sealed volume and appropriate contents/surface flags. Test
  them in game; the viewer approximates water with a transparent pass.

## Surface flags and values

See [`map-format.md`](map-format.md) for the full table. The everyday ones:

- normal visible solid: `0 0 0`
- `nodraw`: `0 128 0`
- `sky`: `0 4 0`
- light: `0 1 <strength>`
- water (contents + warp): `32 8 0`
- scrolling water: `32 72 0`
- alpha cut-out: `0 2048 0`

The texture's own `.m32` metadata supplies defaults. Explicit side tokens
override them. If a texture already has the right flags, leave the three
numbers at `0 0 0`.

## Alignment

- Align floor and wall textures to the grid: `shiftX`/`shiftY` multiples of
  16 or 32.
- Rotate textures only when the geometry needs it. Rotation values are
  degrees in the side line.
- Scale 0.5 is the stock convention; 1.0 doubles the visible texture size.
- On ramps and angled brushes, align by eye in the editor or calculate from
  the face normal. Do not leave obvious seams at doorways and corners.
- Trim textures (border bands) hide alignment mistakes; use them around doors
  and floor transitions.

## Material readability

- One set per zone. Red base, blue base, neutral mid must be distinguishable
  at a glance.
- Use one accent texture for the flag room, not five.
- Do not use noisy textures on the floor of a duel area.
- Use grates/alpha textures for vertical breaks, not for every wall.
- Use light/dark contrast to guide routes. A dark corridor with a lit exit is
  readable; a uniformly dark map is not.

## Missing textures

- `Couldn't load textures/<set>/<name>.m8` from ArghRad means the texture was
  not found in the gamedir. The map may still compile but lighting will be
  wrong.
- The replay viewer renders a checker for missing materials; that is a
  diagnostic, not a final look.
- If a custom texture is required, stop and ask the user. The map lab targets
  stock assets.

## Custom assets

The community has texture packs and missing stock files, but they are not part
of this repository. A map lab deliverable should run with a stock install
unless the task explicitly includes a custom asset pack and its license.
