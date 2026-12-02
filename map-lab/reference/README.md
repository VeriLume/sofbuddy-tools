# Reference library

Distilled, verified notes for the map lab. Read the design and format docs
before writing `.map` text. The source notes in
`/home/dinda/storage/hive/Gaming/SoF/Mapping/` and the Raven SDK are the raw
material; this folder keeps the parts an agent needs in one place.

| file | use it for |
|---|---|
| [`ctf-design.md`](ctf-design.md) | layout, routes, spawns, item budgets, match pacing |
| [`ctf-scene-baseline.md`](ctf-scene-baseline.md) | measured budgets from successful CTF maps |
| [`map-format.md`](map-format.md) | `.map` syntax, brush point order, textures, special surfaces |
| [`entities-ctf.md`](entities-ctf.md) | CTF entities, spawns, items, lights, movers |
| [`compile.md`](compile.md) | SDK vs EricW benefits, retained outputs by adapter mode, measured timing and face-count differences, BSP/luxel/radiosity-patch defaults, flags, error catalog |
| [`lighting.md`](lighting.md) | worldspawn sun keys, light entities, and SDK ArghRad 2.02 vs 3.00 differences and compatibility |
| [`textures.md`](textures.md) | stock sets, special textures, flags, common mistakes |
| [`testing.md`](testing.md) | technical and playtest QA checklist |
| [`bot-routes.md`](bot-routes.md) | optional `.wrs` waypoint rules |
| [`packaging.md`](packaging.md) | map names, folders, dependencies, release notes |
| [`sources.md`](sources.md) | where these facts came from and what is unverified |

## Ground rule

If a claim is not in this library, do not invent it. Check
`sof-sdk/Bin/entities.def`, an example map, or the original scene notes first.
