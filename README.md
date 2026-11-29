# SoF Buddy Tools

Browser tools for **Soldier of Fortune 1**:

- **Entity editor** — open a `.bsp`, drag entity markers in 3D, edit key/values
  and spawnflags, and export a Quake entity string.
- **Replay viewer** — play back `.sbd` server-side state demos in top-down,
  flat first-person or a WebGL2 textured 3D view, with procedural dummy actors
  and reconstructed gore (dismemberment, head explosions, gibs and blood).

Prefer pictures? Start with **[HUMANS.md](HUMANS.md)**.

![3D replay of a server-side demo](public/replay/screenshot-3d.png)

## Replay viewer

The replay viewer is a self-contained static page in
[`public/replay/`](public/replay/). Vite serves it at `/replay/` during
development and copies it to `dist/replay/` in a production build. It needs no
backend and no build step of its own:

```bash
npm install
npm run dev
# http://localhost:5173/         entity editor
# http://localhost:5173/replay/ replay viewer
```

Drop a `.sbd` recording, the matching `.bsp`, and a game `pak0.pak` (or another
pak containing the map's textures). The viewer reads the pak lazily, so the
stock 700 MB archive is never copied into memory. Full controls, format notes
and limitations: [`public/replay/README.md`](public/replay/README.md).

The `.sbd` recorder itself lives in
[`d3nd3/sof_buddy-server`](https://github.com/d3nd3/sof_buddy-server).

## Entity editor — development

```bash
npm install
npm run dev
```

Then open the URL shown in the terminal (usually `http://localhost:5173`).

### Production build

Build the app, then serve the compiled output from `dist/`:

```bash
npm install
npm run build
npm run preview
```

Open the URL printed by Vite Preview (usually `http://localhost:4173`). This
runs the **production** bundle—the same artifacts you would deploy—unlike
`npm run dev`, which uses the dev server and hot reload.

To build only without starting a server:

```bash
npm run build
```

Static files are written to `dist/`.

## Tests

```bash
npm test
# or: npm run test:replay
```

The replay tests compile the real C++ `.sbd` writer (a copy of
`server_demo_format.h` is in `tools/tests/svdemo_viewer/`), generate a fixture,
parse it with the browser parser under Node, and run synthetic BSP, `.m32` and
PACK tests. No game assets are required.

## Deploy: what/where/how

This project is a **frontend-first Vite app**. `npm run build` outputs static
files in `dist/` (`index.html`, JS, CSS, and the `/replay/` subpage), so you
can deploy to any static host:

- GitHub Pages
- Netlify
- Vercel (static)
- Cloudflare Pages
- Any Nginx/Apache/static file server

Typical deploy flow:

```bash
npm install
npm run build
```

Then upload/publish the `dist/` folder to your host.

### Does it require a backend?

- **For basic viewer/editor/replay use:** no backend is required (static
  hosting is enough).
- **For live profile file writes to disk (`entity-profiles/...`):** yes, that
  behavior is **dev-only** and uses the Vite dev server middleware endpoint
  (`/api/save-entity-profile` / `/api/load-entity-profile`).
  - This works when running `npm run dev` locally.
  - In a static deployment, those dev-only endpoints do not exist.
