# Playtest review

**Status** — Compiled and checked offline. The next step is a stock-client CTF match.

## Build and inspection

- Raven SDK 1.1 ran the BSP leak test, full visibility and ArghRad 2.02 extra lighting with 64 bounces. All three returned success. The source validator reported zero errors and zero warnings.
- The BSP is version 46 with 2,222 world faces, 144 visibility clusters and 420 portals. It contains 6,328 bytes of visibility data and 428,622 bytes of lightmap data. The old compiler's mesh cleanup counted 34 degenerate edges, 16 degenerate faces and 153 bad start vertices during stitching. Inspect the hoist's thin diagonal braces and gate edges in the game.
- The textured viewer resolved all 20 BSP materials from equivalent paths in the repository's stock game resources. The canal and pump-hall interiors were visually inspected in the viewer. The game archive and SDK are not part of this submission.
- The flag and base share the same horizontal position on each of the two raised pads. Team 1 is blue and team 2 is red, matching the stock-colored base convention in the Subway CTF and Paris Is Burning reference BSPs.

## Movement and sightlines

A 16-unit grid search against the compiled solid brush planes used a 32 × 32 × 64 standing hull, up to 16 units per step, and no jumping. All 12 team spawns had standing clearance with their feet on the floor. All 34 item entities, including the two flags, had reachable floor positions. The three flag-to-flag paths below were calculated with the other crossings closed at midfield.

| Crossing | Approximate walking distance | Design question for players |
| --- | ---: | --- |
| Gate walk | 2,336 map units | Is the short exposed return worth taking under pressure? |
| Dry bed | 2,378 map units | Can defenders intercept a carrier coming back up a ramp? |
| Pump hall | 2,968 map units | Does protection from the gate justify the detour? |

All 96 sampled eye-level rays from the twelve spawns to eight approach positions per side hit solid cover. The flags also lack a direct eye-level sightline to each other. These are sampled static checks. A defender who pushes around the rear screen can still reach a spawn.

## In-game pass

1. Load and restart the map on a stock CTF server. Confirm team assignment, flag pickup, drop, return and capture on both pads.
2. Run each crossing with the flag. Check the gate margins, lip above the ramps, and clearance beneath the center span. Record actual times in both directions.
3. Play 4v4, let one side hold the gate for a minute, then swap sides. Watch for deaths immediately after spawning, and count successful returns through the pump hall versus the bed.
4. Check item pickup and respawn, missing-asset messages, lightmap seams and frame time from each bank.

No client or multiplayer session was run for this build.
