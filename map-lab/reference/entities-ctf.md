# CTF entity quick reference

The canonical entity documentation is the QUAKED block in
`sof-sdk/Bin/entities.def`. This file is the short list an agent needs for a
CTF layout, plus the conventions that are easy to get wrong.

Every entity supports the shared keys in `sof-sdk/Bin/entities.def`:

`classname`, `origin`, `angle`/`angles`, `target`, `targetname`,
`pathtarget`, `killtarget`, `message`, `spawnflags`, `count`, `health`,
`light`, `style`, `speed`, `wait`, `delay`, `random`, `team`, `script`,
`parm1..parm10`, etc. Do not invent a key that is not documented for that
class.

## Worldspawn

```text
{
"classname" "worldspawn"
"message" "Map name shown in the server browser"
"sky" "ny"
"_sun_light" "100"
"_sun_angle" "35 -55"
"_sun_color" "1 0.96 0.86"
"_sun_ambient" "8"
"_sun_diffuse" "24"
}
```

Useful keys:

| key | purpose |
|---|---|
| `message` | map title / server browser name |
| `sky` | skybox base name; loads `pics/sky/<name>.txt` |
| `_sun_light` | sun brightness |
| `_sun_angle` | sun direction (pitch yaw) |
| `_sun_color` | RGB sun color |
| `_sun_ambient` | ambient sky light |
| `_sun_diffuse` | sun diffuse amount |
| `_sun_diffade` | sun diffuse fade distance |
| `musicSet` / `startmusic` | music set and start flag |
| `maxDeadHostages` | single-player only; leave out of CTF |
| `spawn1..spawn3` | single-player monster spawns; leave out of CTF |

For an indoor map, omit `sky` if the ceiling is fully sealed. For an outdoor
map, always set `sky` and a sun. `sofarghrad` needs `-gamedir` or the stock
texture tree to compute colour and reflection; without it the lighting can be
flat or black.

## CTF core

### `item_ctf_flag`

```text
{
"classname" "item_ctf_flag"
"count" "1"
"origin" "-260 0 8"
}
```

- `count` 1 = team 1, 2 = team 2.
- One flag per team is the baseline.
- Place near floor level; the model sits on a stand.
- `START_CRATED` spawnflag is for crate spawns; do not use it on a CTF flag
  unless the design intentionally hides the flag.

### `misc_ctf_base`

```text
{
"classname" "misc_ctf_base"
"count" "1"
"origin" "-260 0 24"
}
```

- `count` must match the flag.
- The base is a floor trigger. Its bbox is roughly 64 x 64 x 8, so place the
  origin so the bbox sits on the floor (around floor + 24 with the stock
  bbox).
- The flag and base should be within about 96 units. They do not need to be
  at the same Z; the trigger is on the floor under/near the flag.

### `info_player_team1` / `info_player_team2`

```text
{
"classname" "info_player_team1"
"origin" "-350 -135 24"
"angle" "0"
}
```

- Origin is 24 units above the floor (feet at floor).
- `angle` is the facing yaw: 0 = +X, 90 = +Y, 180 = -X, 270 = -Y.
- 4+ per team above 2v2; 3+ on tiny maps.
- Separate spawns by 48–64 units.
- Face the spawn exit or the room, not the enemy flag approach.

### `info_player_start`

Single-player/editor/preview spawn. For a CTF map place one in a neutral spot
so `preview-map.mjs` has a camera when there is no intermission point.

### `info_player_intermission`

Optional but useful. Place one or two with `angles` (pitch yaw roll) and an
origin above the map for the end-of-match camera.

## Item vocabulary

