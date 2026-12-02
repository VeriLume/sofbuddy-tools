# Valvehouse review

## Current status

Layout draft with a successful fast BSP compile. It has not been launched in SoF or playtested with players.

## Static and build checks

- `sof_map_validate`: no errors; 4 team spawns per side, one flag/base pair per team, 7 weapons, 22 item entities and 6 lights.
- Validator warning: worldspawn has no sky key. This is intentional because the map is an indoor sealed shell.
- Official SoF SDK fast pipeline completed: sofbsp, sofvis and sofarghrad exited successfully.
- BSP: version 46, 578 faces, one model, three stock armory textures.
- `sofarghrad` could not load the three texture files because no SoF Base texture directory is configured. The BSP is usable for layout iteration, but its lighting and textured appearance need a build against a stock game directory.
- Top-down and spawn-height 3D previews were inspected. The top view reads as three connected routes; the blue-base view shows the flag baffle and the central exit. Preview materials are checker textures without a PAK.

## Design checks still needed in game

- Confirm players can comfortably pass the side gaps around each base baffle.
- Test whether the main lane or outer loops dominate flag runs.
- Check pickups, flag return/cap triggers, lighting and spawn selection in a live SoF client.
- Record shortest/longest spawn-to-flag times and whether the outer loops see regular use.
