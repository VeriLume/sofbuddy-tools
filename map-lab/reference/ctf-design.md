# CTF design for Soldier of Fortune

This is the design filter for the map lab. It is written for maps that will be
played by real people, not for tech demos.

The core question is always: **why does a player move from spawn to mid to a
flag, and why would they choose a different route next time?**

## What a CTF map needs

1. **Two readable bases.** A player who joins late should understand which
   side is theirs within a few seconds of spawning.
2. **A flag room with a decision.** The flag must be reachable by at least two
   routes (main + flank/back), and a flag carrier must have an escape option
   that is not the same doorway they entered through.
3. **A mid that is worth fighting for, but not the only way.** Mid should hold
   map control, a power item or a shortcut, while flanks offer a slower or
   riskier path.
4. **Spawn safety.** Multiple spawns, separated, with cover and two exits.
   Never put all spawns in one open room facing the enemy approach.
5. **A reason to rotate.** Height, weapon timing, armor, health, a shortcut
   that opens after a jump or a door. If one lane is always best, the map is
   a corridor.
6. **Readable silhouettes.** Players should recognize cover, doors, drops,
   ladders and flag areas by shape and colour, not by memorizing the layout.

## Size categories

Use the examples and measured baseline in
[`ctf-scene-baseline.md`](ctf-scene-baseline.md). The numbers below are safe
starting points, not hard limits.

| category | typical teams | players | footprint | target match |
|---|---|---:|---|---|
| tiny | 1v1 / 2v2 / 3v3 | 2–6 | longest span ≤ ~3800 | 5–10 min |
| small | 3v3 / 4v4 | 6–8 | up to ~3100 x 3900 | 8–15 min |
| medium | 4v4 / 5v5 | 8–10 | up to ~5400 x 6500 | 10–20 min |
| large | 5v5 / 6v6 | 10–12 | up to ~5400 x 5700 | 12–25 min |

A larger footprint is only justified by more *useful* routes, not more empty
floor. A tiny map can have a 5000-unit sightline; it should not.

## The route skeleton

Build the map from routes, not rooms.

- **Main** — fastest, most obvious, usually contested mid. It should be
  dangerous but not suicide.
- **Flank** — longer, safer from one angle, gives map control or a height
  advantage. It must connect to the flag room, not dead-end at a window.
- **Risky / reward** — a jump, drop, ledge, water route or door that costs
  time/health but gives a power weapon, armor or a direct flag entry.
- **Return route** — a flag carrier needs a way home that is not the enemy's
  main spawn exit. A one-way drop into the flag room is a trap unless there is
  a lift, ramp or alternate exit.

For tiny maps, two routes are enough: main and a side lane. For medium/large,
three is the usual minimum: main, flank, and a high/return route.

### Travel-time targets

Walk from spawn to the middle of the map, then to the enemy flag. These are
guidelines from the scene maps, not exact physics:

- spawn → own flag: 1–4 s
- spawn → mid: 3–6 s
- mid → enemy flag: 4–8 s
- full flag run (enemy flag → own base): 8–20 s
- respawn → enemy flag: 10–25 s depending on size

If a route takes much longer than the alternative, it needs a payoff. If it is
both slower and safer, it should not also give the best weapon.

## Spawns

The scene note on spawn camping and the measured maps agree on the basics:

- **4+ spawns per team** for anything above 2v2. More spawns dilute a camp.
- **Separate spawns** by at least 48–64 units; do not stack them in one point.
- **Behind the flag**, not in front. A spawning player should not be looking
  directly down the enemy approach.
- **Two exits** from the spawn area. One exit is a kill box.
- **Cover at the first item pickup.** If the first shotgun is in the open, the
  enemy controls the spawn without entering it.
- **No spawn-to-enemy-flag sightline.** If a sniper can watch the spawn from
  the flag, the map is broken.
- **Air spawns** are a valid anti-camp tool but cap the drop height: around
  166 units is the no-damage limit; 167+ can hurt. Use them sparingly.
- `sv_weapon_drop_on_die`-style server rules matter for pickup flow; do not
  build the map around a weapon dropping where the player died.

