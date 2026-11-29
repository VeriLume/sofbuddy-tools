# `.sbd` replay viewer

Part of **sofbuddy-tools**. This page is a dependency-free browser viewer for
the `server_demo` feature in `sof_buddy-server`. It parses the versioned `.sbd`
container directly in the browser — no server, no build step, no network
protocol.

![top-down viewer screenshot](screenshot.png)

There are three view modes:

- **Top-down** — positions, view direction, trails, view cone and POV stats.
- **First-person (flat)** — a camera at the selected POV using `ps.eye`,
  `ps.viewangles` and `ps.fov`, with BSP geometry drawn as flat-shaded
  polygons.
- **3D (textured)** — a WebGL2 renderer with real `.m32` textures, per-face
  lightmaps and skyboxes from a game `.pak`, depth buffering, and depth-tested
  player bodies.

![3D textured map](screenshot-3d.png)

## Run

Open [`index.html`](index.html) directly, or serve the folder. In the
sofbuddy-tools Vite app, `npm run dev` serves this page at `/replay/`.

```bash
public/replay/serve.sh
# http://127.0.0.1:8000/
# http://127.0.0.1:8000/?sample=1&t=6000
```

`?sample=1` loads a synthetic 12-second demo so the viewer is testable without
a recording. `t=<ms>` seeks, `play=1` starts playback, and `view=fp` / `view=3d`
selects a camera.

```
?sample=1&t=6000
?sample=1&t=0&view=fp
?sample=1&t=6000&view=3d&bsp=xco-aim.bsp&pak=pak0.pak&free=1&cam=0,-600,80,90,-4
```

## Load a real recording

```bash
# on the game server:
svdemo_start test
# play for a while
svdemo_stop
```

Then drag the resulting `<userdir>/demos/test.sbd` onto the viewer, or use
**Open .sbd**.

## Load a map (BSP v46)

Use **Load BSP** or drop a `.bsp` file. The viewer parses the SoF BSP v46 world
model directly: vertices, edges, faces, planes, texinfo, lightmaps and the
world model. It also reads the entity lump for a spawn point and
`info_player_intermission`, so a BSP can be previewed without a recording. The
worldspawn `sky` key selects `pics/sky/<name>.txt`; a loaded recording's
`CS_SKY` takes priority. `?cam=x,y,z,yaw,pitch` overrides the preview camera.

```bash
?view=fp&bsp=xco-aim.bsp&cam=0,0,100,0,0
?view=3d&bsp=deathtrap_5.bsp&pak=pak0.pak
```

## Textures: load a `.pak`

The 3D view resolves each BSP material to `textures/<set>/<name>.m32` inside a
game archive. Use **Load PAK** or drop a `.pak` file:

- `base/pak0.pak` holds every stock world texture. It is large (~700 MB in the
  retail/Loki install), but the viewer only reads the 12-byte header and the
  directory up front; each texture is sliced out of the `File` on demand.
  Use **Load PAK** / drag-and-drop for it; `?pak=<url>` fetches the whole file.
- **Load PAK** can be used more than once. Archives stack in load order, like
  the game's `pak0`..`pak9` mounts, so a map pak can override a stock texture.
- Drop the BSP next to the pak and both load in one go.

Without a pak the 3D view still runs: materials use a tinted checker and the
lightmap, so geometry and depth are correct but there are no photographs.

![3D map with a state demo](screenshot-3d-demo.png)

The synthetic sample uses arbitrary coordinates, so its player boxes do not
sit on this map's floor; a real recording is grounded in the map it was made
on.

Stock maps work the same way. This is `factorydm` from `pak3`, with 7,572
world faces and 74 textures, including alpha-tested grates:

![3D stock map](screenshot-3d-stock.png)

The BSP, pak and texture files are game assets and are not in this repository.

## Renderer details

`bspgl.js` is an independent WebGL2 implementation. The asset formats are
documented by OpenMerc's clean-room specs (`SPEC-100` `.m32`, `SPEC-101` BSP
v46); no OpenMerc code is copied into this MIT project.

- **World geometry:** world model 0, convex faces fanned into triangles.
- **Texture coordinates:** from the BSP texinfo vectors, divided by the
  decoded texture size, with `REPEAT` wrapping.
- **Lightmaps:** each face's first light style is packed into a 1024×1024
  atlas; texture coordinates are `(s - texturemins + 0.5 luxel) / width`, the
  same convention as the original renderer.
- **Lighting:** `texture * (lightmap * 2 + ambient)` with a light gamma lift.
- **Depth:** real z-buffer, so walls correctly occlude players and each other.
- **Alpha:** alpha-tested cut-outs (`SURF_ALPHA` textures) and a sorted,
  alpha-blended pass for `SURF_TRANS33/66` and liquid surfaces.
- **Liquids:** `SURF_WARP`/`SURF_FLOWING` surfaces scroll their texture
  coordinates; they are not subdivided into a turbulent warp mesh yet.
