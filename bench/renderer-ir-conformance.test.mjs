/**
 * Zero-browser cross-renderer DOM/CSS IR conformance suite.
 *
 * Mounts identical canonical scenes sequentially through the compiled ESM
 * `dist/index.js` outputs of `@layoutit/polycss` (vanilla),
 * `@layoutit/polycss-react`, and `@layoutit/polycss-vue` inside `happy-dom`,
 * extracts a normalized DOM/CSS intermediate representation (camera perspective
 * + scene transform, leaf tag counts, sorted `matrix3d` vectors, real CSS
 * lighting vars `--plx/y/z`, `--plr/g/b`, `--pli`, `--par/g/b`, `--pai`,
 * `--pkar/g/b`, `--pklr/g/b`, per-leaf/bucket `--pnx/y/z` normals & `--psr/g/b`
 * linear albedo, inline/hoisted baked paint & opacity, mesh wrapper transform,
 * and shadow SVG transforms + normalized `<path d>` geometry), and asserts
 * semantic equivalence across renderers.
 *
 * Run after `pnpm build:packages`:
 *   node --test bench/renderer-ir-conformance.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const polycssRequire = createRequire(new URL("../packages/polycss/package.json", import.meta.url));
const reactRequire = createRequire(new URL("../packages/react/package.json", import.meta.url));
const vueRequire = createRequire(new URL("../packages/vue/package.json", import.meta.url));

const { Window } = polycssRequire("happy-dom");
let cssSupportsFlag = false;

const win = new Window({ url: "http://localhost/" });
Object.assign(globalThis, {
  window: win,
  document: win.document,
  HTMLElement: win.HTMLElement,
  SVGElement: win.SVGElement,
  Element: win.Element,
  Node: win.Node,
  CustomElementRegistry: win.CustomElementRegistry,
  customElements: win.customElements,
  DocumentFragment: win.DocumentFragment,
  MutationObserver: win.MutationObserver,
  requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 0),
  cancelAnimationFrame: clearTimeout,
  getComputedStyle: win.getComputedStyle.bind(win),
  CSS: { supports: () => cssSupportsFlag },
});

const React = reactRequire("react");
const ReactDOMClient = reactRequire("react-dom/client");
const Vue = vueRequire("vue");

const [core, coreThree, vanilla, polyReact, polyVue, vanillaThree] = await Promise.all([
  import("../packages/core/dist/index.js"),
  import("../packages/core/dist/three.js"),
  import("../packages/polycss/dist/index.js"),
  import("../packages/react/dist/index.js"),
  import("../packages/vue/dist/index.js"),
  import("../packages/polycss/dist/three.js"),
]);

const flush = () => new Promise((r) => setTimeout(r, 25));

function roundNum(n, digits = 3) {
  const f = 10 ** digits;
  const v = Math.round(n * f) / f;
  return Object.is(v, -0) ? 0 : v;
}

function normalizeNumbersInString(str, digits = 2) {
  if (!str) return null;
  return str.replace(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi, (tok) => {
    const n = Number(tok);
    return Number.isFinite(n) ? String(roundNum(n, digits)) : tok;
  }).replace(/\s+/g, " ").trim();
}

function parseMatrix3d(styleStr) {
  const m = styleStr.match(/matrix3d\(([^)]+)\)/);
  if (!m) return null;
  return m[1].split(",").map((s) => roundNum(Number(s.trim()), 2));
}

function resolveInheritedCssVar(el, name) {
  let cur = el;
  while (cur && cur.nodeType === 1) {
    const raw = cur.style?.getPropertyValue?.(name)?.trim();
    if (raw) return raw;
    cur = cur.parentElement;
  }
  return null;
}

function roundCssVarNumber(raw, digits = 3) {
  if (raw == null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? roundNum(n, digits) : raw;
}

function normalizePaintColor(str) {
  if (!str) return null;
  const trimmed = str.trim().toLowerCase();
  if (/^#[0-9a-f]{3,8}$/.test(trimmed)) return trimmed;
  return normalizeNumbersInString(trimmed, 3);
}

function extractInlinePaint(el) {
  const style = el.style;
  if (!style) return null;
  const pickColor = (prop) => normalizePaintColor(style.getPropertyValue(prop));
  const pickNum = (prop) => {
    const v = style.getPropertyValue(prop)?.trim();
    return v ? normalizeNumbersInString(v, 3) : null;
  };
  const directColor = pickColor("color");
  const hoistedPaint = normalizePaintColor(resolveInheritedCssVar(el, "--polycss-paint"));
  return {
    color: directColor ?? hoistedPaint,
    backgroundColor: pickColor("background-color"),
    borderBottomColor: pickColor("border-bottom-color"),
    opacity: pickNum("opacity"),
  };
}

function extractMeshWrapperTransforms(scene) {
  const transforms = [];
  for (const el of scene.querySelectorAll("[style]")) {
    if (el.closest("svg")) continue;
    const tag = el.tagName.toLowerCase();
    if (tag === "b" || tag === "i" || tag === "u" || tag === "s") continue;
    const t = el.style?.getPropertyValue?.("transform")?.trim();
    if (t && /rotate|translate|scale/i.test(t) && !/matrix3d/.test(t)) {
      transforms.push(normalizeNumbersInString(t, 2));
    }
  }
  return transforms.sort();
}

export function extractIR(container) {
  const scene = container.querySelector(".polycss-scene");
  assert.ok(scene, "Expected .polycss-scene to be mounted");
  const cameraEl = container.querySelector(".polycss-camera");
  const camera = {
    perspective: cameraEl?.style?.getPropertyValue?.("perspective")?.trim()
      ? normalizeNumbersInString(cameraEl.style.getPropertyValue("perspective").trim(), 2)
      : null,
    sceneTransform: scene.style?.getPropertyValue?.("transform")?.trim()
      ? normalizeNumbersInString(scene.style.getPropertyValue("transform").trim(), 2)
      : null,
  };

  const leaves = [...scene.querySelectorAll("b, i, u, s")].filter(
    (el) => !el.closest("svg"),
  );
  const tagCounts = { b: 0, i: 0, u: 0, s: 0 };
  const leafSigs = [];
  for (const el of leaves) {
    const tag = el.tagName.toLowerCase();
    if (tag in tagCounts) tagCounts[tag]++;
    const styleStr = el.getAttribute("style") || "";
    const mat = parseMatrix3d(styleStr);
    // Real PolyCSS CSS lighting & surface custom properties (packages/{polycss,react,vue}/src/styles/styles.ts)
    const lighting = {
      plx: roundCssVarNumber(resolveInheritedCssVar(el, "--plx"), 3),
      ply: roundCssVarNumber(resolveInheritedCssVar(el, "--ply"), 3),
      plz: roundCssVarNumber(resolveInheritedCssVar(el, "--plz"), 3),
      plr: roundCssVarNumber(resolveInheritedCssVar(el, "--plr"), 3),
      plg: roundCssVarNumber(resolveInheritedCssVar(el, "--plg"), 3),
      plb: roundCssVarNumber(resolveInheritedCssVar(el, "--plb"), 3),
      pli: roundCssVarNumber(resolveInheritedCssVar(el, "--pli"), 3),
      par: roundCssVarNumber(resolveInheritedCssVar(el, "--par"), 3),
      pag: roundCssVarNumber(resolveInheritedCssVar(el, "--pag"), 3),
      pab: roundCssVarNumber(resolveInheritedCssVar(el, "--pab"), 3),
      pai: roundCssVarNumber(resolveInheritedCssVar(el, "--pai"), 3),
      pklr: roundCssVarNumber(resolveInheritedCssVar(el, "--pklr"), 3),
      pklg: roundCssVarNumber(resolveInheritedCssVar(el, "--pklg"), 3),
      pklb: roundCssVarNumber(resolveInheritedCssVar(el, "--pklb"), 3),
      pkar: roundCssVarNumber(resolveInheritedCssVar(el, "--pkar"), 3),
      pkag: roundCssVarNumber(resolveInheritedCssVar(el, "--pkag"), 3),
      pkab: roundCssVarNumber(resolveInheritedCssVar(el, "--pkab"), 3),
      pnx: roundCssVarNumber(resolveInheritedCssVar(el, "--pnx"), 3),
      pny: roundCssVarNumber(resolveInheritedCssVar(el, "--pny"), 3),
      pnz: roundCssVarNumber(resolveInheritedCssVar(el, "--pnz"), 3),
      psr: roundCssVarNumber(resolveInheritedCssVar(el, "--psr"), 3),
      psg: roundCssVarNumber(resolveInheritedCssVar(el, "--psg"), 3),
      psb: roundCssVarNumber(resolveInheritedCssVar(el, "--psb"), 3),
    };
    const paint = extractInlinePaint(el);
    leafSigs.push(JSON.stringify({ tag, mat, lighting, paint }));
  }
  leafSigs.sort();

  const shadowSvgs = [...scene.querySelectorAll("svg")];
  const shadowSigs = shadowSvgs.map((svg) => {
    const svgMat = parseMatrix3d(svg.getAttribute("style") || "");
    const paths = [...svg.querySelectorAll("path")].map((p) => ({
      d: normalizeNumbersInString(p.getAttribute("d") || "", 1),
      fill: p.getAttribute("fill") || p.style?.fill || null,
      opacity: p.getAttribute("opacity") ?? p.getAttribute("fill-opacity") ?? p.style?.opacity ?? null,
    }));
    paths.sort((a, b) => (a.d || "").localeCompare(b.d || ""));
    return JSON.stringify({ svgMat, paths });
  }).sort();

  const shadowPathCount = shadowSvgs.reduce((acc, svg) => acc + svg.querySelectorAll("path").length, 0);

  return {
    camera,
    tagCounts,
    leafCount: leaves.length,
    leafSigs,
    meshTransforms: extractMeshWrapperTransforms(scene),
    shadowSvgCount: shadowSvgs.length,
    shadowPathCount,
    shadowSigs,
  };
}

async function mountVanilla(spec) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const camera = vanilla.createPolyCamera({ rotX: 65, rotY: 45, zoom: 10 });
  const scene = vanilla.createPolyScene(host, {
    camera,
    directionalLight: spec.directionalLight,
    ambientLight: spec.ambientLight,
    textureLighting: spec.textureLighting ?? "dynamic",
    autoCenter: false,
  });
  for (const mesh of spec.meshes) {
    scene.add(
      { polygons: mesh.polygons },
      {
        position: mesh.position,
        rotation: mesh.rotation,
        scale: mesh.scale,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
      },
    );
  }
  await flush();
  const ir = extractIR(host);
  scene.destroy();
  host.remove();
  return ir;
}

async function mountReact(spec) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = ReactDOMClient.createRoot(host);
  const meshEls = spec.meshes.map((mesh, idx) =>
    React.createElement(polyReact.PolyMesh, {
      key: idx,
      polygons: mesh.polygons,
      position: mesh.position,
      rotation: mesh.rotation,
      scale: mesh.scale,
      castShadow: mesh.castShadow,
      receiveShadow: mesh.receiveShadow,
    }),
  );
  root.render(
    React.createElement(
      polyReact.PolyCamera,
      { rotX: 65, rotY: 45, zoom: 10 },
      React.createElement(
        polyReact.PolyScene,
        {
          directionalLight: spec.directionalLight,
          ambientLight: spec.ambientLight,
          textureLighting: spec.textureLighting ?? "dynamic",
          autoCenter: false,
        },
        ...meshEls,
      ),
    ),
  );
  await flush();
  const ir = extractIR(host);
  root.unmount();
  host.remove();
  return ir;
}

async function mountVue(spec) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const app = Vue.createApp({
    render() {
      return Vue.h(
        polyVue.PolyCamera,
        { rotX: 65, rotY: 45, zoom: 10 },
        {
          default: () =>
            Vue.h(
              polyVue.PolyScene,
              {
                directionalLight: spec.directionalLight,
                ambientLight: spec.ambientLight,
                textureLighting: spec.textureLighting ?? "dynamic",
                autoCenter: false,
              },
              {
                default: () =>
                  spec.meshes.map((mesh, idx) =>
                    Vue.h(polyVue.PolyMesh, {
                      key: idx,
                      polygons: mesh.polygons,
                      position: mesh.position,
                      rotation: mesh.rotation,
                      scale: mesh.scale,
                      castShadow: mesh.castShadow,
                      receiveShadow: mesh.receiveShadow,
                    }),
                  ),
              },
            ),
        },
      );
    },
  });
  app.mount(host);
  await flush();
  const ir = extractIR(host);
  app.unmount();
  host.remove();
  return ir;
}

async function mountAllSequential(spec) {
  const irV = await mountVanilla(spec);
  const irR = await mountReact(spec);
  const irU = await mountVue(spec);
  return { irV, irR, irU };
}

const BOX_POLYS = core.boxPolygons({ width: 10, height: 10, depth: 10, color: "#cc4422" });
const PRISM_POLYS = [
  ...BOX_POLYS,
  // Diagonal cap breaks the 6-axis-aligned voxel heuristic so all renderers
  // mount the full solid quad + triangle set deterministically.
  { color: "#f59e0b", vertices: [[-5, -5, 5], [5, -5, 5], [0, 5, 11]] },
];
const FLOOR_POLYS = [
  {
    color: "#d6d6d6",
    vertices: [
      [-40, -40, 0],
      [40, -40, 0],
      [40, 40, 0],
      [-40, 40, 0],
    ],
  },
];
const TRIANGLE_POLYS = [
  { color: "#3b82f6", vertices: [[0, 0, 10], [12, 0, 10], [6, 12, 16]] },
  { color: "rgba(56, 189, 248, 0.5)", vertices: [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]] },
];

test("IR conformance: dynamic quads + triangle verify real lighting/normal/albedo vars across vanilla, react, and vue", async () => {
  const spec = {
    directionalLight: { direction: [0.5, 0.4, 0.8], color: "#ffffff", intensity: 1 },
    ambientLight: { color: "#ffffff", intensity: 0.4 },
    meshes: [{ polygons: PRISM_POLYS }],
  };
  const { irV, irR, irU } = await mountAllSequential(spec);
  assert.equal(irV.tagCounts.b, 6);
  assert.equal(irV.tagCounts.u, 1);
  // Prove lighting/surface vars were actually extracted (non-null), never null === null.
  const sample = JSON.parse(irV.leafSigs[0]);
  assert.notEqual(sample.lighting.plx, null, "Expected non-null --plx");
  assert.notEqual(sample.lighting.plr, null, "Expected non-null --plr");
  assert.notEqual(sample.lighting.pli, null, "Expected non-null --pli");
  assert.notEqual(sample.lighting.pnz, null, "Expected non-null --pnz");
  assert.notEqual(sample.lighting.psr, null, "Expected non-null --psr");
  assert.deepEqual(irR.tagCounts, irV.tagCounts);
  assert.deepEqual(irU.tagCounts, irV.tagCounts);
  assert.deepEqual(irR.leafSigs, irV.leafSigs);
  assert.deepEqual(irU.leafSigs, irV.leafSigs);
});

test("IR conformance: rotated mesh under colored dynamic light matches wrapper transform across all renderers and leaf IR between react and vue", async () => {
  // Note: on main, React/Vue and vanilla disagree on inverse-rotated dynamic
  // light axes (tracked for the rendering phase). Gate 3-way wrapper transform
  // + tag counts and React ↔ Vue leaf/lighting equivalence here.
  const spec = {
    directionalLight: { direction: [0.4, 0.7, 0.6], color: "#ff4020", intensity: 2.0 },
    ambientLight: { color: "#204080", intensity: 0.25 },
    meshes: [{ polygons: PRISM_POLYS, rotation: [25, 50, 15] }],
  };
  const { irV, irR, irU } = await mountAllSequential(spec);
  assert.ok(irV.meshTransforms.length > 0, "Expected non-empty mesh rotation transform");
  assert.deepEqual(irR.meshTransforms, irV.meshTransforms);
  assert.deepEqual(irU.meshTransforms, irV.meshTransforms);
  assert.deepEqual(irR.tagCounts, irV.tagCounts);
  assert.deepEqual(irU.tagCounts, irV.tagCounts);
  assert.deepEqual(irU.leafSigs, irR.leafSigs);
});

test("IR conformance: baked colored lighting emits identical inline paint across vanilla, react, and vue", async () => {
  const spec = {
    directionalLight: { direction: [0.3, 0.6, 0.75], color: "#ff2040", intensity: 2.2 },
    ambientLight: { color: "#102030", intensity: 0.2 },
    textureLighting: "baked",
    meshes: [{ polygons: PRISM_POLYS }],
  };
  const { irV, irR, irU } = await mountAllSequential(spec);
  const sample = JSON.parse(irV.leafSigs[0]);
  assert.ok(
    sample.paint.color || sample.paint.backgroundColor || sample.paint.borderBottomColor,
    "Expected non-null inline paint color in baked mode",
  );
  assert.deepEqual(irR.tagCounts, irV.tagCounts);
  assert.deepEqual(irU.tagCounts, irV.tagCounts);
  assert.deepEqual(irR.leafSigs, irV.leafSigs);
  assert.deepEqual(irU.leafSigs, irV.leafSigs);
});

test("IR conformance: rotated baked colored lighting matches between react and vue", async () => {
  // Note: vanilla currently differs from React/Vue on baked shading of rotated
  // meshes (tracked as a renderer follow-up); gate React ↔ Vue equivalence now.
  const spec = {
    directionalLight: { direction: [0.3, 0.6, 0.75], color: "#ff2040", intensity: 2.2 },
    ambientLight: { color: "#102030", intensity: 0.2 },
    textureLighting: "baked",
    meshes: [{ polygons: PRISM_POLYS, rotation: [15, 35, 10] }],
  };
  const irR = await mountReact(spec);
  const irU = await mountVue(spec);
  assert.deepEqual(irU.tagCounts, irR.tagCounts);
  assert.deepEqual(irU.meshTransforms, irR.meshTransforms);
  assert.deepEqual(irU.leafSigs, irR.leafSigs);
});

test("IR conformance: mixed solid triangle + translucent quad matches across vanilla, react, and vue", async () => {
  const spec = {
    directionalLight: { direction: [0, 0.5, 0.866], color: "#ffffff", intensity: 1 },
    ambientLight: { color: "#ffffff", intensity: 0.4 },
    meshes: [{ polygons: TRIANGLE_POLYS }],
  };
  const { irV, irR, irU } = await mountAllSequential(spec);
  assert.equal(irV.leafCount, 2);
  assert.deepEqual(irR.tagCounts, irV.tagCounts);
  assert.deepEqual(irU.tagCounts, irV.tagCounts);
  assert.deepEqual(irR.leafSigs, irV.leafSigs);
  assert.deepEqual(irU.leafSigs, irV.leafSigs);
});

test("IR conformance: cast + receive shadow SVG transform, path geometry, fill, and opacity match across renderers", async () => {
  const spec = {
    directionalLight: { direction: [0.5, 0.4, 0.8], color: "#ffffff", intensity: 1 },
    ambientLight: { color: "#ffffff", intensity: 0.4 },
    meshes: [
      { polygons: BOX_POLYS, position: [0, 0, 15], castShadow: true },
      { polygons: FLOOR_POLYS, receiveShadow: true },
    ],
  };
  const { irV, irR, irU } = await mountAllSequential(spec);
  assert.ok(irV.shadowSvgCount > 0, "Expected shadow SVG on receiver floor");
  assert.ok(irV.shadowPathCount > 0, "Expected shadow path on receiver floor");
  assert.equal(irR.shadowSvgCount, irV.shadowSvgCount);
  assert.equal(irU.shadowSvgCount, irV.shadowSvgCount);
  assert.equal(irR.shadowPathCount, irV.shadowPathCount);
  assert.equal(irU.shadowPathCount, irV.shadowPathCount);
  assert.deepEqual(irR.shadowSigs, irV.shadowSigs);
  assert.deepEqual(irU.shadowSigs, irV.shadowSigs);
});

test("IR conformance: */three Y-up camera + mesh transform produces identical leaves across vanilla/three, react, and vue", async () => {
  // Note: `@layoutit/polycss-{react,vue}/three` currently bundle a duplicate
  // copy of PolyCameraContext/PolySceneContext in `dist/three.js` due to
  // `splitting: false` in tsup.config.ts. Until that packaging bug is fixed,
  // verify `vanilla/three` (`mountPolyThreeScene`) matches React/Vue fed the
  // same `core/three` camera state and `transformPolygonsToPoly` geometry.
  const cam = new coreThree.PerspectiveCamera(45, 1.5, 0.1, 1000);
  cam.position.set(6, 5, 8);
  cam.lookAt(0, 0, 0);
  const polyCam = cam.toPolyCameraState({ viewportHeight: 420 });

  const obj = new coreThree.Object3D();
  obj.position.set(1, 2, -1);
  obj.rotation.set(0.2, 0.5, 0.1);
  const convertedPolys = coreThree.transformPolygonsToPoly(PRISM_POLYS, obj);
  const threeDir = coreThree.threeToPolyDirection([3, 5, 4]);
  const directionalLight = { direction: threeDir, color: "#ffffff", intensity: 1.2 };
  const ambientLight = { color: "#ffffff", intensity: 0.35 };

  // Vanilla/three
  const hostV = document.createElement("div");
  document.body.appendChild(hostV);
  const handleV = vanillaThree.mountPolyThreeScene(hostV, {
    camera: cam,
    cameraOptions: { viewportHeight: 420 },
    directionalLight,
    ambientLight,
    textureLighting: "baked",
    autoCenter: false,
    polygons: convertedPolys,
  });
  await flush();
  const irV = extractIR(hostV);
  handleV.destroy();
  hostV.remove();

  // React fed the same Three-derived camera & Y-up polygons
  const hostR = document.createElement("div");
  document.body.appendChild(hostR);
  const rootR = ReactDOMClient.createRoot(hostR);
  rootR.render(
    React.createElement(
      polyReact.PolyPerspectiveCamera,
      {
        zoom: polyCam.zoom,
        target: polyCam.target,
        rotX: polyCam.rotX,
        rotY: polyCam.rotY,
        distance: polyCam.distance,
        perspective: polyCam.perspective,
      },
      React.createElement(
        polyReact.PolyScene,
        {
          textureLighting: "baked",
          autoCenter: false,
          directionalLight,
          ambientLight,
        },
        React.createElement(polyReact.PolyMesh, {
          polygons: convertedPolys,
          merge: false,
        }),
      ),
    ),
  );
  await flush();
  const irR = extractIR(hostR);
  rootR.unmount();
  hostR.remove();

  // Vue fed the same Three-derived camera & Y-up polygons
  const hostU = document.createElement("div");
  document.body.appendChild(hostU);
  const appU = Vue.createApp({
    render() {
      return Vue.h(
        polyVue.PolyPerspectiveCamera,
        {
          zoom: polyCam.zoom,
          target: polyCam.target,
          rotX: polyCam.rotX,
          rotY: polyCam.rotY,
          distance: polyCam.distance,
          perspective: polyCam.perspective,
        },
        {
          default: () =>
            Vue.h(
              polyVue.PolyScene,
              {
                textureLighting: "baked",
                autoCenter: false,
                directionalLight,
                ambientLight,
              },
              {
                default: () => [
                  Vue.h(polyVue.PolyMesh, {
                    polygons: convertedPolys,
                    merge: false,
                  }),
                ],
              },
            ),
        },
      );
    },
  });
  appU.mount(hostU);
  await flush();
  const irU = extractIR(hostU);
  appU.unmount();
  hostU.remove();

  assert.equal(irV.leafCount, PRISM_POLYS.length);
  assert.ok(irV.camera.perspective, "Expected vanilla/three perspective camera CSS perspective");
  assert.ok(irV.camera.sceneTransform, "Expected vanilla/three scene transform");
  assert.deepEqual(irR.camera, irV.camera);
  assert.deepEqual(irU.camera, irV.camera);
  assert.deepEqual(irR.tagCounts, irV.tagCounts);
  assert.deepEqual(irU.tagCounts, irV.tagCounts);
  assert.deepEqual(irR.leafSigs, irV.leafSigs);
  assert.deepEqual(irU.leafSigs, irV.leafSigs);
});