A spawn does not need to be a sealed room. It does need to be a place the
enemy cannot hold from range.

## Flag room and base

- Flag and base are a pair: `item_ctf_flag` with `count` 1/2 and a matching
  `misc_ctf_base` with the same count. Keep them within roughly 96 units.
- The base is a floor trigger. Put it on the floor under/near the flag.
- The flag room should have:
  - one main entrance that is visible from inside
  - one side/upper/back route for the defender and the carrier
  - cover that breaks the line from the entrance to the flag
  - enough light/colour to read instantly
- Avoid a flag room that is a single dead-end closet. A carrier should be able
  to escape, and a defender should be able to retake without walking into a
  crossfire from one door.
- In tiny maps, a flag in the open with cover is often better than a tight
  closet. In medium/large maps, a dedicated flag room is expected.

## Mid and map control

Mid is where the match is decided, so it must offer choices:

- central cover that is not a single tower
- at least one height layer, with a counter (stairs, ramp, jump, alternative
  sightline)
- a power item (armor, rifle, rocket) placed so that taking it costs exposure
- a shortcut for the winning team, not a spawn trap
- no single sightline from one base door to the other

A good test: stand at one flag. Can you see the other flag? If yes, the map is
probably too open. Can you see both spawn exits? Also too open.

## Item economy

Start from the scene baseline and then justify every deviation.

| item | role | common placement |
|---|---|---|
| shotgun | bread-and-butter close range | 2–6 per map, near routes and spawn exits |
| assault rifle / machine gun | mid-range control | 2–4, contested mid |
| sniper rifle | long lane | 1–3, exposed or slow to reach |
| rocket launcher / flamethrower / MPG | power | 1–2, high risk or long respawn |
| armor | sustain | 2–4, between mid and flag |
| health | route sustain | 4–10, on flanks and retake paths |
| ammo | keeps weapons useful | near the weapon or on the route |
| grenades/C4 | utility | optional, avoid stacking |

Do not put every weapon in one room. Do not put the best weapon directly on a
spawn. Do not put armor and a power weapon on the same safe platform unless the
enemy has a clear way to contest it.

For tiny maps, fewer items and faster respawns are normal. For large maps, more
ammo/health is needed because rotations are longer.

## Readability and art direction

- Use stock texture sets consistently: one set per zone, one accent for red
  base, one for blue base, one for neutral mid.
- Light the route, not every surface. A dark corner is fine if it is not a
  route; a dark route is a navigation failure.
- Use height, trim and silhouette to mark doors, drops, ledges and flag rooms.
- Avoid texture noise on floors where players need to read movement.
- Keep the sky/outdoor horizon consistent with the map's fiction. An indoor
  map with a random skybox is worse than no sky.

## Common failures

- **The one-lane map.** Both bases feed one corridor; the team that wins mid
  wins forever.
- **The sniper map.** One long lane covers the flag, mid and spawn exit.
- **The maze.** Many turns but no readable route; players rely on memory.
- **The empty arena.** Large floor, few cover pieces, no height; duels are
  decided by luck and spawn direction.
- **The flag closet.** One door, no escape, defender crossfire; carriers die
  immediately.
- **The spawn ramp.** Spawns face the enemy approach; the first player to
  arrive controls the game.
- **Item pile.** All good weapons in one room; the rest of the map is
  decoration.
- **Decoration before flow.** Detail, lights and movers added before the route
  works; the map is pretty and unplayable.

## Design review questions

Before a playtest, answer these in the review file:

1. What are the three routes, and why would a player choose each?
2. Where is the first fight, and what does winning it give?
3. How does a flag carrier get home?
4. How does a defender retake the flag room?
5. What can a player see from each spawn?
6. Which item is the power item, and what does taking it cost?
7. What is the shortest and longest spawn-to-flag time?
8. Where is the map's height advantage, and how is it countered?
9. What happens when one team has map control for 60 seconds?
10. Does the map still work at 2v2 and at full player count?

If the answer to 3, 4, 5 or 9 is "they don't", fix the layout before adding
detail.