- **Sky:** the worldspawn `sky` key (or the recording's `CS_SKY`) loads
  `pics/sky/<name>.txt` and its six `.m32` panels (`rt, bk, lf, ft, up, dn`)
  and draws them as a camera-centred box using the original `st_to_vec`
  orientation. If the pak has no matching sky, a background gradient remains.
  `CS_SKYROTATE` is not animated yet.
- **Players:** depth-tested **procedural dummy humanoids** (torso, head, visor,
  arms, legs, boots and a dummy rifle). They walk from the recorded velocity,
  turn with the edict angles, and fall over on death. One colour per slot. The
  selected POV's own body is hidden in POV mode and shown in a free camera.
  No MD2/Ghoul model or skin is loaded.
- **Gore:** an inferred, deterministic timeline of wounds, severed limbs,
  head explosions, gibs, blood sprays, dummy gore chunks and floor pools.
  The `.sbd` format does not record Ghoul hit zones or effect messages, so the
  viewer reconstructs them from health drops, damage direction, death and
  respawn transitions. See below.
- **POV damage:** a short red vignette when the selected POV takes damage.

### Dummy actors and gore

The actor and gore code is in [`actors.js`](actors.js). All geometry is built
from boxes, tapered tubes, a lofted torso and a low-poly sphere at runtime; no
game model, skin or texture is used. Pieces are deterministic, so dragging the
timeline backwards and forwards shows the same death.

The reconstruction uses the behaviour documented by OpenMerc's clean-room
SPEC-721/SPEC-720 (gore zones, wound thresholds, severing, gib limits, blood
pools) as a reference:

- Health drops accumulate per inferred zone. Wound levels are
  `1..100`, `101..200`, `>200`; wounded parts darken toward blood red.
- A killing hit severs a limb when it is large enough (approximating the
  original explosive/spread flags or >500 accumulated zone damage). A head
  hit produces a head explosion.
- Very large overkill or a body below `-50` health on a heavy hit gibs the
  whole dummy: the body disappears, at most two dummy limbs fly, and smaller
  gore chunks settle around the blood pool.
- Severed pieces get a ballistic toss, spin, floor bounce and a small blood
  burst on impact. Gib chunks and blood pools remain when a body respawns.
- Blood particles are rendered as depth-tested point sprites; pools are
  alpha-blended floor discs; the top-down view draws both.

Gore is off when the footer **gore** box is cleared, or with `?gore=0`.
This is a visual reconstruction, not an authoritative playback of the
server's damage model.

### Camera controls

- `1` / `2` / `3` switch top-down, flat first-person and 3D.
- In 3D, tick **free cam** (or add `?free=1`) to detach from the POV.
- Drag to look, `WASD` to move, `Q`/`E` down/up, `Shift` for fast movement.
- Mouse wheel changes the free-camera FOV.

## What it shows

- **Timeline:** every recorded server tick (usually 10 Hz), with interpolation
  between ticks for smooth movement. Space toggles play; arrow keys step ticks;
  speed is 0.25×–4×.
- **Top-down map:** X/Y world coordinates auto-fitted to all recorded player
  and body positions, with the BSP outline. The grid step adapts to zoom.
- **POV:** choose a slot; the top-down cone uses `ps.fov` and
  `ps.viewangles[1]`.
- **Trails:** the last 60 seconds per slot, with the selected POV highlighted
  (top-down only).
- **Stats:** health, armor, frags, clip, ammo from `player_state_t.stats`.
- **Skin/model:** resolved from `CS_PLAYERSKINS`/`CS_MODELS` configstrings,
  with the roster userinfo as a fallback for late joiners.
- **Marks:** `svdemo_mark` events; click to seek.

## Parser

[`svdemo.js`](svdemo.js) is the browser/Node parser. It mirrors
[`server_demo_format.h`](https://github.com/d3nd3/sof_buddy-server/blob/master/src/features/server_demo/server_demo_format.h)
and exposes:

```js
const demo = Svdemo.parse(arrayBuffer);
demo.header;        // map/level/server/format
demo.frames;        // raw client-frame chunks
demo.groups;        // frames grouped by timeMs, slots map
demo.slots;         // sorted slots seen in roster/frames
demo.slotTrails;    // per-slot [{timeMs, x, y, z, yaw}]
demo.bounds;        // auto-fit world bounds
demo.configstrings; // Map(index -> value)
demo.events;
demo.end;
Svdemo.findGroupIndex(demo.groups, timeMs);
```

## Limitations

- Only BSP model 0 (the world) is drawn; doors/lifts and other brush submodels
  are not.
- Player models are procedural dummies, not the original Ghoul models.
- Gore is inferred from the recorded player state, not replayed from server
  gore-zone/effect data. Hit zones, weapon type and the exact gib severity can
  differ from the original game, especially when several players are hit in
  the same tick.
- Dummy pieces settle on the floor height inferred from the death position;
  they do not trace BSP geometry, so a piece thrown over a ledge can float.
- No PVS/occlusion culling: every world face is submitted, which is fine at
  stock map sizes.
- No fog, dynamic lights, sky rotation or per-vertex model lighting.
- Textures are `.m32` only; `.tga`/`.wal` fallback and animation chains are not
  implemented.
- Faces with more than one light style use style 0.
- Roster changes are collapsed to the latest name per slot; the wire format
  carries all roster updates, so a future version can show name changes over
  time.
- No chat/join/leave events yet; the format reserves `EVENT` kinds for them.

## Tests

```bash
npm run test:replay
# or: bash tools/tests/svdemo_viewer/run.sh
```

The test compiles the real C++ writer (`make_fixture.cpp`), writes a fixture,
and feeds those bytes to `svdemo.js` under Node. It also checks truncation and
bad magic, and the synthetic sample path.

- `bsp.test.mjs` builds a minimal BSP v46 file in memory and checks the world
  face, winding, normal, texinfo, spawn and intermission parsing.
- `m32.test.mjs` builds a three-level `.m32` and checks the mip chain, alpha
  flag, material byte and pixel offsets.
- `pak.test.mjs` builds PACK archives, reads them both as an `ArrayBuffer` and
  as a lazy `Blob`, and checks that a later `PakStack` entry overrides an
  earlier one.

No game asset is required by the test suite.
