import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SCENE } from "../src/components/GalleryWorkbench/helpers/galleryDefaults";
import {
  decodeDottedCompactRouteSceneOptions,
  decodeLegacyRouteSceneOptions,
  decodePackedCompactRouteSceneOptions,
  decodeRouteSceneOptions,
  encodeRouteSceneOptions,
  hashStringToUint32,
  resolveRoutePresetId,
  routeIdForPresetId,
} from "../src/components/GalleryWorkbench/helpers/routeCodec";
import type { SceneOptionsState } from "../src/components/types";

test("encodeRouteSceneOptions returns null when options match defaults", () => {
  assert.equal(encodeRouteSceneOptions(DEFAULT_SCENE, DEFAULT_SCENE), null);
});

test("packed compact round-trips perspective:false (orthographic) as pn and numeric perspective", () => {
  const ortho: SceneOptionsState = { ...DEFAULT_SCENE, perspective: false };
  const encodedOrtho = encodeRouteSceneOptions(ortho, DEFAULT_SCENE);
  assert.equal(encodedOrtho, "2pn");
  assert.deepEqual(decodeRouteSceneOptions(encodedOrtho!), { perspective: false });

  const persp: SceneOptionsState = { ...DEFAULT_SCENE, perspective: 1200 };
  const encodedPersp = encodeRouteSceneOptions(persp, DEFAULT_SCENE);
  assert.ok(encodedPersp && encodedPersp.startsWith("2p"));
  assert.deepEqual(decodeRouteSceneOptions(encodedPersp!), { perspective: 1200 });
});

test("packed compact round-trips mixed booleans, numbers, enums, colors, strategies, and vec3 target", () => {
  const custom: SceneOptionsState = {
    ...DEFAULT_SCENE,
    renderer: "react",
    perspective: false,
    selfShadow: true,
    castShadow: true,
    zoom: 1.75,
    rotX: 42.5,
    rotY: 135,
    lightColor: "#ff8800",
    groundColor: "#112233",
    textureLighting: "dynamic",
    textureQuality: 0.5,
    matrixPrecision: "4",
    meshResolution: "lossless",
    dragMode: "fpv",
    shadowStyle: "pixel",
    disableStrategies: ["b", "u"],
    target: [12.5, -4, 3.25],
  };

  const encoded = encodeRouteSceneOptions(custom, DEFAULT_SCENE);
  assert.ok(encoded && encoded.startsWith("2"));
  const decoded = decodeRouteSceneOptions(encoded!);
  assert.deepEqual(decoded, {
    renderer: "react",
    perspective: false,
    selfShadow: true,
    castShadow: true,
    zoom: 1.75,
    rotX: 42.5,
    rotY: 135,
    lightColor: "#ff8800",
    groundColor: "#112233",
    textureLighting: "dynamic",
    textureQuality: 0.5,
    matrixPrecision: "4",
    meshResolution: "lossless",
    dragMode: "fpv",
    shadowStyle: "pixel",
    disableStrategies: ["b", "u"],
    target: [12.5, -4, 3.25],
  });
});

test("packed decoder skips retired 5-char color key Q cleanly", () => {
  assert.deepEqual(decodePackedCompactRouteSceneOptions("2Q00000pnZ"), {
    perspective: false,
    selfShadow: true,
  });
});

test("dotted compact and legacy v1 base64url JSON decoders stay backward-compatible", () => {
  assert.deepEqual(decodeDottedCompactRouteSceneOptions("2.pn.Z.G112233.b5"), {
    perspective: false,
    selfShadow: true,
    groundColor: "#112233",
    disableStrategies: ["b", "u"],
  });

  const legacyPayload = Buffer.from(
    JSON.stringify({ v: 1, o: { p: false, self: true, z: 2.5, r: "vanilla" } }),
    "utf8",
  ).toString("base64url");
  assert.deepEqual(decodeLegacyRouteSceneOptions(legacyPayload), {
    perspective: false,
    selfShadow: true,
    zoom: 2.5,
    renderer: "vanilla",
  });
});

test("decoders return null on corrupt, empty, or wrong-version payloads", () => {
  assert.equal(decodeRouteSceneOptions(""), null);
  assert.equal(decodeRouteSceneOptions("2"), null);
  assert.equal(decodeRouteSceneOptions("2p0"), null);
  assert.equal(decodeRouteSceneOptions("not-valid-base64!!!"), null);
  assert.equal(decodeDottedCompactRouteSceneOptions("1.pn"), null);
});

test("preset ID hashing and resolution handles numeric hash, literal id, and missing ids", () => {
  const presets = ["chicken", "saucer", "glb-poly-pizza-cow"];
  const hashed = routeIdForPresetId("chicken");
  assert.equal(hashed, String(hashStringToUint32("chicken")));
  assert.equal(resolveRoutePresetId(hashed, presets), "chicken");
  assert.equal(resolveRoutePresetId("saucer", presets), "saucer");
  assert.equal(resolveRoutePresetId("nonexistent", presets), "");
  assert.equal(resolveRoutePresetId("   ", presets), "");
});
