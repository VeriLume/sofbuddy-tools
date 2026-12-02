# Packaging and release

## Naming

- Lowercase, no spaces: `myctf1`, `iraq_small2`, `tiny_box`.
- Put deathmatch/CTF maps under `maps/dm/` unless the project uses an `exp/`
  or mod-specific folder.
- Avoid names that collide with a stock map or a well-known community map.
- The `.bsp` base name, `.map` base name, `.wrs` base name and map-list entry
  must match.

## Folder layout

```
maps/<name>/
  <name>.map          # source, kept in this repo
  <name>.bsp          # compiled map
  <name>.prt          # optional, not shipped to players
  <name>.wrs          # optional bot routes
  brief.md
  review.md
  preview-3d.png
  preview-top.png
  README.md
  SOURCE.txt          # author/license for any non-stock asset
```

For a release zip, ship the `.bsp` and any required `.wrs`/custom assets. Do
not ship the `.map`, `.prt`, `.pts` or compiler logs unless you intend to
release the source.

## Dependencies

- Stock SoF install only: no custom textures/models/sounds.
- If a custom asset is explicitly part of the task, document:
  - the exact file path and pak
  - the author and permission/license
  - which map features need it
  - what breaks without it
- The map should fail gracefully if an optional asset is missing.

## Server/map list

The exact rotation file depends on the server. Provide:

- map name as the server expects (`dm/<name>` or `<name>`)
- game mode (CTF)
- recommended player count and size category
- optional bot route file
- any required cvars (rare; avoid)

Do not modify a server's map list as part of the map lab unless asked.

## Release note template

```text
Name: <name>
Mode: CTF
Size: tiny / small / medium / large (NvN)
Author: <name>
Source: <repo/path>
Assets: stock SoF only
Bot routes: yes/no
Recommended players: N–M
Notes: <one or two lines about routes, flag rooms, item flow>
```

## Checks before publishing

- `.bsp` loads on a clean stock install
- no missing assets in console
- map name and folder match
- no leak
- final lightmaps in the `.bsp`, not a local-only `.lit`
- test from a clean `user/maps` and `user-server/maps` or equivalent
- checksum/zip the release if the distribution system expects it
