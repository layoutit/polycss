import test from "node:test";
import assert from "node:assert/strict";
import {
  sampleTerrain,
  rotationForSlope,
  vertexKey,
  worldToCell,
  worldToVertex,
  type TerrainVertices,
} from "../src/components/BuilderWorkbench/geometry/terrain";

test("worldToVertex and worldToCell map positive and negative coordinates cleanly", () => {
  assert.deepEqual(worldToVertex(14, -6, 10), [1, -1]);
  assert.deepEqual(worldToCell(14, -6, 10), [1, -1]);
  assert.deepEqual(worldToCell(0, 0, 10), [0, 0]);
});

test("sampleTerrain returns flat zero height and zero slope on empty map", () => {
  const vertices: TerrainVertices = new Map();
  assert.deepEqual(sampleTerrain(vertices, 10, 5, 5), { z: 0, slopeX: 0, slopeY: 0 });
});

test("sampleTerrain is continuous across the (p00 -> p11) diagonal and matches raised corners", () => {
  const vertices: TerrainVertices = new Map([[vertexKey(1, 1), 10]]);
  // Corners: (0,0)=0, (1,0)=0, (1,1)=10, (0,1)=0
  const center = sampleTerrain(vertices, 10, 5, 5);
  const justBelowDiag = sampleTerrain(vertices, 10, 5.001, 5);
  const justAboveDiag = sampleTerrain(vertices, 10, 5, 5.001);

  assert.equal(center.z, 5);
  assert.ok(Math.abs(justBelowDiag.z - center.z) < 0.01);
  assert.ok(Math.abs(justAboveDiag.z - center.z) < 0.01);
  // Best-fit cell average plane slopes: ((0 + 10) - (0 + 0)) / 20 = 0.5
  assert.equal(center.slopeX, 0.5);
  assert.equal(center.slopeY, 0.5);
});

test("rotationForSlope converts slopes into expected Euler degrees", () => {
  const flat = rotationForSlope(0, 0);
  assert.deepEqual(flat.map((v) => v + 0), [0, 0, 0]);
  const [rotX, rotY, rotZ] = rotationForSlope(1, 1);
  assert.ok(Math.abs(rotX - 45) < 1e-6);
  assert.ok(Math.abs(rotY + 45) < 1e-6);
  assert.equal(rotZ, 0);
});