| classname | role | notes |
|---|---|---|
| `item_weapon_shotgun` | close-range bread and butter | most common CTF weapon |
| `item_weapon_assault_rifle` | mid-range control | contested mid |
| `item_weapon_machinepistol` | early close range | good spawn-side pickup |
| `item_weapon_pistol2` | early sidearm | low impact |
| `item_weapon_sniper_rifle` | long lane | exposed or slow |
| `item_weapon_machinegun` | sustained mid | ammo-hungry |
| `item_weapon_autoshotgun` | close-range power | high value |
| `item_weapon_rocketlauncher` | power | high risk, long respawn |
| `item_weapon_flamethrower` | area denial | close range |
| `item_weapon_microwavepulse` | power | rare |
| `item_ammo_*` | ammo | match the weapon |
| `item_equip_armor` | sustain | 2–4 per map |
| `item_health_small` | small heal | `count` overrides amount (e.g. 25) |
| `item_health_large` | large heal | `count` overrides amount |
| `item_equip_grenade` | utility | optional |
| `item_equip_c4` | utility/demolition | optional |
| `item_equip_flashpack` | light | optional |
| `item_equip_light_goggles` | light | optional |
| `item_equip_medkit` | heal | optional |
| `item_equip_claymore` | trap | optional |

`START_CRATED` means the item is inside a breakable crate. If you use it, also
place a `func_breakable_brush` around it and test that it can be opened.

## Lights

```text
{
"classname" "light"
"light" "300"
"origin" "0 0 200"
"_color" "1 0.85 0.7"
}
```

- `light` is brightness.
- `_color` is RGB (0..1).
- `style` selects a light style (0 = normal, 1 = flicker, etc.).
- `_cone` and `target` make a spotlight; `target` points at an `info_null` or
  another entity.
- `_falloff` controls fade shape; `_distance` is available in ArghRad 2.50+
  and is not part of the SDK's 2.02 build.
- `light_generic_*` entities are decorative fixtures that also emit light; use
  them for visual anchors, not as your only light source until you know the
  stock keys.
- For sunlit outdoor maps, use `_sun_*` on worldspawn and fewer point lights.

See [`lighting.md`](lighting.md) for ArghRad behavior and performance.

## Movers and triggers

Add these only after the static map works. Read the exact QUAKED block before
using a key.

| class | use |
|---|---|
| `func_door`, `func_door_rotating` | base/route doors |
| `func_plat` | lifts and vertical connectors |
| `func_train` | moving platform |
| `func_button`, `trigger_multiple`, `trigger_once` | interactions |
| `trigger_push` | jump pads, wind tunnels, anti-camp launches |
| `trigger_hurt` | hazards; do not put on a required route without a warning |
| `trigger_teleport`? | not in the SoF list; use `trigger_push`/`func_train` or script |
| `func_breakable_brush` | breakable glass/crates |
| `func_wall` | non-structural detail/mover |
| `func_water` | water volume |
| `func_areaportal` | vis separation in large maps |
| `target_speaker` | ambient/looping sound |
| `target_explosion`, `target_laser`, `func_camerashake` | scripted set pieces |

Do not use Quake III entities that are not in `entities.def` (for example
`trigger_teleport`, `func_detail`, `info_player_team3`). SoF will ignore or
reject them.

## Origin conventions summary

| entity | origin |
|---|---|
| player spawn | floor + 24 |
| flag | near floor, about floor + 6–8 |
| base | floor trigger, about floor + 24 with the stock bbox |
| small item | near floor, about floor + 4–8 |
| large item/armor | near floor or on top of a crate |
| light | ceiling/air, 100–250 above the play space |
| intermission | above the map, with `angles` |
| trigger brush | at the volume itself |
| mover brush | at its closed/start position |

When in doubt, look at an example map with the same size and inspect the
entity Z values relative to the floor near it. Entity origins are absolute,
not relative to the brush.

## Minimal CTF entity set

```text
worldspawn
info_player_start
info_player_intermission
item_ctf_flag count 1 + misc_ctf_base count 1
item_ctf_flag count 2 + misc_ctf_base count 2
4x info_player_team1
4x info_player_team2
4–10 item_weapon_*
2–4 item_equip_armor
4–8 item_health_*
ammo near the weapons
lights or _sun_*
```

That is enough to compile and test the loop. Add movers, effects and detail
after the route is fun.
