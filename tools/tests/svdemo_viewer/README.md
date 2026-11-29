# Replay viewer tests

```bash
npm run test:replay
# or
bash tools/tests/svdemo_viewer/run.sh
```

`make_fixture.cpp` writes a real `.sbd` fixture with the C++ writer, then the
Node tests parse it with `public/replay/svdemo.js`. The BSP, `.m32` and PACK
tests build their own synthetic inputs, so no game assets are needed.
`actors.test.mjs` drives the synthetic sample's death, head-explosion and gib
transitions through `public/replay/actors.js` and checks the inferred wounds,
corpse, dummy pieces, blood pools and determinism.

`server_demo_format.h` is a **copy** of the canonical format definition in
[`d3nd3/sof_buddy-server`](https://github.com/d3nd3/sof_buddy-server/blob/master/src/features/server_demo/server_demo_format.h).
Refresh it whenever the `.sbd` format version or chunk layout changes.

`public/replay/package.json` deliberately says `"type": "commonjs"` so these
Node tests can `require()` the browser UMD files even though the Vite project
root is `"type": "module"`.
