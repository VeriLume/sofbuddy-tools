/*
 * Procedural dummy actors and gore for the .sbd replay viewer.
 *
 * The recordings only carry server-side player state: health, origin, velocity,
 * view angles, the player edict and a few event fields. They do not carry the
 * Ghoul gore-zone state or the effect messages of the original game, so this
 * module reconstructs a plausible *visual* timeline from the state changes.
 *
 * Behaviour reference: OpenMerc's clean-room SPEC-721 (gore zones, wound
 * levels, severing, gibbing, blood pools) and SPEC-720 (damage). No game model,
 * texture or code is used. Heads, limbs, torsos and gib chunks are generated
 * from primitives at runtime, and the pieces are deterministic so scrubbing the
 * timeline produces the same result every time.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SofActors = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const STAT_HEALTH = 1;
  const STAT_DAMAGEDIR = 15;

  // player_state_t.damageLoc bits (sof-sdk q_sh_interface.h).
  const CLDAM = {
    HEAD: 0x01,
    L_ARM: 0x02,
    L_LEG: 0x04,
    R_ARM: 0x08,
    R_LEG: 0x10,
    TORSO: 0x20,
  };

  // stats[STAT_DAMAGEDIR] bracket bits.
  const BRACKET = {
    TOP: 0x01,
    BOTTOM: 0x02,
    RIGHT: 0x04,
    LEFT: 0x08,
    ALL: 0x10,
  };

  const PM_DEAD = 3;

  // Body local space: +X forward, +Y left, +Z up, origin at the player origin
  // (24 units above the feet, same convention as pmove.origin).
  const FEET_Z = -24;
  const HIP_Z = -4;
  const THIGH_LEN = 10;
  const CALF_LEN = 9.5;
  const TORSO_LEN = 20;
  const SHOULDER_Y = 9;
  const SHOULDER_Z = 17; // relative to the hips
  const UPPER_ARM = 9.5;
  const FOREARM = 9.5;
  const HEAD_Z = 26.5; // relative to the hips

  const BLOOD = [0.34, 0.025, 0.025];
  const BLOOD_DARK = [0.20, 0.012, 0.012];
  const GUNMETAL = [0.16, 0.17, 0.19];

  const PART = {
    TORSO: "torso",
    HEAD: "head",
    ARM_L: "armL",
    ARM_R: "armR",
    FOREARM_L: "forearmL",
    FOREARM_R: "forearmR",
    HAND_L: "handL",
    HAND_R: "handR",
    THIGH_L: "thighL",
    THIGH_R: "thighR",
    CALF_L: "calfL",
    CALF_R: "calfR",
    FOOT_L: "footL",
    FOOT_R: "footR",
  };

  // Parts that leave with a severed parent.
  const SEVER_CHAINS = {
    head: [PART.HEAD],
    armL: [PART.ARM_L, PART.FOREARM_L, PART.HAND_L],
    armR: [PART.ARM_R, PART.FOREARM_R, PART.HAND_R],
    forearmL: [PART.FOREARM_L, PART.HAND_L],
    forearmR: [PART.FOREARM_R, PART.HAND_R],
    handL: [PART.HAND_L],
    handR: [PART.HAND_R],
    thighL: [PART.THIGH_L, PART.CALF_L, PART.FOOT_L],
    thighR: [PART.THIGH_R, PART.CALF_R, PART.FOOT_R],
    calfL: [PART.CALF_L, PART.FOOT_L],
    calfR: [PART.CALF_R, PART.FOOT_R],
    footL: [PART.FOOT_L],
    footR: [PART.FOOT_R],
    torso: [PART.TORSO, PART.HEAD, PART.ARM_L, PART.ARM_R],
  };

  // ---------------------------------------------------------------------
  // Small deterministic RNG. Every visual effect is keyed by slot/time/index
  // so the same recording always produces the same gore.
  // ---------------------------------------------------------------------
  function hash32(value) {
    let x = value | 0;
    x ^= x >>> 16;
    x = Math.imul(x, 0x7feb352d);
    x ^= x >>> 15;
    x = Math.imul(x, 0x846ca68b);
    x ^= x >>> 16;
    return x >>> 0;
  }

  function rand01(seed, index) {
    return hash32((seed ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0) / 4294967296;
  }

  function randRange(seed, index, min, max) {
    return min + (max - min) * rand01(seed, index);
  }

  function makeSeed(slot, timeMs, salt) {
    return hash32(
      (Math.imul(slot | 0, 0x45d9f3b) ^
        Math.imul(timeMs | 0, 0x27d4eb2d) ^
        Math.imul(salt | 0, 0x165667b1)) >>>
        0
    );
  }

  // ---------------------------------------------------------------------
  // Matrices (column-major, WebGL order).
  // ---------------------------------------------------------------------
  function multiply(a, b) {
    const out = new Array(16);
    for (let col = 0; col < 4; col++) {
      for (let row = 0; row < 4; row++) {
        out[col * 4 + row] =
          a[row] * b[col * 4] +
          a[4 + row] * b[col * 4 + 1] +
          a[8 + row] * b[col * 4 + 2] +
          a[12 + row] * b[col * 4 + 3];
      }
    }
    return out;
  }

  function multiplyAll() {
    let out = arguments[0];
    for (let i = 1; i < arguments.length; i++) out = multiply(out, arguments[i]);
    return out;
  }

  function translation(x, y, z) {
    return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
  }

  function scaling(x, y, z) {
    return [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
  }

  function rotationX(angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
  }

  function rotationY(angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
  }

  function rotationZ(angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  }

  function clamp(value, min, max) {
    return value < min ? min : value > max ? max : value;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function easeOutCubic(t) {
    const n = 1 - clamp(t, 0, 1);
    return 1 - n * n * n;
  }

  // ---------------------------------------------------------------------
  // Body helpers.
  // ---------------------------------------------------------------------
  function bodyOrigin(frame) {
    if (frame.es && frame.es.origin) return frame.es.origin;
    if (frame.ps && frame.ps.pmove && frame.ps.pmove.origin)
      return frame.ps.pmove.origin;
    return [0, 0, 0];
  }

  function bodyYaw(frame) {
    if (frame.es && frame.es.angles) return frame.es.angles[1] || 0;
    if (frame.ps && frame.ps.viewangles) return frame.ps.viewangles[1] || 0;
    return 0;
  }

  function healthOf(frame) {
    const stats = frame && frame.ps && frame.ps.stats;
    const health = stats ? stats[STAT_HEALTH] : 0;
    return Number.isFinite(health) ? health : 0;
  }

  function bracketOf(frame) {
    const stats = frame && frame.ps && frame.ps.stats;
    let bracket = stats ? stats[STAT_DAMAGEDIR] : 0;
    if (!bracket && frame && frame.ps) bracket = frame.ps.damageDir || 0;
    return bracket & 0x1f;
  }

  function damageLocOf(frame) {
    const ps = frame && frame.ps;
    return ps && Number.isFinite(ps.damageLoc) ? ps.damageLoc & 0x3f : 0;
  }

  function motionSpeed(frame) {
    const v = frame && frame.ps && frame.ps.pmove && frame.ps.pmove.velocity;
    if (!v) return 0;
    return Math.hypot(v[0] || 0, v[1] || 0);
  }

  // Rotate a body-local offset by yaw and add to the body origin.
  function bodyPoint(frame, local) {
    const origin = bodyOrigin(frame);
    const yaw = (bodyYaw(frame) * Math.PI) / 180;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    return [
      origin[0] + local[0] * c - local[1] * s,
      origin[1] + local[0] * s + local[1] * c,
      origin[2] + local[2],
    ];
  }

  function zoneLocal(zone) {
    switch (zone) {
      case PART.HEAD:
        return [0, 0, 22.5];
      case PART.TORSO:
        return [0, 0, 5];
      case PART.ARM_L:
        return [0, 9.5, 8];
      case PART.ARM_R:
        return [0, -9.5, 8];
      case PART.FOREARM_L:
        return [0, 11, -2];
      case PART.FOREARM_R:
        return [0, -11, -2];
      case PART.THIGH_L:
        return [0, 4.5, -9];
      case PART.THIGH_R:
        return [0, -4.5, -9];
      case PART.CALF_L:
        return [0, 5, -18];
      case PART.CALF_R:
        return [0, -5, -18];
      case PART.FOOT_L:
        return [0, 5, -23];
      case PART.FOOT_R:
        return [0, -5, -23];
      default:
        return [0, 0, 5];
    }
  }

  function zoneToPart(zone) {
    switch (zone) {
      case PART.HEAD:
        return PART.HEAD;
      case PART.ARM_L:
      case PART.FOREARM_L:
        return PART.ARM_L;
      case PART.ARM_R:
      case PART.FOREARM_R:
        return PART.ARM_R;
      case PART.THIGH_L:
      case PART.CALF_L:
        return PART.THIGH_L;
      case PART.THIGH_R:
      case PART.CALF_R:
        return PART.THIGH_R;
      case PART.FOOT_L:
        return PART.THIGH_L;
      case PART.FOOT_R:
        return PART.THIGH_R;
      default:
        return PART.TORSO;
    }
  }

  // Pick a plausible hit zone. The demo does not carry Ghoul hits, so this is
  // an inference: use damageLoc when the server happened to leave it set, then
  // bias by the damage-direction bracket and the hit size.
  function chooseZone(damage, bracket, loc, seed, index) {
    if (loc & CLDAM.HEAD) return PART.HEAD;
    if (loc & CLDAM.TORSO) return PART.TORSO;
    if (loc & CLDAM.L_ARM) return rand01(seed, index + 11) < 0.5 ? PART.ARM_L : PART.FOREARM_L;
    if (loc & CLDAM.R_ARM) return rand01(seed, index + 12) < 0.5 ? PART.ARM_R : PART.FOREARM_R;
    if (loc & CLDAM.L_LEG) return rand01(seed, index + 13) < 0.5 ? PART.THIGH_L : PART.CALF_L;
    if (loc & CLDAM.R_LEG) return rand01(seed, index + 14) < 0.5 ? PART.THIGH_R : PART.CALF_R;

    const roll = rand01(seed, index + 3);
    const heavy = damage >= 70;
    if (bracket & BRACKET.ALL) {
      if (roll < (heavy ? 0.5 : 0.55)) return PART.TORSO;
      if (roll < (heavy ? 0.8 : 0.75)) return PART.HEAD;
      return roll < 0.9 ? (rand01(seed, index + 4) < 0.5 ? PART.ARM_L : PART.ARM_R) : (rand01(seed, index + 5) < 0.5 ? PART.THIGH_L : PART.THIGH_R);
    }
    if (bracket & BRACKET.LEFT) {
      if (roll < 0.35) return PART.ARM_L;
      if (roll < 0.65) return PART.THIGH_L;
      return roll < 0.8 ? PART.TORSO : PART.HEAD;
    }
    if (bracket & BRACKET.RIGHT) {
      if (roll < 0.35) return PART.ARM_R;
      if (roll < 0.65) return PART.THIGH_R;
      return roll < 0.8 ? PART.TORSO : PART.HEAD;
    }
    if (bracket & BRACKET.BOTTOM) {
      if (roll < 0.55) return rand01(seed, index + 6) < 0.5 ? PART.THIGH_L : PART.THIGH_R;
      return roll < 0.8 ? PART.TORSO : PART.HEAD;
    }
    if (bracket & BRACKET.TOP) {
      if (roll < 0.4) return PART.HEAD;
      if (roll < 0.8) return PART.TORSO;
      return rand01(seed, index + 7) < 0.5 ? PART.ARM_L : PART.ARM_R;
    }
    if (roll < (heavy ? 0.45 : 0.52)) return PART.TORSO;
    if (roll < (heavy ? 0.7 : 0.68)) return PART.HEAD;
    if (roll < 0.82) return rand01(seed, index + 8) < 0.5 ? PART.ARM_L : PART.ARM_R;
    return rand01(seed, index + 9) < 0.5 ? PART.THIGH_L : PART.THIGH_R;
  }

  function fallFromBracket(bracket, seed) {
    // The bracket only says which screen edge the hit came from. Fall away
    // from it, with a little jitter so repeated deaths do not look identical.
    const jitter = () => randRange(seed, 21, -0.14, 0.14);
    if (bracket & BRACKET.LEFT) return { pitch: 0, roll: -Math.PI / 2 + jitter() };
    if (bracket & BRACKET.RIGHT) return { pitch: 0, roll: Math.PI / 2 + jitter() };
    if (bracket & BRACKET.TOP) return { pitch: Math.PI / 2 + jitter(), roll: 0 };
    if (bracket & BRACKET.BOTTOM) return { pitch: -Math.PI / 2 + jitter(), roll: 0 };
    return { pitch: -Math.PI / 2 + jitter(), roll: 0 };
  }

  function woundLevel(accumulated) {
    if (accumulated <= 0) return 0;
    if (accumulated <= 100) return 1;
    if (accumulated <= 200) return 2;
    return 3;
  }

  // ---------------------------------------------------------------------
  // Piece templates. Each part is a primitive mesh plus a local transform
  // relative to the piece origin (the joint that was cut).
  // ---------------------------------------------------------------------
  function limbPart(mesh, x, y, z, sx, sy, sz) {
    return { mesh, t: [x, y, z], s: [sx, sy, sz] };
  }

  function pieceTemplate(kind) {
    switch (kind) {
      case "head":
        return {
          floorOffset: 4.5,
          parts: [limbPart("head", 0, 0, 0, 5.5, 5.0, 5.5)],
        };
      case "gore":
        return {
          floorOffset: 2.5,
          parts: [limbPart("head", 0, 0, 0, 4.5, 3.5, 4.5)],
        };
      case "goreBig":
        return {
          floorOffset: 4.0,
          parts: [
            limbPart("head", 0, 0, 0, 7.5, 6.0, 7.5),
            limbPart("head", 4, 2, 1, 4.5, 3.5, 4.5),
          ],
        };
      case "torso":
        return {
          floorOffset: 6.0,
          parts: [limbPart("torso", 0, 0, 10, 15, 9, 20)],
        };
      case "armL":
      case "armR":
        return {
          floorOffset: 2.4,
          parts: [
            limbPart("limb", 0, 0, 0, 2.25, 2.1, UPPER_ARM),
            limbPart("limb", 0, 0, -UPPER_ARM, 1.8, 1.75, FOREARM),
            limbPart("box", 0, 0, -UPPER_ARM - FOREARM - 1.4, 3.2, 3.0, 3.2),
          ],
        };
      case "forearmL":
      case "forearmR":
        return {
          floorOffset: 2.0,
          parts: [
            limbPart("limb", 0, 0, 0, 1.8, 1.75, FOREARM),
            limbPart("box", 0, 0, -FOREARM - 1.4, 3.2, 3.0, 3.2),
          ],
        };
      case "thighL":
      case "thighR":
        return {
          floorOffset: 2.8,
          parts: [
            limbPart("limb", 0, 0, 0, 2.7, 2.5, THIGH_LEN),
            limbPart("limb", 0, 0, -THIGH_LEN, 2.15, 2.05, CALF_LEN),
            limbPart("box", 2.6, 0, -THIGH_LEN - CALF_LEN - 0.05, 6.5, 4.2, 2.0),
          ],
        };
      case "calfL":
      case "calfR":
        return {
          floorOffset: 2.2,
          parts: [
            limbPart("limb", 0, 0, 0, 2.15, 2.05, CALF_LEN),
            limbPart("box", 2.6, 0, -CALF_LEN - 0.05, 6.5, 4.2, 2.0),
          ],
        };
      case "weapon":
        return {
          floorOffset: 1.6,
          parts: [
            limbPart("box", 0, 0, 0, 14, 2.5, 3),
            limbPart("box", 10, 0, 0.4, 9, 1.2, 1.2),
            limbPart("box", -8, 0, -0.5, 5, 2.0, 2.5),
          ],
        };
      default:
        return {
          floorOffset: 2.5,
          parts: [limbPart("head", 0, 0, 0, 4.5, 3.5, 4.5)],
        };
    }
  }

  // ---------------------------------------------------------------------
  // Piece physics. Samples are precomputed so arbitrary timeline seeks are
  // deterministic and cheap.
  // ---------------------------------------------------------------------
  function simulatePiece(piece) {
    const dt = 0.05;
    const samples = [];
    const gravity = 800;
    const floor = piece.groundZ + piece.floorOffset;
    let x = piece.origin[0];
    let y = piece.origin[1];
    let z = piece.origin[2];
    let vx = piece.velocity[0];
    let vy = piece.velocity[1];
    let vz = piece.velocity[2];
    let yaw = piece.angles[1];
    let pitch = piece.angles[0];
    let roll = piece.angles[2];
    let spinYaw = piece.spin[1];
    let spinPitch = piece.spin[0];
    let spinRoll = piece.spin[2];
    let landed = false;
    let settleTime = -1;
    let bounce = 0;

    for (let i = 0; i <= 200; i++) {
      const time = i * dt;
      samples.push({ time, x, y, z, yaw, pitch, roll });
      if (settleTime >= 0) break;

      vz -= gravity * dt;
      x += vx * dt;
      y += vy * dt;
      z += vz * dt;

      if (z <= floor) {
        z = floor;
        if (!landed) {
          landed = true;
          piece.landing = {
            timeMs: piece.spawnTime + time * 1000,
            point: [x, y, z],
          };
        }
        if (Math.abs(vz) > 45 && bounce < 3) {
          vz = -vz * 0.28;
          bounce++;
        } else {
          vz = 0;
        }
        vx *= 0.62;
        vy *= 0.62;
        spinYaw *= 0.55;
        spinPitch *= 0.55;
        spinRoll *= 0.55;
        if (Math.abs(vz) < 12 && Math.hypot(vx, vy) < 18) {
          settleTime = time + dt;
          vx = 0;
          vy = 0;
          vz = 0;
          // Lie flat: a limb is a vertical column in local space, so a
          // quarter turn puts its long axis on the floor.
          pitch = Math.PI / 2;
          roll = 0;
          spinYaw = 0;
          spinPitch = 0;
          spinRoll = 0;
        }
      }

      yaw += spinYaw * dt;
      pitch += spinPitch * dt;
      roll += spinRoll * dt;
    }
    // Ensure the final settled sample is present.
    if (samples[samples.length - 1].time < 10) {
      samples.push({ time: 10, x, y, z, yaw, pitch, roll });
    }
    piece.samples = samples;
  }

  function samplePiece(piece, timeMs) {
    const age = Math.max(0, (timeMs - piece.spawnTime) / 1000);
    const samples = piece.samples;
    if (!samples || !samples.length) return null;
    if (age <= samples[0].time) return samples[0];
    const last = samples[samples.length - 1];
    if (age >= last.time) return last;
    let lo = 0;
    let hi = samples.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (samples[mid].time <= age) lo = mid + 1;
      else hi = mid - 1;
    }
    const a = samples[Math.max(0, hi)];
    const b = samples[Math.min(samples.length - 1, hi + 1)];
    const span = b.time - a.time;
    const alpha = span > 0 ? (age - a.time) / span : 0;
    return {
      x: lerp(a.x, b.x, alpha),
      y: lerp(a.y, b.y, alpha),
      z: lerp(a.z, b.z, alpha),
      yaw: lerp(a.yaw, b.yaw, alpha),
      pitch: lerp(a.pitch, b.pitch, alpha),
      roll: lerp(a.roll, b.roll, alpha),
    };
  }

  // ---------------------------------------------------------------------
  // Timeline construction.
  // ---------------------------------------------------------------------
  function buildTrack(slot, frames) {
    const track = {
      slot,
      frames,
      motion: [],
      hits: [],
      deaths: [],
      corpseGibs: [],
      respawns: [],
      events: [],
      pieces: [],
      pools: [],
      bursts: [],
      flashes: [],
      initialDead: false,
      seed: hash32(0x51ed270b ^ slot),
    };

    const sorted = frames.slice().sort((a, b) => a.timeMs - b.timeMs);
    track.frames = sorted;

    let previous = null;
    let previousHealth = null;
    let distance = 0;
    let hitIndex = 0;
    let woundDamage = Object.create(null);
    let currentDeath = null;
    let dead = false;
    let gibbed = false;
    let missing = new Set();

    const stateEvents = track.events;
    const pushEvent = (event) => stateEvents.push(event);

    for (let i = 0; i < sorted.length; i++) {
      const frame = sorted[i];
      const timeMs = frame.timeMs;
      const health = healthOf(frame);
      const origin = bodyOrigin(frame);
      const speed = motionSpeed(frame);
      const seed = makeSeed(slot, timeMs, i + 1);

      // Walk-cycle distance; ignore teleports and respawn jumps.
      if (previous) {
        const delta = Math.hypot(
          origin[0] - bodyOrigin(previous)[0],
          origin[1] - bodyOrigin(previous)[1]
        );
        if (delta < 220) distance += delta;
        else distance = 0;
      }
      track.motion.push({ timeMs, distance, speed });

      if (previousHealth == null) {
        if (health <= 0) {
          // A recording can start after the player died. Treat it as a
          // corpse that was already on the ground.
          dead = true;
          track.initialDead = true;
          currentDeath = {
            timeMs: timeMs - 1000,
            frameIndex: i,
            origin: origin.slice(),
            yaw: bodyYaw(frame),
            bracket: bracketOf(frame),
            damage: 0,
            healthAfter: health,
            gib: health <= -50,
            headExploded: false,
            severs: [],
            initial: true,
            seed,
          };
          track.deaths.push(currentDeath);
          gibbed = currentDeath.gib;
          pushEvent({
            timeMs: currentDeath.timeMs,
            type: "death",
            death: currentDeath,
          });
        }
      } else {
        const damage = previousHealth - health;
        if (damage > 0) {
          const loc = damageLocOf(frame);
          const bracket = bracketOf(frame);
          const zone = chooseZone(damage, bracket, loc, seed, hitIndex);
          const lethal = previousHealth > 0 && health <= 0;
          const corpse = previousHealth <= 0;
          track.hits.push({
            timeMs,
            frameIndex: i,
            damage,
            zone,
            bracket,
            lethal,
            corpse,
            healthBefore: previousHealth,
            healthAfter: health,
            seed,
          });
          track.flashes.push({ timeMs, amount: damage });

          // Wound accumulation: SPEC-721 level thresholds 1..100/101..200/>200.
          const part = zoneToPart(zone);
          woundDamage[part] = (woundDamage[part] || 0) + damage;
          const level = woundLevel(woundDamage[part]);
          const previousLevel = woundDamage[part + ":shown"] || 0;
          if (level > previousLevel) {
            woundDamage[part + ":shown"] = level;
            pushEvent({ timeMs, type: "wound", part, level });
          }

          if (lethal) {
            const parts = [];
            const spawnParts = [];
            let gib = false;
            let headExploded = false;

            // Approximate SPEC-721 rule 8: explosive damage below -50 or a
            // huge overkill leaves no body. Without the server damage flags,
            // large recorded damage is the best available signal.
            if (
              health <= -750 ||
              (health <= -50 && damage >= 90) ||
              damage >= 170
            ) {
              gib = true;
            } else if (damage >= 48 || (woundDamage[part] || 0) > 500) {
              if (part === PART.HEAD && damage >= 55) {
                headExploded = true;
                parts.push(...SEVER_CHAINS.head);
              } else {
                const chain = SEVER_CHAINS[part] || SEVER_CHAINS.torso;
                parts.push(...chain);
                spawnParts.push(part);
              }
            }

            for (const p of parts) if (!missing.has(p)) missing.add(p);
            if (gib) gibbed = true;

            const death = {
              timeMs,
              frameIndex: i,
              origin: origin.slice(),
              yaw: bodyYaw(frame),
              bracket,
              damage,
              healthAfter: health,
              gib,
              headExploded,
              severs: parts,
              spawnParts,
              initial: false,
              seed,
            };
            track.deaths.push(death);
            currentDeath = death;
            dead = true;
            pushEvent({
              timeMs,
              type: "death",
              death,
            });
            if (parts.length) {
              pushEvent({
                timeMs: timeMs + 1,
                type: "sever",
                parts,
              });
            }
            if (gib) pushEvent({ timeMs: timeMs + 1, type: "gib" });
          } else if (corpse && !gibbed && damage >= 90) {
            // Corpse blown apart by a later hit.
            gibbed = true;
            const corpseGib = {
              timeMs,
              frameIndex: i,
              origin: origin.slice(),
              yaw: bodyYaw(frame),
              bracket,
              damage,
              seed,
            };
            track.corpseGibs.push(corpseGib);
            pushEvent({
              timeMs,
              type: "gib",
              origin: origin.slice(),
              seed,
              damage,
            });
          }
        }

        if (previousHealth > 0 && health <= 0 && !dead) {
          // Death without a visible health drop (e.g. the first death frame
          // was clipped). Keep the state consistent.
          const bracket = bracketOf(frame);
          const death = {
            timeMs,
            frameIndex: i,
            origin: origin.slice(),
            yaw: bodyYaw(frame),
            bracket,
            damage: 0,
            healthAfter: health,
            gib: false,
            headExploded: false,
            severs: [],
            initial: false,
            seed,
          };
          track.deaths.push(death);
          currentDeath = death;
          dead = true;
          pushEvent({ timeMs, type: "death", death });
        }

        if (previousHealth <= 0 && health > 0) {
          if (currentDeath) currentDeath.respawnTime = timeMs;
          dead = false;
          gibbed = false;
          missing = new Set();
          woundDamage = Object.create(null);
          pushEvent({ timeMs, type: "respawn" });
          track.respawns.push({ timeMs, frameIndex: i });
        }
      }

      previous = frame;
      previousHealth = health;
    }

    // Post-process: effects, ground heights, pieces and pools.
    buildEffects(track);
    return track;
  }

  function deathGroundZ(track, death) {
    let ground = death.origin[2] + FEET_Z;
    const frames = track.frames;
    for (let i = death.frameIndex; i < frames.length; i++) {
      const frame = frames[i];
      if (i > death.frameIndex && healthOf(frame) > 0) break;
      const z = bodyOrigin(frame)[2] + FEET_Z;
      if (z < ground) ground = z;
    }
    // Do not chase a body all the way into the void.
    const minimum = death.origin[2] + FEET_Z - 220;
    return Math.max(ground, minimum);
  }

  function buildEffects(track) {
    for (const death of track.deaths) {
      death.groundZ = deathGroundZ(track, death);
      const endTime =
        death.respawnTime != null ? death.respawnTime + 2500 : Infinity;
      const seed = death.seed;
      const deathEnd = death.respawnTime != null ? death.respawnTime : Infinity;

      addPool(track, {
        timeMs: death.timeMs + 120,
        x: death.origin[0],
        y: death.origin[1],
        z: death.groundZ + 0.2,
        radius: death.gib ? 38 : 20,
        growMs: death.gib ? 1600 : 2600,
        alpha: death.gib ? 0.62 : 0.5,
        endTime: deathEnd,
        seed,
      });

      if (death.gib) {
        spawnBurst(track, {
          timeMs: death.timeMs,
          origin: [death.origin[0], death.origin[1], death.origin[2] + 6],
          dir: [0, 0, 1],
          count: 150,
          speed: 155,
          spread: 120,
          size: 1.1,
          life: 2.2,
          groundZ: death.groundZ,
          seed,
        });
        spawnGibPieces(track, death, endTime);
      } else if (death.headExploded) {
        const head = bodyPoint(
          { es: { origin: death.origin, angles: [0, death.yaw, 0] }, ps: null },
          [0, 0, 22]
        );
        spawnBurst(track, {
          timeMs: death.timeMs,
          origin: head,
          dir: [0, 0, 1],
          count: 100,
          speed: 145,
          spread: 90,
          size: 1.0,
          life: 1.8,
          groundZ: death.groundZ,
          seed,
        });
        spawnPiece(track, {
          kind: "gore",
          timeMs: death.timeMs,
          origin: head,
          velocity: [
            randRange(seed, 31, -80, 80),
            randRange(seed, 32, -80, 80),
            randRange(seed, 33, 160, 260),
          ],
          yaw: death.yaw + randRange(seed, 34, -40, 40),
          groundZ: death.groundZ,
          endTime,
          color: BLOOD,
          seed,
        });
      } else if (death.spawnParts && death.spawnParts.length) {
        const strong = clamp(death.damage / 90, 0.5, 1.8);
        for (const part of death.spawnParts) {
          if (
            part === PART.HAND_L ||
            part === PART.HAND_R ||
            part === PART.FOOT_L ||
            part === PART.FOOT_R
          )
            continue;
          const chain = SEVER_CHAINS[part] || [part];
          const kind = chain[0];
          if (!PIECE_KINDS.has(kind)) continue;
          const local = zoneLocal(kind);
          const origin = bodyPoint(
            { es: { origin: death.origin, angles: [0, death.yaw, 0] }, ps: null },
            local
          );
          const away = Math.atan2(local[1], local[0]) + death.yaw * (Math.PI / 180);
          spawnPiece(track, {
            kind,
            timeMs: death.timeMs,
            origin,
            velocity: [
              Math.cos(away) * randRange(seed, 40, 50, 90) * strong +
                randRange(seed, 41, -35, 35),
              Math.sin(away) * randRange(seed, 42, 50, 90) * strong +
                randRange(seed, 43, -35, 35),
              randRange(seed, 44, 150, 250) * strong,
            ],
            yaw: death.yaw + randRange(seed, 45, -30, 30),
            groundZ: death.groundZ,
            endTime,
            color: null,
            seed,
          });
          spawnBurst(track, {
            timeMs: death.timeMs,
            origin,
            dir: [Math.cos(away), Math.sin(away), 0.5],
            count: 36,
            speed: 105,
            spread: 65,
            size: 0.9,
            life: 1.3,
            groundZ: death.groundZ,
            seed: makeSeed(track.slot, death.timeMs, 100 + part.length),
          });
        }
      } else {
        spawnBurst(track, {
          timeMs: death.timeMs,
          origin: [death.origin[0], death.origin[1], death.origin[2] + 8],
          dir: [0, 0, 1],
          count: 42,
          speed: 90,
          spread: 55,
          size: 0.8,
          life: 1.2,
          groundZ: death.groundZ,
          seed,
        });
      }

      // The player's dummy rifle is dropped on death.
      if (!death.initial && !death.gib) {
        const hand = bodyPoint(
          { es: { origin: death.origin, angles: [0, death.yaw, 0] }, ps: null },
          [8, -5, 9]
        );
        spawnPiece(track, {
          kind: "weapon",
          timeMs: death.timeMs,
          origin: hand,
          velocity: [
            randRange(seed, 51, -30, 30),
            randRange(seed, 52, -30, 30),
            randRange(seed, 53, 80, 150),
          ],
          yaw: death.yaw + randRange(seed, 54, -90, 90),
          groundZ: death.groundZ,
          endTime: death.respawnTime != null ? death.respawnTime : Infinity,
          color: GUNMETAL,
          seed,
        });
      }
    }

    // A corpse can be blown apart by a later hit even though it was already
    // dead when the recording caught it.
    for (const gib of track.corpseGibs) {
      gib.groundZ = deathGroundZ(track, gib);
      const seed = gib.seed;
      addPool(track, {
        timeMs: gib.timeMs + 100,
        x: gib.origin[0],
        y: gib.origin[1],
        z: gib.groundZ + 0.2,
        radius: 34,
        growMs: 1400,
        alpha: 0.62,
        endTime: Infinity,
        seed,
      });
      spawnBurst(track, {
        timeMs: gib.timeMs,
        origin: [gib.origin[0], gib.origin[1], gib.groundZ + 5],
        dir: [0, 0, 1],
        count: 120,
        speed: 140,
        spread: 110,
        size: 1.0,
        life: 2.0,
        groundZ: gib.groundZ,
        seed,
      });
      spawnGibPieces(track, gib, Infinity);
    }

    // Each damage event gets a small blood burst at the inferred hit area.
    for (const hit of track.hits) {
      if (!Number.isFinite(hit.damage) || hit.damage <= 0) continue;
      const death = track.deaths.find(
        (candidate) => candidate.timeMs === hit.timeMs
      );
      const groundZ = death
        ? death.groundZ
        : bodyOrigin(track.frames[hit.frameIndex])[2] + FEET_Z;
      const local = zoneLocal(hit.zone);
      const origin = bodyPoint(track.frames[hit.frameIndex], local);
      const away = Math.atan2(local[1], local[0]);
      const dir = [
        Math.cos(away) * (hit.bracket & BRACKET.LEFT ? 0.6 : 0.15),
        Math.sin(away) * (hit.bracket & BRACKET.RIGHT ? 0.6 : 0.15),
        0.5,
      ];
      spawnBurst(track, {
        timeMs: hit.timeMs,
        origin,
        dir,
        count: clamp(Math.round(8 + hit.damage / 4), 8, 48),
        speed: clamp(50 + hit.damage * 1.4, 50, 170),
        spread: 45,
        size: clamp(0.4 + hit.damage / 180, 0.4, 1.3),
        life: 0.9 + rand01(hit.seed, 63) * 0.6,
        groundZ,
        seed: hit.seed,
      });
    }

    track.pieces.sort((a, b) => a.spawnTime - b.spawnTime);
    track.pools.sort((a, b) => a.timeMs - b.timeMs);
    track.bursts.sort((a, b) => a.timeMs - b.timeMs);
    track.events.sort((a, b) => a.timeMs - b.timeMs);
  }

  const PIECE_KINDS = new Set([
    "head",
    "torso",
    "armL",
    "armR",
    "forearmL",
    "forearmR",
    "thighL",
    "thighR",
    "calfL",
    "calfR",
    "gore",
    "goreBig",
    "weapon",
  ]);

  function spawnGibPieces(track, death, endTime) {
    const seed = death.seed;
    // SPEC-721 rule 8: at most two flying pieces per gib, head never becomes a
    // piece. We add a few smaller settled chunks to make the pile readable.
    const order = [
      PART.ARM_L,
      PART.ARM_R,
      PART.FOREARM_L,
      PART.FOREARM_R,
      PART.THIGH_L,
      PART.THIGH_R,
      PART.CALF_L,
      PART.CALF_R,
    ];
    let flying = 0;
    for (let i = 0; i < order.length && flying < 2; i++) {
      const part = order[i];
      if (rand01(seed, 70 + i) < 0.5) continue;
      const local = zoneLocal(part);
      const origin = bodyPoint(
        { es: { origin: death.origin, angles: [0, death.yaw, 0] }, ps: null },
        local
      );
      const dir = [
        local[0] + randRange(seed, 80 + i, -1.2, 1.2),
        local[1] + randRange(seed, 90 + i, -1.2, 1.2),
        0.4 + randRange(seed, 100 + i, 0.2, 1.2),
      ];
      const length = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      const speed = randRange(seed, 110 + i, 120, 210);
      spawnPiece(track, {
        kind: part,
        timeMs: death.timeMs,
        origin,
        velocity: [
          (dir[0] / length) * speed,
          (dir[1] / length) * speed,
          (dir[2] / length) * speed + 80,
        ],
        yaw: death.yaw + randRange(seed, 120 + i, -60, 60),
        groundZ: death.groundZ,
        endTime,
        color: null,
        seed: makeSeed(seed, i, 5),
      });
      flying++;
    }

    // Small chunks that settle around the body.
    for (let i = 0; i < 7; i++) {
      const angle = randRange(seed, 140 + i, 0, Math.PI * 2);
      const radius = randRange(seed, 150 + i, 8, 44);
      const kind = i === 0 ? "goreBig" : "gore";
      spawnPiece(track, {
        kind,
        timeMs: death.timeMs + 40,
        origin: [
          death.origin[0] + Math.cos(angle) * radius,
          death.origin[1] + Math.sin(angle) * radius,
          death.groundZ + randRange(seed, 160 + i, 4, 22),
        ],
        velocity: [
          randRange(seed, 170 + i, -30, 30),
          randRange(seed, 180 + i, -30, 30),
          randRange(seed, 190 + i, 10, 70),
        ],
        yaw: randRange(seed, 200 + i, 0, 360),
        groundZ: death.groundZ,
        endTime,
        color: BLOOD_DARK,
        seed: makeSeed(seed, i, 6),
      });
    }
  }

  function spawnPiece(track, options) {
    const template = pieceTemplate(options.kind);
    const seed = options.seed;
    const groundZ = options.groundZ;
    const origin = options.origin;
    const yaw = options.yaw;
    const piece = {
      kind: options.kind,
      template,
      spawnTime: options.timeMs,
      // Keep a long recording from growing an unbounded pile of old pieces.
      endTime: Math.min(
        options.endTime == null ? Infinity : options.endTime,
        options.timeMs + 30000
      ),
      origin: origin.slice(),
      velocity: options.velocity.slice(),
      angles: [
        randRange(seed, 1, 0, Math.PI),
        (yaw * Math.PI) / 180,
        randRange(seed, 2, 0, Math.PI * 2),
      ],
      spin: [
        -150 * (Math.PI / 180) + randRange(seed, 3, -80, 80),
        randRange(seed, 4, -100, 100) * (Math.PI / 180),
        randRange(seed, 5, -120, 120) * (Math.PI / 180),
      ],
      groundZ,
      floorOffset: template.floorOffset,
      color: options.color || null,
      seed,
      landing: null,
    };
    simulatePiece(piece);
    track.pieces.push(piece);
    if (piece.landing && options.kind !== "weapon") {
      const blood = options.kind.startsWith("gore");
      spawnBurst(track, {
        timeMs: piece.landing.timeMs,
        origin: piece.landing.point,
        dir: [0, 0, 1],
        count: blood ? 12 : 8,
        speed: 40,
        spread: 35,
        size: 0.5,
        life: 0.8,
        groundZ,
        seed: makeSeed(seed, 9, options.kind.length),
      });
    }
  }

  function addPool(track, pool) {
    track.pools.push(pool);
  }

  function spawnBurst(track, burst) {
    track.bursts.push(burst);
  }

  // ---------------------------------------------------------------------
  // Sampling.
  // ---------------------------------------------------------------------
  function applyEvents(track, timeMs) {
    const state = {
      dead: false,
      gibbed: false,
      missing: new Set(),
      wounds: Object.create(null),
      deathTime: -Infinity,
      death: null,
      lastHitTime: -Infinity,
      lastBracket: 0,
    };
    for (const event of track.events) {
      if (event.timeMs > timeMs) break;
      if (event.type === "death") {
        state.dead = true;
        state.death = event.death;
        state.deathTime = event.death.timeMs;
        state.lastBracket = event.death.bracket;
        if (event.death.gib) state.gibbed = true;
        for (const part of event.death.severs) state.missing.add(part);
      } else if (event.type === "sever") {
        for (const part of event.parts) state.missing.add(part);
      } else if (event.type === "gib") {
        state.gibbed = true;
      } else if (event.type === "respawn") {
        state.dead = false;
        state.gibbed = false;
        state.missing = new Set();
        state.wounds = Object.create(null);
        state.deathTime = -Infinity;
        state.death = null;
      } else if (event.type === "wound") {
        const previous = state.wounds[event.part] || 0;
        if (event.level > previous) state.wounds[event.part] = event.level;
      }
    }
    for (const hit of track.hits) {
      if (hit.timeMs > timeMs) break;
      state.lastHitTime = hit.timeMs;
      state.lastBracket = hit.bracket;
    }
    return state;
  }

  function sampleMotion(track, timeMs) {
    const motion = track.motion;
    if (!motion.length) return { distance: 0, speed: 0 };
    let lo = 0;
    let hi = motion.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (motion[mid].timeMs <= timeMs) lo = mid + 1;
      else hi = mid - 1;
    }
    const a = motion[Math.max(0, hi)];
    const dt = Math.max(0, (timeMs - a.timeMs) / 1000);
    return {
      distance: a.distance + a.speed * dt,
      speed: a.speed,
    };
  }

  function tintFor(color, level) {
    if (!level) return color;
    const f = Math.min(0.7, level * 0.24);
    return [
      lerp(color[0], BLOOD[0], f),
      lerp(color[1], BLOOD[1], f),
      lerp(color[2], BLOOD[2], f),
    ];
  }

  function isMissing(state, part) {
    if (state.gibbed) return true;
    if (state.missing.has(part)) return true;
    if (part === PART.HAND_L && state.missing.has(PART.ARM_L)) return true;
    if (part === PART.HAND_R && state.missing.has(PART.ARM_R)) return true;
    if (part === PART.FOREARM_L && state.missing.has(PART.ARM_L)) return true;
    if (part === PART.FOREARM_R && state.missing.has(PART.ARM_R)) return true;
    if (part === PART.CALF_L && state.missing.has(PART.THIGH_L)) return true;
    if (part === PART.CALF_R && state.missing.has(PART.THIGH_R)) return true;
    if (part === PART.FOOT_L && state.missing.has(PART.THIGH_L)) return true;
    if (part === PART.FOOT_R && state.missing.has(PART.THIGH_R)) return true;
    if (
      state.missing.has(PART.TORSO) &&
      (part === PART.HEAD || part === PART.ARM_L || part === PART.ARM_R)
    )
      return true;
    return false;
  }

  function buildBodyDraws(frame, timeMs, state, motion, color) {
    const draws = [];
    if (state.gibbed || !frame || !frame.ps) return draws;

    const origin = bodyOrigin(frame);
    const yaw = (bodyYaw(frame) * Math.PI) / 180;
    const dead = state.dead;
    const run = clamp((motion.speed - 20) / 220, 0, 1);
    const phase = (motion.distance / 34) * Math.PI * 2;
    const swing = dead ? 0 : Math.sin(phase) * (0.06 + 0.55 * run);
    const idle = dead ? 0 : Math.sin((timeMs / 1000) * 1.7) * 0.018;
    const lean = dead ? 0 : 0.025 + 0.13 * run + idle;

    let deathT = 0;
    let fallPitch = 0;
    let fallRoll = 0;
    if (dead && state.death) {
      const age = Math.max(0, timeMs - state.deathTime) / 1000;
      deathT = easeOutCubic(age / 0.5);
      const fall = fallFromBracket(state.death.bracket, state.death.seed);
      fallPitch = fall.pitch * deathT;
      fallRoll = fall.roll * deathT;
      // Small settle bounce after the body reaches the floor.
      if (age > 0.5 && age < 0.9) {
        const b = (age - 0.5) / 0.4;
        fallPitch += Math.sin(b * Math.PI) * 0.035 * Math.sign(fallPitch || 1);
        fallRoll += Math.sin(b * Math.PI) * 0.035 * Math.sign(fallRoll || 1);
      }
    }

    // Lift the fallen body by roughly half its thickness so a 90 degree
    // topple rests on the floor instead of sinking through it.
    const groundLift = dead
      ? deathT * (Math.abs(fallRoll) > 0.1 ? 5.5 : 3.8)
      : 0;
    const root = multiplyAll(
      translation(origin[0], origin[1], origin[2] + groundLift),
      rotationZ(yaw),
      translation(0, 0, FEET_Z),
      multiplyAll(rotationY(fallPitch), rotationX(fallRoll)),
      translation(0, 0, -FEET_Z)
    );
    const hips = multiply(root, translation(0, 0, HIP_Z));
    const torso = multiply(hips, rotationY(lean));

    const k = dead ? deathT : 0;
    const legSplay = 0.18 * k;
    const armSplay = 0.5 * k;
    const kneeBendL = dead
      ? 0.25 * k
      : Math.max(0, Math.sin(phase + Math.PI * 0.4)) * (0.18 + 0.75 * run);
    const kneeBendR = dead
      ? 0.25 * k
      : Math.max(0, Math.sin(phase + Math.PI * 0.4 + Math.PI)) *
        (0.18 + 0.75 * run);
    const armSwingL = dead ? 0 : swing * 0.65;
    const armSwingR = dead ? 0 : -swing * 0.65;
    const elbowL = dead ? 0.15 * k : 0.12 + 0.55 * run;
    const elbowR = dead ? 0.15 * k : 0.12 + 0.55 * run;
    const headTurn = dead
      ? 0
      : clamp(
          ((frame.ps.viewangles[1] || 0) - bodyYaw(frame)) * (Math.PI / 180),
          -1.0,
          1.0
        );

    const hipL = multiply(hips, translation(0, 4.5, 0));
    const hipR = multiply(hips, translation(0, -4.5, 0));
    const thighL = multiplyAll(
      hipL,
      rotationY(-swing + (dead ? 0.12 * k : 0)),
      rotationX(-legSplay)
    );
    const thighR = multiplyAll(
      hipR,
      rotationY(swing - (dead ? 0.12 * k : 0)),
      rotationX(legSplay)
    );
    const kneeL = multiply(thighL, translation(0, 0, -THIGH_LEN));
    const kneeR = multiply(thighR, translation(0, 0, -THIGH_LEN));
    const calfL = multiply(kneeL, rotationY(kneeBendL));
    const calfR = multiply(kneeR, rotationY(kneeBendR));
    const ankleL = multiply(calfL, translation(0, 0, -CALF_LEN));
    const ankleR = multiply(calfR, translation(0, 0, -CALF_LEN));
    const footL = multiply(ankleL, rotationY(-0.08 + swing * 0.2));
    const footR = multiply(ankleR, rotationY(-0.08 - swing * 0.2));

    const shoulderL = multiply(torso, translation(0, SHOULDER_Y, SHOULDER_Z));
    const shoulderR = multiply(torso, translation(0, -SHOULDER_Y, SHOULDER_Z));
    const armL = multiplyAll(
      shoulderL,
      rotationY(-armSwingL),
      rotationX(-armSplay)
    );
    const armR = multiplyAll(
      shoulderR,
      rotationY(armSwingR),
      rotationX(armSplay)
    );
    const elbowLJoint = multiply(armL, translation(0, 0, -UPPER_ARM));
    const elbowRJoint = multiply(armR, translation(0, 0, -UPPER_ARM));
    const forearmL = multiply(elbowLJoint, rotationY(-elbowL));
    const forearmR = multiply(elbowRJoint, rotationY(-elbowR));
    const wristL = multiply(forearmL, translation(0, 0, -FOREARM));
    const wristR = multiply(forearmR, translation(0, 0, -FOREARM));

    const neck = multiply(torso, translation(0, 0, 20));
    const head = multiply(neck, rotationZ(headTurn));
    const headCenter = multiply(head, translation(0, 0, HEAD_Z - 20));

    const base = color || [0.72, 0.74, 0.78];
    const dark = [base[0] * 0.42, base[1] * 0.42, base[2] * 0.42];
    const boot = [0.13, 0.12, 0.11];
    const add = (mesh, matrix, shade, levelPart) => {
      const tint = tintFor(shade, state.wounds[levelPart] || 0);
      draws.push({ mesh, matrix, color: tint });
    };

    if (!isMissing(state, PART.THIGH_L)) {
      add(
        "limb",
        multiply(thighL, scaling(2.7, 2.5, THIGH_LEN)),
        base,
        PART.THIGH_L
      );
      if (!isMissing(state, PART.CALF_L)) {
        add("limb", multiply(calfL, scaling(2.15, 2.05, CALF_LEN)), base, PART.THIGH_L);
        if (!isMissing(state, PART.FOOT_L))
          add(
            "box",
            multiplyAll(
              ankleL,
              translation(2.6, 0, -0.05),
              scaling(6.5, 4.2, 2.0)
            ),
            boot,
            PART.THIGH_L
          );
      }
    }
    if (!isMissing(state, PART.THIGH_R)) {
      add(
        "limb",
        multiply(thighR, scaling(2.7, 2.5, THIGH_LEN)),
        base,
        PART.THIGH_R
      );
      if (!isMissing(state, PART.CALF_R)) {
        add("limb", multiply(calfR, scaling(2.15, 2.05, CALF_LEN)), base, PART.THIGH_R);
        if (!isMissing(state, PART.FOOT_R))
          add(
            "box",
            multiplyAll(
              ankleR,
              translation(2.6, 0, -0.05),
              scaling(6.5, 4.2, 2.0)
            ),
            boot,
            PART.THIGH_R
          );
      }
    }

    if (!isMissing(state, PART.TORSO)) {
      add("torso", multiply(torso, multiply(translation(0, 0, 10), scaling(15, 9, TORSO_LEN))), base, PART.TORSO);
      // Vest and belt are separate primitives so hits can tint the torso.
      add(
        "torso",
        multiplyAll(torso, translation(0, 0, 12.5), scaling(15.6, 9.6, 9.5)),
        dark,
        PART.TORSO
      );
      add(
        "box",
        multiplyAll(torso, translation(0, 0, 2), scaling(14, 9, 3)),
        [0.10, 0.09, 0.08],
        PART.TORSO
      );
    }

    if (!isMissing(state, PART.HEAD)) {
      add(
        "head",
        multiply(headCenter, scaling(5.6, 5.0, 5.7)),
        [base[0] * 1.05, base[1] * 1.05, base[2] * 1.05],
        PART.HEAD
      );
      // Visor, so the facing direction reads at distance.
      add(
        "box",
        multiplyAll(headCenter, translation(5.4, 0, 0.4), scaling(1.2, 7.2, 2.6)),
        [0.08, 0.10, 0.12],
        PART.HEAD
      );
      // Neck.
      add(
        "limb",
        multiplyAll(neck, translation(0, 0, 3.4), scaling(2.5, 2.4, 4.2)),
        base,
        PART.TORSO
      );
    }

    if (!isMissing(state, PART.ARM_L)) {
      add("limb", multiply(armL, scaling(2.25, 2.1, UPPER_ARM)), base, PART.ARM_L);
      if (!isMissing(state, PART.FOREARM_L)) {
        add("limb", multiply(forearmL, scaling(1.8, 1.75, FOREARM)), base, PART.ARM_L);
        if (!isMissing(state, PART.HAND_L))
          add(
            "box",
            multiplyAll(
              wristL,
              translation(0, 0, -1.4),
              scaling(3.2, 3.0, 3.2)
            ),
            base,
            PART.ARM_L
          );
      }
    }
    if (!isMissing(state, PART.ARM_R)) {
      add("limb", multiply(armR, scaling(2.25, 2.1, UPPER_ARM)), base, PART.ARM_R);
      if (!isMissing(state, PART.FOREARM_R)) {
        add("limb", multiply(forearmR, scaling(1.8, 1.75, FOREARM)), base, PART.ARM_R);
        if (!isMissing(state, PART.HAND_R))
          add(
            "box",
            multiplyAll(
              wristR,
              translation(0, 0, -1.4),
              scaling(3.2, 3.0, 3.2)
            ),
            base,
            PART.ARM_R
          );
      }
    }

    // Dummy rifle at the waist/chest. It follows the torso and drops as a
    // separate piece on death.
    if (!dead && !isMissing(state, PART.ARM_R) && !isMissing(state, PART.TORSO)) {
      const weapon = multiplyAll(
        torso,
        translation(7, -5, 10.5),
        rotationY(-0.08)
      );
      add("box", multiply(weapon, scaling(14, 2.5, 3)), GUNMETAL, PART.TORSO);
      add("box", multiplyAll(weapon, translation(10, 0, 0.4), scaling(9, 1.2, 1.2)), GUNMETAL, PART.TORSO);
      add("box", multiplyAll(weapon, translation(-8, 0, -0.5), scaling(5, 2.0, 2.5)), [0.10, 0.10, 0.11], PART.TORSO);
    }

    // Stumps: small blood-red caps where a part left the body.
    const stump = (matrix, size) => {
      draws.push({
        mesh: "head",
        matrix: multiplyAll(matrix, scaling(size, size, size * 0.55)),
        color: BLOOD,
      });
    };
    if (isMissing(state, PART.HEAD) && !state.gibbed)
      stump(multiply(neck, translation(0, 0, 2.5)), 4.5);
    if (isMissing(state, PART.ARM_L) && !state.gibbed)
      stump(multiply(shoulderL, translation(0, 0, -0.5)), 3.2);
    if (isMissing(state, PART.ARM_R) && !state.gibbed)
      stump(multiply(shoulderR, translation(0, 0, -0.5)), 3.2);
    if (isMissing(state, PART.FOREARM_L) && !state.gibbed)
      stump(multiply(elbowLJoint, translation(0, 0, -0.5)), 2.6);
    if (isMissing(state, PART.FOREARM_R) && !state.gibbed)
      stump(multiply(elbowRJoint, translation(0, 0, -0.5)), 2.6);
    if (isMissing(state, PART.THIGH_L) && !state.gibbed)
      stump(multiply(hipL, translation(0, 0, -0.5)), 3.4);
    if (isMissing(state, PART.THIGH_R) && !state.gibbed)
      stump(multiply(hipR, translation(0, 0, -0.5)), 3.4);
    if (isMissing(state, PART.CALF_L) && !state.gibbed)
      stump(multiply(kneeL, translation(0, 0, -0.5)), 2.8);
    if (isMissing(state, PART.CALF_R) && !state.gibbed)
      stump(multiply(kneeR, translation(0, 0, -0.5)), 2.8);

    return draws;
  }

  function pieceMatrix(sample) {
    return multiplyAll(
      translation(sample.x, sample.y, sample.z),
      rotationZ(sample.yaw),
      multiplyAll(rotationY(sample.pitch), rotationX(sample.roll))
    );
  }

  function pieceDrawsAt(track, timeMs, color) {
    const draws = [];
    for (const piece of track.pieces) {
      if (timeMs < piece.spawnTime || timeMs > piece.endTime) continue;
      const sample = samplePiece(piece, timeMs);
      if (!sample) continue;
      const world = pieceMatrix(sample);
      const pieceColor = piece.color || color || [0.72, 0.74, 0.78];
      for (const part of piece.template.parts) {
        const local = multiplyAll(
          translation(part.t[0], part.t[1], part.t[2]),
          scaling(part.s[0], part.s[1], part.s[2])
        );
        draws.push({
          mesh: part.mesh,
          matrix: multiply(world, local),
          color: pieceColor,
        });
      }
    }
    return draws;
  }

  function poolsAt(track, timeMs) {
    const out = [];
    for (const pool of track.pools) {
      if (timeMs < pool.timeMs || timeMs > pool.endTime) continue;
      const age = timeMs - pool.timeMs;
      const grow = clamp(age / Math.max(1, pool.growMs), 0, 1);
      const alpha = pool.alpha * clamp(age / 260, 0, 1);
      out.push({
        x: pool.x,
        y: pool.y,
        z: pool.z,
        radius: pool.radius * grow,
        alpha,
        seed: pool.seed,
      });
    }
    return out;
  }

  function particlesAt(track, timeMs) {
    const out = [];
    for (const burst of track.bursts) {
      const age = (timeMs - burst.timeMs) / 1000;
      if (age < 0 || age > burst.life) continue;
      const lifeAlpha = 1 - age / burst.life;
      const count = burst.count;
      for (let i = 0; i < count; i++) {
        const r1 = rand01(burst.seed, i * 7 + 1);
        const r2 = rand01(burst.seed, i * 7 + 2);
        const r3 = rand01(burst.seed, i * 7 + 3);
        const r4 = rand01(burst.seed, i * 7 + 4);
        const r5 = rand01(burst.seed, i * 7 + 5);
        const baseSpeed = burst.speed * (0.35 + r1 * 0.9);
        const spread = burst.spread || 40;
        const dir = burst.dir || [0, 0, 1];
        const vx = dir[0] * baseSpeed + (r2 - 0.5) * spread;
        const vy = dir[1] * baseSpeed + (r3 - 0.5) * spread;
        const vz = dir[2] * baseSpeed + r4 * spread * 0.9;
        const x = burst.origin[0] + vx * age;
        const y = burst.origin[1] + vy * age;
        const z = burst.origin[2] + vz * age - 0.5 * 800 * age * age;
        if (z < burst.groundZ + 0.4) continue;
        const size = burst.size * (0.55 + r5 * 0.9) * (1 + age * 0.35);
        out.push({
          x,
          y,
          z,
          size,
          color: r1 < 0.22 ? BLOOD_DARK : BLOOD,
          alpha: lifeAlpha * (0.5 + r2 * 0.35),
        });
      }
    }
    return out;
  }

  function damageFlashAt(track, timeMs) {
    if (!track) return 0;
    let last = null;
    for (const flash of track.flashes) {
      if (flash.timeMs <= timeMs) last = flash;
      else break;
    }
    if (!last) return 0;
    const age = timeMs - last.timeMs;
    if (age < 0 || age > 520) return 0;
    return clamp(last.amount / 70, 0.12, 0.85) * (1 - age / 520);
  }

  // ---------------------------------------------------------------------
  // Public timeline object.
  // ---------------------------------------------------------------------
  function Timeline(demo, tracks) {
    this.demo = demo;
    this.tracks = tracks;
  }

  Timeline.prototype.track = function (slot) {
    return this.tracks.get(slot) || null;
  };

  Timeline.prototype.stateAt = function (slot, timeMs) {
    const track = this.tracks.get(slot);
    if (!track) {
      return {
        dead: false,
        gibbed: false,
        missing: new Set(),
        wounds: Object.create(null),
        deathTime: -Infinity,
        death: null,
        lastHitTime: -Infinity,
        lastBracket: 0,
      };
    }
    return applyEvents(track, timeMs);
  };

  Timeline.prototype.sample = function (slot, timeMs, frame, color) {
    const track = this.tracks.get(slot);
    if (!track) {
      return {
        body: [],
        pieces: [],
        pools: [],
        particles: [],
        state: this.stateAt(slot, timeMs),
      };
    }
    const state = applyEvents(track, timeMs);
    const motion = sampleMotion(track, timeMs);
    return {
      body: buildBodyDraws(frame, timeMs, state, motion, color),
      pieces: pieceDrawsAt(track, timeMs, color),
      pools: poolsAt(track, timeMs),
      particles: particlesAt(track, timeMs),
      state,
    };
  };

  Timeline.prototype.effectsAt = function (timeMs, includeParticles) {
    const pools = [];
    const pieces = [];
    const particles = [];
    for (const track of this.tracks.values()) {
      for (const pool of poolsAt(track, timeMs)) pools.push(pool);
      for (const piece of track.pieces) {
        if (timeMs < piece.spawnTime || timeMs > piece.endTime) continue;
        const sample = samplePiece(piece, timeMs);
        if (sample)
          pieces.push({
            x: sample.x,
            y: sample.y,
            z: sample.z,
            kind: piece.kind,
            color: piece.color,
          });
      }
      if (includeParticles !== false) {
        for (const particle of particlesAt(track, timeMs))
          particles.push(particle);
      }
    }
    return { pools, pieces, particles };
  };

  Timeline.prototype.damageFlashAt = function (slot, timeMs) {
    return damageFlashAt(this.tracks.get(slot), timeMs);
  };

  function buildTimeline(demo) {
    const tracks = new Map();
    if (demo && Array.isArray(demo.frames)) {
      const bySlot = new Map();
      for (const frame of demo.frames) {
        if (!frame || frame.slot == null) continue;
        let list = bySlot.get(frame.slot);
        if (!list) {
          list = [];
          bySlot.set(frame.slot, list);
        }
        list.push(frame);
      }
      for (const [slot, frames] of bySlot) {
        tracks.set(slot, buildTrack(slot, frames));
      }
    }
    return new Timeline(demo, tracks);
  }

  return {
    buildTimeline,
    Timeline,
    PART,
    CLDAM,
    BRACKET,
    FEET_Z,
    BLOOD,
    pieceTemplate,
  };
});
