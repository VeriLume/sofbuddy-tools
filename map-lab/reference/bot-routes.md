# Bot route files (optional)

CTF maps can ship without bot routes. A `.wrs` waypoint file makes the map
much better for bot servers and for offline testing.

The scene notes describe the legacy HideBot waypoint editor. The exact command
names depend on the bot/server build; the rules below are the useful part.

## File placement

- The `.wrs` name matches the map base name: `maps/dm/myctf.bsp` →
  `wpfiles/myctf.wrs` (or the bot's configured waypoint directory).
- The file belongs next to the map in the release package if the server uses
  bots.

## Waypoint rules

1. Each waypoint should be visible from the previous and next waypoint.
2. Crouch while placing points in crouch-only space; it creates a crouch
   point.
3. Do not route off ledges that cannot be climbed back up.
4. Put a point on each side of a door.
5. Put a point near a button that must be used.
6. Use jump waypoints where a jump is required, so the bot times it.
7. Put a point on top of every useful weapon/item so bots can route to it.
8. CTF: put points on or very close to both flags, and make clear paths
   between the flags.
9. Waypoint paths should intersect frequently; give bots route choices.
10. Ladders: one point at the foot and one at the head; avoid points on the
    ladder itself. Use non-visible (`makewp_nv`) points only as a last resort
    and continue the non-visible chain until a normal point is visible from
    both ends.
11. Do not put many waypoints in highly dangerous areas unless you want bot
    suicides.
12. Test the route in game; a route file that only works in the editor is not
    finished.

## CTF-specific route plan

- spawn → own flag
- own flag → each spawn exit
- own flag → main mid → enemy flag
- own flag → flank → enemy flag
- enemy flag → each return route → own flag
- item pickups on each route
- flag room retake paths

## Validation

- Run a bot match and watch for bots stuck at doors, lifts, ladders and flag
  room entrances.
- Check that a flag carrier bot can path home.
- If a bot repeatedly falls or suicides, the route is wrong or the map has a
  dangerous shortcut.

A `.wrs` is optional for the map lab deliverable unless the task explicitly
requires bot support.
