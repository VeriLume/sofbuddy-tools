# Miter Lock

A 4v4 capture-the-flag playtest for Soldier of Fortune 1. The gate walk is the shortest way home. The pump hall hides the carrier from the canal, and the ramps into the dry bed let runners slip below the gate.

![View over the canal and its hoist](preview-3d.png)

## Play

Copy `miter_lock.bsp` to `User/maps/dm/miter_lock.bsp` in your SoF installation. Start a CTF server and enter `map dm/miter_lock` in the console. The level uses stock assets. Bot waypoints are not included.

## Rebuild

From the repository root, with the original SoF SDK 1.1 tools under `sof-sdk/Bin/`, run:

```sh
node map-lab/tools/mapcheck.mjs map-lab/playtests/miter_lock/miter_lock.map
node map-lab/tools/compile-map.mjs --mode full --gamedir map-lab/engine_resources --out map-lab/work/miter_lock map-lab/playtests/miter_lock/miter_lock.map
```

The build has 12 team spawns, two flags, two capture triggers, nine weapons and 35 lights. Both teams have two ways out of their flag house. The [route plan](preview-top.png) shows all three crossings. The [review](review.md) records the offline checks and the remaining in-game questions.
