// Checks the procedural actor/gore timeline against the synthetic sample.
// The sample now contains a head explosion + respawn (slot 2) and a gib
// (slot 3), so the inferred damage, severing and blood paths are exercised
// without a game recording or any game asset.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Svdemo = require("../../../public/replay/svdemo.js");
const SofActors = require("../../../public/replay/actors.js");

const demo = Svdemo.parse(Svdemo.buildSample());
const timeline = SofActors.buildTimeline(demo);

assert.deepEqual(demo.slots, [1, 2, 3]);

// Slot 1 stays alive: no inferred hits, no pieces or pools.
const slot1 = timeline.track(1);
assert.equal(slot1.hits.length, 0);
assert.equal(slot1.deaths.length, 0);
assert.equal(timeline.stateAt(1, 8000).dead, false);

// Slot 2 is killed with a head shot and respawns later.
const slot2 = timeline.track(2);
assert.equal(slot2.deaths.length, 1);
const death2 = slot2.deaths[0];
assert.equal(death2.timeMs, 5200);
assert.equal(death2.gib, false);
assert.equal(death2.headExploded, true);
assert.equal(death2.respawnTime, 7200);
assert.ok(death2.severs.includes(SofActors.PART.HEAD));

const dead2 = timeline.stateAt(2, 5600);
assert.equal(dead2.dead, true);
assert.equal(dead2.gibbed, false);
assert.ok(dead2.missing.has(SofActors.PART.HEAD));

const alive2 = timeline.stateAt(2, 7300);
assert.equal(alive2.dead, false);
assert.equal(alive2.missing.size, 0);

// Slot 3 is gibbed by a large overkill hit.
const slot3 = timeline.track(3);
assert.equal(slot3.deaths.length, 1);
const death3 = slot3.deaths[0];
assert.equal(death3.timeMs, 8600);
assert.equal(death3.gib, true);
assert.equal(timeline.stateAt(3, 9000).gibbed, true);
assert.equal(timeline.stateAt(3, 9000).dead, true);

// The body is hidden after a gib, and the dummy pieces/pool are visible.
const group = demo.groups[56];
const frame2 = group.slots.get(2);
const sample2 = timeline.sample(2, 5600, frame2, [0.8, 0.3, 0.3]);
assert.ok(sample2.body.length > 0, "corpse body is drawn");
assert.ok(sample2.pieces.length > 0, "severed dummy pieces are drawn");
assert.ok(sample2.pools.length > 0, "blood pool is drawn");
assert.ok(sample2.particles.length > 0, "blood particles are drawn");
assert.equal(sample2.state.missing.has(SofActors.PART.HEAD), true);

const group3 = demo.groups[90];
const frame3 = group3.slots.get(3);
const sample3 = timeline.sample(3, 9300, frame3, [0.8, 0.3, 0.3]);
assert.equal(sample3.body.length, 0, "gibbed body is not drawn");
assert.ok(sample3.pieces.length > 0, "gib pieces are drawn");
assert.ok(sample3.pools.length > 0, "gib pool is drawn");

// Limb severing: force a killing right-arm hit on slot 1 and check that the
// whole arm leaves as one piece, with a body-side stump.
const limbDemo = Svdemo.parse(Svdemo.buildSample());
for (const frame of limbDemo.frames) {
  if (frame.slot !== 1) continue;
  if (frame.timeMs >= 5000) frame.ps.stats[Svdemo.STAT.HEALTH] = 0;
  if (frame.timeMs === 5000) frame.ps.damageLoc = SofActors.CLDAM.R_ARM;
}
const limbTimeline = SofActors.buildTimeline(limbDemo);
const limbDeath = limbTimeline.track(1).deaths[0];
assert.equal(limbDeath.gib, false);
assert.deepEqual(limbDeath.spawnParts, [SofActors.PART.ARM_R]);
const limbState = limbTimeline.stateAt(1, 5500);
assert.equal(limbState.dead, true);
assert.ok(limbState.missing.has(SofActors.PART.ARM_R));
assert.ok(limbState.missing.has(SofActors.PART.FOREARM_R));
assert.ok(limbState.missing.has(SofActors.PART.HAND_R));
const limbPieces = limbTimeline.track(1).pieces.map((piece) => piece.kind);
assert.ok(limbPieces.includes(SofActors.PART.ARM_R));

// Effects are deterministic for a given time.
const a = timeline.sample(3, 9300, frame3, [0.8, 0.3, 0.3]);
const b = timeline.sample(3, 9300, frame3, [0.8, 0.3, 0.3]);
assert.deepEqual(a.pieces, b.pieces);
assert.deepEqual(a.particles, b.particles);

const effects = timeline.effectsAt(9300);
assert.ok(effects.pools.length >= 1);
assert.ok(effects.pieces.length >= 1);

// The whole timeline is also deterministic across rebuilds.
const rebuilt = SofActors.buildTimeline(Svdemo.parse(Svdemo.buildSample()));
const rebuiltSample = rebuilt.sample(3, 9300, frame3, [0.8, 0.3, 0.3]);
assert.deepEqual(a.pieces, rebuiltSample.pieces);

console.log("svdemo viewer actors: all tests passed");
