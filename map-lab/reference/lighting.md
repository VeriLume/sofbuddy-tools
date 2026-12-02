# Lighting

Soldier of Fortune bakes lighting into lightmaps with the SDK's SoF-ready
`sofarghrad.exe`, identified by its own output and `-help` as **ArghRad 2.02**.
ArghRad 3.00 is a later test build with additional lighting features; its
manual documents Quake II, Heretic II and Kingpin rather than SoF, and no
drop-in compatibility has been verified. See
[ArghRad 2.02 vs 3.00](#arghrad-202-vs-300) before changing the final build.

The map's texture, lightmap atlas, light styles and sun keys all matter.

## Three ways light gets into a map

1. **Surface light** — a face with the `SURF_LIGHT` flag. The side value is the
   strength. If the texture has a light flag by default, the compiler uses it;
   explicit `0 1 <strength>` overrides it.
2. **Light entities** — `light` (and decorative `light_generic_*` fixtures).
   This is the normal indoor method.
3. **Brush models / emissive surfaces** — light-emitting brushes and bmodels
   can bounce light, but they are easy to overdo and expensive.

## Worldspawn sun

For outdoor maps:

```text
"_sun_light" "100"
"_sun_angle" "35 -55"
"_sun_color" "1 0.96 0.86"
"_sun_ambient" "8"
"_sun_diffuse" "24"
"_sun_diffade" "0"
```

| key | meaning |
|---|---|
| `_sun_light` | sun brightness |
| `_sun_angle` | pitch yaw direction of the sun |
| `_sun_color` | RGB color |
| `_sun_ambient` | ambient sky contribution |
| `_sun_diffuse` | diffuse sky/sun contribution |
| `_sun_diffade` | diffuse fade distance |
| `_sun*_style` | light style or targetname of a triggered light (ArghRad 3.00+) |

`_sky_ambient` and `_sky_surface` are documented synonyms for
`_sun_ambient` and `_sun_surface` in the later ArghRad manual (2.50+); the
SDK's 2.02 build predates those aliases, so use the `_sun_*` names with the
stock compiler.

For an indoor map, omit `sky` and sun keys; use point lights. If you set a sky
but no sun, the linter warns.

## Point lights

```text
{
"classname" "light"
"light" "300"
"origin" "0 0 200"
"_color" "1 0.85 0.7"
"style" "0"
}
```

Useful keys:

| key | effect |
|---|---|
| `light` | brightness |
| `_color` | RGB 0..1 |
| `style` | light style (0 normal, 1 flicker, …) |
| `_cone` | spotlight cone angle |
| `target` | spotlight aim point (`info_null` recommended) |
| `_distance` | fade distance (ArghRad 2.50+) |
| `_falloff` | fade shape: 0 smooth, 1/2 cutoff |
| `_bounce` | `0` disables bounce for this light (ArghRad 3.00+) |
| `_cap` | cap brightness (ArghRad 3.00+) |
| `_lighttag` | apply this light to tagged `SURF_LIGHT` faces (ArghRad 2.50+) |

Place lights where a real fixture would be. A ceiling grid of lights with no
fixtures looks flat; a few well-placed lights with darker routes look better.

## ArghRad 2.02 vs 3.00

The SDK binary reports `ArghRad 2.02 by Tim Wright (Argh!)`; its own help
lists the supported switches. Those already cover the core SoF workflow:
radiosity bounce, extra sampling, Phong smoothing, colored lights, directional
worldspawn sun, per-surface patch sizes, lightmap mip reduction, and standard
post-lighting ambient/minimum/maximum controls.

ArghRad 3.00's manual adds or changes these capabilities relative to the 2.02
SDK binary:

| Addition in the 3.00 line | Practical benefit |
|---|---|
| Per-light `_bounce` and `_cap` | Exclude one light from radiosity or cap its brightness without changing other lights. |
| [Light-entity suns and sun styles](https://www.bspquakeeditor.com/arghrad/sunlight.html) | New light keys include `_sun`, `_color`, `_diffuse`, `_diffade`, `light`, and `style`; `_sun*_style` lets a worldspawn sun share a lightstyle or trigger. The 3.00 notes report support for up to nine suns. |
| [World and brush-model shadowfaces](https://www.bspquakeeditor.com/arghrad/shadowfaces.html) (`_shadow`, `-transshadow`) | Bake static shadows from selected non-solid or transparent faces, including texture/alpha-projected shadows. Useful for grates, windows and foliage. The world-face method uses `NODRAW` as a shadow marker, which conflicts with SoF's use of [`NODRAW`](map-format.md#surface-flags) to hide a face and would need adaptation. |
| [`-gamma`, `-saturation`, revised `-minlight[a]`, and `-update`](https://www.bspquakeeditor.com/arghrad/globalpost.html) | Tune finished lightmaps or update existing lightmaps without repeating the full light trace. In 3.00, `-minlight[a]` becomes a minimum brightness floor; `-update` is destructive to existing light data and repeated passes can degrade it. |
| `-lightwarp` | Generate lightmaps for warp surfaces. Whether this is useful depends on the target renderer's surface behavior. |
| Texture and PAK handling | The 3.00 release notes and [manual](https://www.bspquakeeditor.com/arghrad/textures.html) list TGA/JPG/M32/M8/PCX/WAL inputs and reading texture data from PAKs. This can simplify asset lookup, though the SDK build is already tailored to SoF textures, so it is not a demonstrated SoF gain. |
| Lighting fixes and compatibility switches | The test notes list bounced-light, Phong, shadowface, sample-coordinate and multithreading fixes, plus an author-reported overall speedup of about 20%. Switches such as `-nobouncefix`, `-noinvisfix`, `-nonudgefix`, `-noshadowface`, `-noshadowfilter`, and `-noweightcurve` let users disable specific newer behavior when needed. |

The [manual's version history](https://www.bspquakeeditor.com/arghrad/history.html)
also lists an unreleased 2.50 feature group, including `_distance` attenuation,
`_lighttag`, configurable surface-light keys, bmodel `_lightorigin` and
`_lightswitch`, `_stylemin`, and the `_sky_*` aliases. These are newer than the
SDK's 2.02 build too. The local compiler's reported version and switch list are
captured in [`sofarghrad-2.02-help.txt`](../work/sofarghrad-2.02-help.txt).

### Compatibility and recommendation

ArghRad 3.00 is a Quake II-family light tool: its documented `-game` targets
are Quake II, Heretic II and Kingpin. SoF uses its own BSP version 46, while
Quake II uses version 38 ([SoF header](../../sof-sdk/Source/Game/qcommon/qfiles.h#L81),
[Quake II-format tool header](../../sof-sdk/Source/Tools/SoFData/qfiles.h#L301)).
The SDK's 2.02 build is the one verified here to read and write SoF maps.

I found no documentation that ArghRad 3.00 accepts SoF BSP v46 or preserves
SoF-specific BSP data, and did not run its test binary against a SoF map. The
newer controls become practical benefits after a SoF port or compatibility
layer has been validated. For final SoF maps, use the SDK's `sofarghrad` until
v46 support is confirmed. If evaluating a 3.00-derived build, use a copy of a
BSP and check that it remains v46, retains SoF lumps and entities, and loads
and looks correct in the actual game. Adapt the world-shadowface marker as
well: in the SoF map format, `NODRAW` means a face is hidden and receives no
lightmap.

## Lightmaps and performance

- Each face gets a lightmap. Many small faces = many lightmaps. Merge
  structural faces, use `nodraw` on hidden faces, and use detail brushes for
  trim.
- Classic SoF lightmap spacing is one sample per 16 texture-space pixels by
  default. This is the luxel pitch. It is independent of BSP face subdivision
  and radiosity patch size; the exact comparison with EricW and the SDK
  defaults is in [compile notes](compile.md#lightmap-luxels-are-a-separate-setting).
- BSP face subdivision is handled by `sofbsp`, not `sofarghrad -chop`. Large
  faces may need to be split to fit compiler/renderer limits; see the
  [`sofbsp -chop` notes](compile.md#sofbsp).
- `-lightmip` shrinks lightmaps and is the usual fix for
  `MAX_MAP_LIGHTING`/`MAX_LIGHTMAPS` errors. It can make lighting visibly
  blockier.
- `sofarghrad -chop` controls radiosity patch size, not lightmap resolution or
  BSP face splitting. Lower values make more, smaller patches and cost more
  time and memory; higher values are faster and can reduce lighting quality.
  Stock ArghRad 2.02 defaults to 64. The map lab's fast mode explicitly uses
  512; its full mode uses 32. These are project choices, not luxel pitches.
- `sofarghrad -scale` is the inherited Qrad light-brightness multiplier, not
  lightmap density. The stock help lists the option but does not define it or
  print a default value; see the [source note](sources.md#-scale-option-meaning).
- `-extra` and `-bounce` improve quality and cost time.
- `-ambienta 255` is a fullbright map. Use it only for debugging, never ship
  it.

## Common lighting mistakes

- **No gamedir**: `Couldn't load textures/...m8` and flat/black lighting.
  Pass `--gamedir` or run with `-gamedir .` from the game directory.
- **Light in a wall**: the light entity is inside a brush; it lights nothing
  useful.
- **Sky but no sun**: outdoor surfaces are flat and the skybox has no light.
- **All faces `SURF_LIGHT`**: the whole map glows and lightmaps are wasted.
- **Only one light style**: every flicker affects the whole map. Use styles
  sparingly.
- **Fullbright items**: check whether the model/material is supposed to glow;
  do not make the floor glow to fake a light.
- **Colourless lighting**: set `_color` on key lights; stock lightmaps gain a
  lot from warm/cool contrast.
- **No contrast**: a uniformly lit map reads as flat. Leave some routes dark
  and use light to guide the player.

## Debugging in game

The scene notes document these client cvars (use only for diagnosis):

- `gl_lightmap 1` — show the lightmap only.
- `gl_monolightmap C` — color-averaged mono lightmap.
- `gl_modulate` — global light multiplier.
- `gl_saturatelighting` — affects world textures, not Ghoul models.
- `vid_restart` after changing lightmap cvars.

If lighting is wrong in game but looks fine in the viewer, the viewer's
lightmap packing/atlas is an approximation; trust the game for final.

## Lighting checklist

- outdoor: sky + sun keys + `-gamedir`
- indoor: lights placed at fixtures, no light inside geometry
- all routes readable without a torch
- red/blue base lighting readable
- no overbright fullbright surfaces
- final compile uses `-extra`/`-bounce` and `-lightmip` appropriate to size
- check `bspinfo` and the game for black faces / missing lightmaps
