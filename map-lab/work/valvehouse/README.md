# Valvehouse

Compact indoor Soldier of Fortune CTF map for 3v3 (tiny category). The layout has a direct center lane and north/south service loops that reconnect through mid. The paired team flags sit behind short baffles in the west and east bases.

## Files

- `valvehouse.map` — editable source
- `valvehouse.bsp` — SoF BSP v46, compiled in fast mode
- `brief.md` — design brief
- `review.md` — validation and build notes
- `preview-top.png` — top-down route layout
- `preview-3d.png` — view from the blue base toward the main exit

## Entity budget

- CTF flags and matching bases: 1 per team
- Team spawns: 4 per team
- Weapons: 7
- Ammo: 5
- Armor: 2
- Health: 6
- Lights: 6

## Build

From the repository root:

```sh
node map-lab/tools/compile-map.mjs --mode fast map-lab/work/valvehouse/valvehouse.map
```

The map uses stock `armory` textures. This environment has no configured SoF texture directory, so the fast build logs missing texture files and the previews use checker materials. No custom assets are required.
