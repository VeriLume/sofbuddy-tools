import assert from "node:assert/strict";
import test from "node:test";
import { buildBlueprint } from "../blueprint-map.mjs";
import { analyzeMapText } from "../map-intel.mjs";
import { boxBrush } from "../mapgen.mjs";
import { parseEntities } from "../maplib.mjs";

const connectedRooms = {
  world: { message: "Blueprint test" },
  grid: 16,
  rooms: [
    { id: "west", bounds: { min: [-128, -128, 0], max: [0, 128, 256] } },
    { id: "east", bounds: { min: [0, -128, 0], max: [128, 128, 256] } },
  ],
  connections: [
    { from: "west", to: "east", side: "east", width: 128, height: 128 },
  ],
  entities: [
    { classname: "info_player_deathmatch", origin: [-64, 0, 24] },
    { classname: "info_player_deathmatch", origin: [64, 0, 24], angle: 180 },
  ],
};

test("builds a connected, grid-snapped room blueprint with doorway geometry", () => {
  const { text, stats } = buildBlueprint(connectedRooms);
  const { report } = analyzeMapText(text, "blueprint.map");

  assert.equal(stats.rooms, 2);
  assert.equal(stats.connections, 1);
  assert.equal(report.brushCount, 16);
  assert.equal(report.entityCounts.info_player_deathmatch, 2);
  assert.equal(report.parseErrors.length, 0);
});

test("rejects disconnected rooms and doorways that do not fit", () => {
  assert.throws(
    () =>
      buildBlueprint({
        ...connectedRooms,
        connections: [],
      }),
    /all rooms must be connected/
  );
  assert.throws(
    () =>
      buildBlueprint({
        ...connectedRooms,
        connections: [{ from: "west", to: "east", side: "east", width: 288, height: 128 }],
      }),
    /does not fit/
  );
});

test("stamps normalized prefab brushes with quarter-turn rotation", () => {
  const blueprint = {
    ...connectedRooms,
    rooms: [connectedRooms.rooms[0]],
    connections: [],
    prefabs: [{ id: "small-cover", origin: [-64, 0, 0], rotation: 90 }],
  };
  const prefabCatalog = [
    {
      name: "small-cover",
      size: [64, 32, 48],
      brushes: [
        {
          sides: [
            {
              points: [
                [0, 0, 0],
                [64, 32, 0],
                [0, 32, 0],
              ],
              texture: "test/metal",
              numbers: [0, 0, 0, 0.5, 0.5, 0, 0, 0],
            },
          ],
        },
      ],
    },
  ];
  assert.throws(
    () => buildBlueprint(blueprint, { prefabCatalog }),
    /invalid brush/
  );

  const validCatalog = [
    {
      name: "small-cover",
      size: [64, 32, 48],
      brushes: parseEntities(
        `{\n"classname" "worldspawn"\n${boxBrush([0, 0, 0], [64, 32, 48], "test/metal")}\n}`
      ).entities[0].brushes,
    },
  ];
  const { text, stats } = buildBlueprint(blueprint, { prefabCatalog: validCatalog });
  assert.equal(stats.prefabPlacements, 1);
  assert.match(text, /test\/metal/);
  assert.match(text, /\( -32 0 0 \)/);
  assert.match(text, /\( -64 64 0 \)/);
});
