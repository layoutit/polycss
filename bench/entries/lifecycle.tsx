/**
 * Real-browser lifecycle & state-transition test scenarios for `bench/lifecycle-gate.mjs`.
 *
 * Built in development mode (`NODE_ENV="development"`) so React `<StrictMode>`
 * genuinely double-invokes effects and renders in real Chromium. Every scenario
 * mounts into a clean container inside `#stage`, exercises post-mount mutations,
 * and tears down cleanly.
 */
import React, { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { createApp, defineComponent, h, nextTick, ref } from "vue";
import type { Polygon, PolyDirectionalLight, PolyRenderStrategiesOption } from "@layoutit/polycss-core";
import * as ReactPoly from "@layoutit/polycss-react";
import * as VuePoly from "@layoutit/polycss-vue";

const SAMPLE_BOX: Polygon[] = [
  { vertices: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], color: "#cc4422" },
  { vertices: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], color: "#cc4422" },
  { vertices: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], color: "#22aa44" },
  { vertices: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]], color: "#22aa44" },
  { vertices: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], color: "#3366cc" },
  { vertices: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], color: "#3366cc" },
];

const FLAT_QUAD: Polygon[] = [
  { vertices: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], color: "#cc4422" },
];

const FLOOR_QUAD: Polygon[] = [
  { vertices: [[-4, -4, 0], [4, -4, 0], [4, 4, 0], [-4, 4, 0]], color: "#888888" },
];

function makeTri(color: string): Polygon[] {
  return [
    {
      vertices: [[0, 0, 1], [1, 0, 1], [0.5, 1, 1]],
      color,
    },
  ];
}

function makeCheckerDataUrl(): string {
  const c = document.createElement("canvas");
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#e03322";
  ctx.fillRect(0, 0, 16, 16);
  ctx.fillStyle = "#22aacc";
  ctx.fillRect(0, 0, 8, 8);
  ctx.fillRect(8, 8, 8, 8);
  return c.toDataURL("image/png");
}

function nextFrames(n = 2): Promise<void> {
  return new Promise((resolve) => {
    let left = n;
    const step = () => {
      left -= 1;
      if (left <= 0) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

async function waitUntil(pred: () => boolean, timeoutMs = 8000, label = "condition"): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    if (pred()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}`);
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

function makeHost(): HTMLDivElement {
  const stage = document.getElementById("stage")!;
  stage.innerHTML = "";
  const host = document.createElement("div");
  host.style.position = "relative";
  host.style.width = "640px";
  host.style.height = "480px";
  stage.appendChild(host);
  return host;
}

function readLeafPaint(root: ParentNode, selector = "b,i,u,s"): string {
  const el = root.querySelector(selector) as HTMLElement | null;
  if (!el) return "";
  return (
    el.style.backgroundColor ||
    el.style.color ||
    getComputedStyle(el).backgroundColor ||
    getComputedStyle(el).color ||
    ""
  );
}

function readVoxelBrushColors(wrapper: Element): string {
  const brushes = Array.from(wrapper.querySelectorAll<HTMLElement>(".polycss-voxel-face > b"));
  return brushes
    .slice(0, 12)
    .map((b) => b.style.backgroundColor || getComputedStyle(b).backgroundColor)
    .join("|");
}

async function decodeImageUrl(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error(`Failed to load image URL: ${url}`));
    img.src = url;
  });
}

export interface LifecycleCaseResult {
  ok: boolean;
  detail: string;
}

type CaseRunner = () => Promise<string>;

const CASES: Record<string, CaseRunner> = {
  async "react-strict-scene-remount"() {
    const host = makeHost();
    const root = createRoot(host);
    let mounts = 0;
    let cleanups = 0;

    function StrictProbe() {
      useEffect(() => {
        mounts += 1;
        return () => {
          cleanups += 1;
        };
      }, []);
      return null;
    }

    const tree = () =>
      React.createElement(
        StrictMode,
        null,
        React.createElement(StrictProbe),
        React.createElement(
          ReactPoly.PolyPerspectiveCamera,
          { rotX: 30, rotY: 45 },
          React.createElement(
            ReactPoly.PolyScene,
            {
              directionalLight: { direction: [0.4, -0.7, 0.59], intensity: 1 },
              textureLighting: "dynamic",
            },
            React.createElement(ReactPoly.PolyMesh, {
              id: "box",
              polygons: SAMPLE_BOX,
              castShadow: true,
            }),
          ),
        ),
      );

    try {
      root.render(tree());
      await waitUntil(() => mounts >= 2 && cleanups >= 1, 5000, "StrictMode double-invocation");
      await nextFrames(2);
      assert(mounts === 2 && cleanups === 1, `StrictMode did not double-invoke (mounts=${mounts}, cleanups=${cleanups})`);
      const leaves1 = host.querySelectorAll("b,i,u,s").length;
      const shadows1 = host.querySelectorAll(".polycss-shadows svg path").length;
      const shadowRoots1 = host.querySelectorAll(".polycss-shadows").length;
      assert(leaves1 === 3, `Expected 3 visible box faces, got ${leaves1}`);
      assert(shadows1 === 1, `Expected 1 shadow path, got ${shadows1}`);
      assert(shadowRoots1 === 1, `Expected 1 .polycss-shadows root, got ${shadowRoots1}`);

      root.render(null);
      await nextFrames(3);
      assert(host.querySelectorAll("b,i,u,s").length === 0, "Leaves lingered after unmount");
      assert(host.querySelectorAll(".polycss-shadows").length === 0, "Orphan .polycss-shadows remained after unmount");

      root.render(tree());
      await nextFrames(3);
      const leaves2 = host.querySelectorAll("b,i,u,s").length;
      const shadows2 = host.querySelectorAll(".polycss-shadows svg path").length;
      assert(leaves2 === 3 && shadows2 === 1, `Remount mismatch (leaves=${leaves2}, shadows=${shadows2})`);
      return `strictProbe=${mounts}/${cleanups}, leaves=${leaves1}->0->${leaves2}, shadows=${shadows1}->0->${shadows2}`;
    } finally {
      root.unmount();
    }
  },

  async "react-strict-poly-textured"() {
    const host = makeHost();
    const root = createRoot(host);
    const texUrl = makeCheckerDataUrl();
    let mounts = 0;
    let cleanups = 0;

    function StrictProbe() {
      useEffect(() => {
        mounts += 1;
        return () => {
          cleanups += 1;
        };
      }, []);
      return null;
    }

    try {
      root.render(
        React.createElement(
          StrictMode,
          null,
          React.createElement(StrictProbe),
          React.createElement(ReactPoly.Poly, {
            vertices: [[0, 0, 0], [1, 0, 0], [0.5, 1, 0]],
            color: "#ffffff",
            uvs: [[0, 0], [1, 0], [0.5, 1]],
            texture: texUrl,
            textureBackend: "canvas",
          }),
        ),
      );

      let blobUrl = "";
      await waitUntil(() => {
        const leaf = host.querySelector("s");
        const style = leaf?.getAttribute("style") ?? "";
        const m = style.match(/blob:[^)"'\s]+/);
        if (m) {
          blobUrl = m[0];
          return true;
        }
        return false;
      }, 5000, "textured <Poly> blob URL under StrictMode");

      assert(mounts === 2 && cleanups === 1, `StrictMode did not double-invoke (mounts=${mounts}, cleanups=${cleanups})`);
      const decoded = await decodeImageUrl(blobUrl);
      assert(decoded.width > 0 && decoded.height > 0, `Decoded blob image empty: ${decoded.width}x${decoded.height}`);
      return `strictProbe=${mounts}/${cleanups}, liveBlob=${decoded.width}x${decoded.height}`;
    } finally {
      root.unmount();
    }
  },

  async "react-setoptions-transitions"() {
    const host = makeHost();
    const root = createRoot(host);

    let setLight!: (l: PolyDirectionalLight | undefined) => void;
    let setQuality!: (q: number) => void;
    let setStrategies!: (s: PolyRenderStrategiesOption | undefined) => void;
    let setEmptyPolys!: (p: Polygon[]) => void;

    function App() {
      const [light, _setLight] = useState<PolyDirectionalLight | undefined>({
        direction: [0, 0, 1],
        color: "#ffffff",
        intensity: 2,
      });
      const [quality, _setQuality] = useState<number>(1);
      const [strategies, _setStrategies] = useState<PolyRenderStrategiesOption | undefined>(undefined);
      const [emptyPolys, _setEmptyPolys] = useState<Polygon[]>([]);
      setLight = _setLight;
      setQuality = _setQuality;
      setStrategies = _setStrategies;
      setEmptyPolys = _setEmptyPolys;

      return React.createElement(
        ReactPoly.PolyPerspectiveCamera,
        { rotX: 30, rotY: 45 },
        React.createElement(
          ReactPoly.PolyScene,
          {
            directionalLight: light,
            ambientLight: { intensity: 0.2, color: "#ffffff" },
            textureLighting: "baked",
            textureQuality: quality,
            strategies,
          },
          React.createElement(ReactPoly.PolyMesh, { id: "main", polygons: FLAT_QUAD, castShadow: true }),
          React.createElement(ReactPoly.PolyMesh, { id: "late", polygons: emptyPolys }),
        ),
      );
    }

    try {
      root.render(React.createElement(App));
      await nextFrames(3);

      // Trigger light change while "late" mesh is empty, then populate it and run 3 light cycles.
      setLight({ direction: [0, 0, -1], color: "#ffffff", intensity: 2 });
      await nextFrames(2);
      setEmptyPolys(FLAT_QUAD);
      await nextFrames(3);

      const lateEl = host.querySelector('[data-poly-mesh-id="late"]')!;
      const c1 = readLeafPaint(lateEl);
      setLight({ direction: [0, 0, 1], color: "#ffffff", intensity: 2 });
      await nextFrames(2);
      const c2 = readLeafPaint(lateEl);
      setLight({ direction: [0, 0, -1], color: "#ffffff", intensity: 2 });
      await nextFrames(2);
      const c3 = readLeafPaint(lateEl);
      assert(c1 && c2 && c3 && c1 !== c2 && c2 !== c3, `rebakeInFlight stalled on late mesh: ${c1} -> ${c2} -> ${c3}`);

      // Clear directionalLight to undefined -> shadow must hide and color must shift from 2x intensity to default sun.
      setLight({ direction: [0.4, -0.7, 0.59], color: "#ffffff", intensity: 2 });
      await nextFrames(2);
      const mainEl = host.querySelector('[data-poly-mesh-id="main"]')!;
      const beforeClearColor = readLeafPaint(mainEl);
      assert(host.querySelectorAll(".polycss-shadows svg path").length > 0, "Expected shadow before clearing light");
      setLight(undefined);
      await nextFrames(2);
      const shadowSvg = host.querySelector(".polycss-shadows svg") as SVGSVGElement | null;
      const shadowVisible = Boolean(shadowSvg && shadowSvg.style.display !== "none" && shadowSvg.querySelectorAll("path").length > 0);
      const afterClearColor = readLeafPaint(mainEl);
      assert(!shadowVisible, "Shadow remained visible after directionalLight -> undefined");
      assert(afterClearColor !== beforeClearColor, `Baked color did not rebake on directionalLight -> undefined (${beforeClearColor})`);

      // textureQuality 1 -> 2 must re-render leaves.
      const leafBeforeQuality = mainEl.querySelector("b,i,u,s");
      setQuality(2);
      await nextFrames(2);
      const leafAfterQuality = mainEl.querySelector("b,i,u,s");
      assert(leafBeforeQuality !== leafAfterQuality, "textureQuality change did not re-render mesh");

      // strategies disable -> undefined must swap <b> -> <s> -> <b>.
      setStrategies({ disable: ["b", "i", "u"] });
      await nextFrames(2);
      assert(mainEl.querySelector("s") !== null && mainEl.querySelector("b") === null, "strategies disable did not switch to <s>");
      setStrategies(undefined);
      await nextFrames(2);
      assert(mainEl.querySelector("b") !== null, "Clearing strategies to undefined did not restore <b>");

      return `lateRebake=${c1}->${c2}->${c3}, clearShadow=hidden, qualityRerender=ok, strategiesRestored=ok`;
    } finally {
      root.unmount();
    }
  },

  async "vue-setoptions-transitions"() {
    const host = makeHost();
    const light = ref<PolyDirectionalLight | undefined>({
      direction: [0, 0, 1],
      color: "#ffffff",
      intensity: 2,
    });
    const quality = ref<number>(1);
    const strategies = ref<PolyRenderStrategiesOption | undefined>(undefined);
    const emptyPolys = ref<Polygon[]>([]);

    const app = createApp(
      defineComponent({
        setup() {
          return () =>
            h(VuePoly.PolyPerspectiveCamera, { rotX: 30, rotY: 45 }, () =>
              h(
                VuePoly.PolyScene,
                {
                  directionalLight: light.value,
                  ambientLight: { intensity: 0.2, color: "#ffffff" },
                  textureLighting: "baked",
                  textureQuality: quality.value,
                  strategies: strategies.value,
                },
                () => [
                  h(VuePoly.PolyMesh, { id: "main", polygons: FLAT_QUAD, castShadow: true }),
                  h(VuePoly.PolyMesh, { id: "late", polygons: emptyPolys.value }),
                ],
              ),
            );
        },
      }),
    );

    try {
      app.mount(host);
      await nextTick();
      await nextFrames(2);

      light.value = { direction: [0, 0, -1], color: "#ffffff", intensity: 2 };
      await nextTick();
      emptyPolys.value = FLAT_QUAD;
      await nextTick();
      await nextFrames(2);

      const lateEl = host.querySelector('[data-poly-mesh-id="late"]')!;
      const c1 = readLeafPaint(lateEl);
      light.value = { direction: [0, 0, 1], color: "#ffffff", intensity: 2 };
      await nextTick();
      await nextFrames(2);
      const c2 = readLeafPaint(lateEl);
      light.value = { direction: [0, 0, -1], color: "#ffffff", intensity: 2 };
      await nextTick();
      await nextFrames(2);
      const c3 = readLeafPaint(lateEl);
      assert(c1 && c2 && c3 && c1 !== c2 && c2 !== c3, `Vue rebakeInFlight stalled: ${c1} -> ${c2} -> ${c3}`);

      light.value = { direction: [0.4, -0.7, 0.59], color: "#ffffff", intensity: 2 };
      await nextTick();
      await nextFrames(2);
      const mainEl = host.querySelector('[data-poly-mesh-id="main"]')!;
      const beforeClearColor = readLeafPaint(mainEl);
      light.value = undefined;
      await nextTick();
      await nextFrames(2);
      const shadowSvg = host.querySelector(".polycss-shadows svg") as SVGSVGElement | null;
      const shadowVisible = Boolean(shadowSvg && shadowSvg.style.display !== "none" && shadowSvg.querySelectorAll("path").length > 0);
      const afterClearColor = readLeafPaint(mainEl);
      assert(!shadowVisible, "Vue shadow remained visible after directionalLight -> undefined");
      assert(afterClearColor !== beforeClearColor, "Vue baked color did not rebake on directionalLight -> undefined");

      const leafBeforeQuality = mainEl.querySelector("b,i,u,s");
      quality.value = 2;
      await nextTick();
      await nextFrames(2);
      const leafAfterQuality = mainEl.querySelector("b,i,u,s");
      assert(leafBeforeQuality !== leafAfterQuality, "Vue textureQuality change did not re-render mesh");

      strategies.value = { disable: ["b", "i", "u"] };
      await nextTick();
      await nextFrames(2);
      assert(mainEl.querySelector("s") !== null && mainEl.querySelector("b") === null, "Vue strategies disable did not switch to <s>");
      strategies.value = undefined;
      await nextTick();
      await nextFrames(2);
      assert(mainEl.querySelector("b") !== null, "Vue clearing strategies to undefined did not restore <b>");

      return `lateRebake=${c1}->${c2}->${c3}, clearShadow=hidden, qualityRerender=ok, strategiesRestored=ok`;
    } finally {
      app.unmount();
    }
  },

  async "react-vox-class-and-rebake"() {
    const host = makeHost();
    const root = createRoot(host);
    let setCls!: (c: string) => void;
    let setLight!: (l: PolyDirectionalLight) => void;

    function App() {
      const [cls, _setCls] = useState("idle");
      const [light, _setLight] = useState<PolyDirectionalLight>({
        direction: [0, 0, 1],
        color: "#ffffff",
        intensity: 1.5,
      });
      setCls = _setCls;
      setLight = _setLight;
      return React.createElement(
        ReactPoly.PolyPerspectiveCamera,
        { rotX: 60, rotY: 45 },
        React.createElement(
          ReactPoly.PolyScene,
          { directionalLight: light, ambientLight: { intensity: 0.25 }, textureLighting: "baked" },
          React.createElement(ReactPoly.PolyMesh, {
            id: "vox",
            src: "/gallery/vox/mob_cat1.vox",
            className: cls,
          }),
        ),
      );
    }

    try {
      root.render(React.createElement(App));
      await waitUntil(
        () => host.querySelectorAll('[data-poly-mesh-id="vox"] > .polycss-voxel-face > b').length > 0,
        8000,
        "React .vox direct faces",
      );
      const wrapper = host.querySelector('[data-poly-mesh-id="vox"]') as HTMLElement;
      assert(wrapper.classList.contains("polycss-voxel-mesh"), "Initial .vox missing .polycss-voxel-mesh");
      const beforeBrush = wrapper.querySelector(".polycss-voxel-face > b") as HTMLElement;
      const beforeRect = beforeBrush.getBoundingClientRect();

      setCls("selected");
      await nextFrames(2);
      assert(wrapper.classList.contains("polycss-voxel-mesh"), "className update wiped .polycss-voxel-mesh");
      assert(wrapper.classList.contains("selected"), "className update did not apply 'selected'");
      const afterRect = beforeBrush.getBoundingClientRect();
      assert(
        Math.abs(afterRect.width - beforeRect.width) <= 2 && Math.abs(afterRect.height - beforeRect.height) <= 2,
        `Voxel brush scale jumped after className change: ${beforeRect.width}x${beforeRect.height} -> ${afterRect.width}x${afterRect.height}`,
      );

      const b1 = readVoxelBrushColors(wrapper);
      setLight({ direction: [1, 0, 0], color: "#ffffff", intensity: 1.5 });
      await nextFrames(2);
      const b2 = readVoxelBrushColors(wrapper);
      setLight({ direction: [0, -1, 0], color: "#ffffff", intensity: 1.5 });
      await nextFrames(2);
      const b3 = readVoxelBrushColors(wrapper);
      assert(b1 !== b2 && b2 !== b3, "React .vox rebake stalled across 3 directionalLight updates");
      return `voxelClassPreserved=true, brush=${beforeRect.width.toFixed(1)}x${beforeRect.height.toFixed(1)}, 3xRebake=ok`;
    } finally {
      root.unmount();
    }
  },

  async "vue-vox-class-and-rebake"() {
    const host = makeHost();
    const cls = ref("idle");
    const light = ref<PolyDirectionalLight>({
      direction: [0, 0, 1],
      color: "#ffffff",
      intensity: 1.5,
    });

    const app = createApp(
      defineComponent({
        setup() {
          return () =>
            h(VuePoly.PolyPerspectiveCamera, { rotX: 60, rotY: 45 }, () =>
              h(
                VuePoly.PolyScene,
                { directionalLight: light.value, ambientLight: { intensity: 0.25 }, textureLighting: "baked" },
                () =>
                  h(VuePoly.PolyMesh, {
                    id: "vox",
                    src: "/gallery/vox/mob_cat1.vox",
                    class: cls.value,
                  }),
              ),
            );
        },
      }),
    );

    try {
      app.mount(host);
      await waitUntil(
        () => host.querySelectorAll('[data-poly-mesh-id="vox"] > .polycss-voxel-face > b').length > 0,
        8000,
        "Vue .vox direct faces",
      );
      const wrapper = host.querySelector('[data-poly-mesh-id="vox"]') as HTMLElement;
      assert(wrapper.classList.contains("polycss-voxel-mesh"), "Initial Vue .vox missing .polycss-voxel-mesh");
      const beforeBrush = wrapper.querySelector(".polycss-voxel-face > b") as HTMLElement;
      const beforeRect = beforeBrush.getBoundingClientRect();

      cls.value = "selected";
      await nextTick();
      await nextFrames(2);
      assert(wrapper.classList.contains("polycss-voxel-mesh"), "Vue class update wiped .polycss-voxel-mesh");
      assert(wrapper.classList.contains("selected"), "Vue class update did not apply 'selected'");
      const afterRect = beforeBrush.getBoundingClientRect();
      assert(
        Math.abs(afterRect.width - beforeRect.width) <= 2 && Math.abs(afterRect.height - beforeRect.height) <= 2,
        `Vue voxel brush scale jumped after class change: ${beforeRect.width}x${beforeRect.height} -> ${afterRect.width}x${afterRect.height}`,
      );

      const b1 = readVoxelBrushColors(wrapper);
      light.value = { direction: [1, 0, 0], color: "#ffffff", intensity: 1.5 };
      await nextTick();
      await nextFrames(2);
      const b2 = readVoxelBrushColors(wrapper);
      light.value = { direction: [0, -1, 0], color: "#ffffff", intensity: 1.5 };
      await nextTick();
      await nextFrames(2);
      const b3 = readVoxelBrushColors(wrapper);
      assert(b1 !== b2 && b2 !== b3, "Vue .vox rebake stalled across 3 directionalLight updates");
      return `voxelClassPreserved=true, brush=${beforeRect.width.toFixed(1)}x${beforeRect.height.toFixed(1)}, 3xRebake=ok`;
    } finally {
      app.unmount();
    }
  },

  async "react-stable-topology-override"() {
    const host = makeHost();
    const root = createRoot(host);
    let setPolys!: (p: Polygon[]) => void;

    function App() {
      const [polys, _setPolys] = useState<Polygon[]>(() => makeTri("#cc2200"));
      setPolys = _setPolys;
      return React.createElement(
        ReactPoly.PolyPerspectiveCamera,
        { rotX: 30, rotY: 45 },
        React.createElement(
          ReactPoly.PolyScene,
          { directionalLight: { direction: [0.4, -0.7, 0.59], intensity: 1 }, textureLighting: "dynamic" },
          React.createElement(ReactPoly.PolyMesh, {
            id: "gizmo",
            polygons: polys,
            textureLighting: "baked",
          }),
        ),
      );
    }

    try {
      root.render(React.createElement(App));
      await nextFrames(2);
      const el = host.querySelector('[data-poly-mesh-id="gizmo"]')!;
      const c1 = readLeafPaint(el);

      setPolys(makeTri("#00aa44"));
      await nextFrames(2);
      const c2 = readLeafPaint(el);

      setPolys(makeTri("#2255ee"));
      await nextFrames(2);
      const c3 = readLeafPaint(el);

      const leaf = el.querySelector("b,i,u,s") as HTMLElement;
      assert(leaf.style.getPropertyValue("--pnx") === "", "Per-mesh baked override leaked dynamic --pnx var after stable topology update");
      assert(c1 !== c2 && c2 !== c3, `Stable topology gizmo colors did not update: ${c1} -> ${c2} -> ${c3}`);
      return `bakedOverridePreserved=true, colors=${c1}->${c2}->${c3}`;
    } finally {
      root.unmount();
    }
  },

  async "vue-stable-topology-override"() {
    const host = makeHost();
    const polys = ref<Polygon[]>(makeTri("#cc2200"));

    const app = createApp(
      defineComponent({
        setup() {
          return () =>
            h(VuePoly.PolyPerspectiveCamera, { rotX: 30, rotY: 45 }, () =>
              h(
                VuePoly.PolyScene,
                { directionalLight: { direction: [0.4, -0.7, 0.59], intensity: 1 }, textureLighting: "dynamic" },
                () =>
                  h(VuePoly.PolyMesh, {
                    id: "gizmo",
                    polygons: polys.value,
                    textureLighting: "baked",
                  }),
              ),
            );
        },
      }),
    );

    try {
      app.mount(host);
      await nextTick();
      await nextFrames(2);
      const el = host.querySelector('[data-poly-mesh-id="gizmo"]')!;
      const c1 = readLeafPaint(el);

      polys.value = makeTri("#00aa44");
      await nextTick();
      await nextFrames(2);
      const c2 = readLeafPaint(el);

      polys.value = makeTri("#2255ee");
      await nextTick();
      await nextFrames(2);
      const c3 = readLeafPaint(el);

      const leaf = el.querySelector("b,i,u,s") as HTMLElement;
      assert(leaf.style.getPropertyValue("--pnx") === "", "Vue per-mesh baked override leaked dynamic --pnx var");
      assert(c1 !== c2 && c2 !== c3, `Vue stable topology gizmo colors did not update: ${c1} -> ${c2} -> ${c3}`);
      return `bakedOverridePreserved=true, colors=${c1}->${c2}->${c3}`;
    } finally {
      app.unmount();
    }
  },

  async "react-dynamic-mesh-and-receive-shadow"() {
    const host = makeHost();
    const root = createRoot(host);
    let setShowChild!: (v: boolean) => void;
    let setReceive!: (v: boolean) => void;

    function App() {
      const [showChild, _setShowChild] = useState(false);
      const [recv, _setReceive] = useState(true);
      setShowChild = _setShowChild;
      setReceive = _setReceive;
      return React.createElement(
        ReactPoly.PolyPerspectiveCamera,
        { rotX: 30, rotY: 45 },
        React.createElement(
          ReactPoly.PolyScene,
          { directionalLight: { direction: [0.4, -0.7, 0.59], intensity: 1 }, textureLighting: "dynamic" },
          showChild
            ? React.createElement(ReactPoly.PolyMesh, {
                id: "dyn",
                polygons: SAMPLE_BOX,
                position: [0, 0, 1],
                castShadow: true,
              })
            : null,
          React.createElement(ReactPoly.PolyMesh, {
            id: "floor",
            polygons: FLOOR_QUAD,
            receiveShadow: recv,
          }),
        ),
      );
    }

    try {
      root.render(React.createElement(App));
      await nextFrames(2);

      const sceneEl = host.querySelector(".polycss-scene")!;
      let shadowPathDUpdates = 0;
      const obs = new MutationObserver((recs) => {
        for (const r of recs) {
          if (r.type === "attributes" && r.attributeName === "d" && (r.target as Element).tagName.toLowerCase() === "path") {
            shadowPathDUpdates += 1;
          }
        }
      });
      obs.observe(sceneEl, { attributes: true, subtree: true, childList: true });

      setShowChild(true);
      await nextFrames(3);
      obs.disconnect();

      const dynLeaves = host.querySelectorAll('[data-poly-mesh-id="dyn"] b, [data-poly-mesh-id="dyn"] i, [data-poly-mesh-id="dyn"] u, [data-poly-mesh-id="dyn"] s').length;
      assert(dynLeaves === 3, `Expected 3 dynamic mesh leaves, got ${dynLeaves}`);
      assert(shadowPathDUpdates <= 1, `Redundant setTransform caused ${shadowPathDUpdates} shadow path updates on dynamic mount`);

      const visibleSvgsBefore = Array.from(host.querySelectorAll<SVGSVGElement>(".polycss-shadows svg")).filter((s) => s.style.display !== "none").length;
      setReceive(false);
      await nextFrames(2);
      const visibleSvgsAfter = Array.from(host.querySelectorAll<SVGSVGElement>(".polycss-shadows svg")).filter((s) => s.style.display !== "none").length;
      assert(visibleSvgsBefore >= 1 && visibleSvgsAfter === 1, `receiveShadow toggle left unexpected visible SVGs: ${visibleSvgsBefore} -> ${visibleSvgsAfter}`);

      return `shadowPathDUpdates=${shadowPathDUpdates}, receiveShadowSvgs=${visibleSvgsBefore}->${visibleSvgsAfter}`;
    } finally {
      root.unmount();
    }
  },

  async "vue-async-src-single-mount"() {
    const host = makeHost();
    let frameReadyCount = 0;
    let leafInsertBatches = 0;

    const app = createApp(
      defineComponent({
        setup() {
          return () =>
            h(VuePoly.PolyPerspectiveCamera, { rotX: 30, rotY: 45 }, () =>
              h(
                VuePoly.PolyScene,
                { directionalLight: { direction: [0.4, -0.7, 0.59], intensity: 1 }, textureLighting: "dynamic" },
                () =>
                  h(
                    VuePoly.PolyMesh,
                    {
                      id: "async-vue",
                      src: "/gallery/obj/chicken.obj",
                      atomicAtlas: true,
                      onFrameReady: () => {
                        frameReadyCount += 1;
                      },
                    },
                    { fallback: () => h("span", { class: "loader" }, "loading...") },
                  ),
              ),
            );
        },
      }),
    );

    try {
      app.mount(host);
      const meshWrapper = host.querySelector('[data-poly-mesh-id="async-vue"]')!;
      const obs = new MutationObserver((recs) => {
        for (const r of recs) {
          if (
            r.type === "childList" &&
            Array.from(r.addedNodes).some(
              (n) => n.nodeType === 1 && ["B", "I", "U", "S", "DIV"].includes((n as Element).tagName),
            )
          ) {
            leafInsertBatches += 1;
          }
        }
      });
      obs.observe(meshWrapper, { childList: true, subtree: true });

      await waitUntil(
        () => meshWrapper.querySelectorAll("b,i,u,s").length > 0 && !meshWrapper.classList.contains("polycss-mesh-loading"),
        8000,
        "Vue async chicken.obj mount",
      );
      await nextFrames(3);
      obs.disconnect();

      const leaves = meshWrapper.querySelectorAll("b,i,u,s").length;
      assert(leaves > 50, `Expected chicken.obj leaves, got ${leaves}`);
      assert(frameReadyCount === 1, `Expected 1 onFrameReady call, got ${frameReadyCount}`);
      assert(leafInsertBatches === 1, `Expected 1 leaf insertion batch, got ${leafInsertBatches}`);
      return `leaves=${leaves}, onFrameReady=${frameReadyCount}, insertBatches=${leafInsertBatches}`;
    } finally {
      app.unmount();
    }
  },

  async "controls-react-vue-interaction"() {
    // React StrictMode PolyOrbitControls
    const hostR = makeHost();
    const rootR = createRoot(hostR);
    let reactChanges = 0;
    try {
      rootR.render(
        React.createElement(
          StrictMode,
          null,
          React.createElement(
            ReactPoly.PolyPerspectiveCamera,
            { rotX: 30, rotY: 45 },
            React.createElement(
              ReactPoly.PolyScene,
              null,
              React.createElement(ReactPoly.PolyMesh, { polygons: SAMPLE_BOX }),
            ),
            React.createElement(ReactPoly.PolyOrbitControls, {
              onChange: () => {
                reactChanges += 1;
              },
            }),
          ),
        ),
      );
      await waitUntil(
        () => (hostR.querySelector(".polycss-camera") as HTMLElement | null)?.style.cursor === "grab",
        5000,
        "React PolyOrbitControls mount",
      );
      await nextFrames(1);
      const camElR = hostR.querySelector(".polycss-camera") as HTMLElement;
      const beforeZoomR = camElR.dataset.polycssCameraZoom;
      const wheelEv = new WheelEvent("wheel", { deltaY: -120, bubbles: true, cancelable: true });
      camElR.dispatchEvent(wheelEv);
      await nextFrames(2);
      const afterZoomR = camElR.dataset.polycssCameraZoom;
      assert(
        reactChanges > 0 && afterZoomR !== beforeZoomR,
        `React controls failed (changes=${reactChanges}, zoom=${beforeZoomR}->${afterZoomR}, defaultPrevented=${wheelEv.defaultPrevented}, cursor=${camElR.style.cursor}, touchAction=${camElR.style.touchAction})`,
      );
    } finally {
      rootR.unmount();
    }

    // Vue sibling PolyOrbitControls mounted BEFORE PolyScene
    const hostV = makeHost();
    let vueChanges = 0;
    const appV = createApp(
      defineComponent({
        setup() {
          return () =>
            h(VuePoly.PolyPerspectiveCamera, { rotX: 30, rotY: 45 }, () => [
              h(VuePoly.PolyOrbitControls, {
                onChange: () => {
                  vueChanges += 1;
                },
              }),
              h(VuePoly.PolyScene, null, () => h(VuePoly.PolyMesh, { polygons: SAMPLE_BOX })),
            ]);
        },
      }),
    );
    try {
      appV.mount(hostV);
      await nextTick();
      await waitUntil(
        () => (hostV.querySelector(".polycss-camera") as HTMLElement | null)?.style.cursor === "grab",
        5000,
        "Vue PolyOrbitControls mount",
      );
      await nextFrames(1);
      const camElV = hostV.querySelector(".polycss-camera") as HTMLElement;
      const beforeZoomV = camElV.dataset.polycssCameraZoom;
      camElV.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true, cancelable: true }));
      await nextFrames(2);
      const afterZoomV = camElV.dataset.polycssCameraZoom;
      assert(vueChanges > 0 && afterZoomV !== beforeZoomV, `Vue sibling controls failed (changes=${vueChanges}, zoom=${beforeZoomV}->${afterZoomV})`);
      return `reactChanges=${reactChanges}, vueChanges=${vueChanges}`;
    } finally {
      appV.unmount();
    }
  },

  "custom-elements-preparsed-upgrade": async () => {
    const host = makeHost();
    let fetches = 0;
    let sceneReadyEvents = 0;
    const origFetch = window.fetch.bind(window);
    window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("chicken.obj")) fetches += 1;
      return origFetch(input, init);
    }) as typeof window.fetch;

    try {
      // Mount pre-parsed HTML BEFORE customElements.define() runs so Chromium
      // fires WHATWG upgrade attributeChangedCallback before connectedCallback.
      host.innerHTML = `
        <poly-perspective-camera id="ce-cam" perspective="900" rot-x="55">
          <poly-scene id="ce-scene">
            <poly-box id="ce-box"></poly-box>
            <poly-polygon id="ce-poly" vertices="[[0,0,0],[1,0,0],[0,1,0]]" color="#e04040"></poly-polygon>
            <poly-mesh id="ce-mesh" class="ce-target" src="/gallery/obj/chicken.obj"></poly-mesh>
            <poly-transform-controls id="ce-tc" target=".ce-target"></poly-transform-controls>
          </poly-scene>
        </poly-perspective-camera>
      `;
      const camEl = host.querySelector("#ce-cam") as HTMLElement & {
        getCamera?: () => { state: { rotX?: number }; perspectiveStyle: string; update: (p: { rotX?: number }) => void } | null;
      };
      const sceneEl = host.querySelector("#ce-scene") as HTMLElement & {
        getScene?: () => {
          camera: unknown;
          cameraEl: HTMLElement;
          meshes: () => unknown[];
          applyCamera: () => void;
        } | null;
      };
      const polyEl = host.querySelector("#ce-poly") as HTMLElement;
      sceneEl.addEventListener("polycss:scene-ready", () => {
        sceneReadyEvents += 1;
      });

      const elementsBundle = "./polycss-elements.js";
      await import(/* @vite-ignore */ elementsBundle);

      // Wait for async <poly-mesh> + <poly-transform-controls> gizmos (3 meshes + 9 gizmos = 12).
      await waitUntil(
        () => (sceneEl.getScene()?.meshes().length ?? 0) === 12,
        8000,
        "pre-parsed <poly-mesh> + <poly-transform-controls> mount",
      );
      await nextFrames(2);

      const scene = sceneEl.getScene()!;
      const cam = camEl.getCamera()!;
      const camWrappers = camEl.querySelectorAll(".polycss-camera").length;
      assert(fetches === 1, `Expected 1 fetch on pre-parsed upgrade, got ${fetches}`);
      assert(sceneReadyEvents === 1, `Expected 1 scene-ready event, got ${sceneReadyEvents}`);
      assert(camWrappers === 1, `Expected 1 .polycss-camera wrapper, got ${camWrappers}`);
      assert(scene.camera === cam, "Scene did not adopt ancestor camera handle");

      // Removing <poly-polygon> must remove its mesh cleanly (zero zombie leak from pre-connect attr upgrade).
      polyEl.remove();
      assert(
        scene.meshes().length === 11,
        `Expected 11 meshes after removing <poly-polygon>, got ${scene.meshes().length}`,
      );

      // Live perspective change survives applyCamera(), and unrelated attr preserves orbit state.
      cam.update({ rotX: 25 });
      camEl.setAttribute("perspective", "1600");
      camEl.setAttribute("zoom", "1.5");
      scene.applyCamera();
      assert(cam.perspectiveStyle === "1600px", `Expected live perspectiveStyle 1600px, got ${cam.perspectiveStyle}`);
      assert(scene.cameraEl.style.perspective === "1600px", `Expected cameraEl perspective 1600px, got ${scene.cameraEl.style.perspective}`);
      assert(cam.state.rotX === 25, `Expected live rotX 25 preserved, got ${cam.state.rotX}`);

      // Disconnect + reconnect camera tree must cleanly remount with 1 wrapper and exact mesh count.
      camEl.remove();
      assert(sceneEl.getScene() === null, "Expected scene destroyed on camera disconnect");
      host.appendChild(camEl);
      await waitUntil(
        () => (sceneEl.getScene()?.meshes().length ?? 0) === 11,
        8000,
        "reconnected <poly-perspective-camera> remount",
      );
      const afterReconnectWrappers = camEl.querySelectorAll(".polycss-camera").length;
      assert(afterReconnectWrappers === 1, `Expected 1 wrapper after reconnect, got ${afterReconnectWrappers}`);
      assert(fetches === 2, `Expected exactly 2 total fetches (1 initial + 1 reconnect), got ${fetches}`);

      return `fetches=${fetches}, wrappers=${afterReconnectWrappers}, meshes=12->11, persp=${cam.perspectiveStyle}`;
    } finally {
      window.fetch = origFetch;
      host.innerHTML = "";
    }
  },
};

declare global {
  interface Window {
    __polycssLifecycleReady?: boolean;
    __polycssLifecycleCases?: string[];
    __runLifecycleCase?: (id: string) => Promise<LifecycleCaseResult>;
  }
}

window.__polycssLifecycleCases = Object.keys(CASES);
window.__runLifecycleCase = async (id: string): Promise<LifecycleCaseResult> => {
  const fn = CASES[id];
  if (!fn) {
    return { ok: false, detail: `Unknown lifecycle case: ${id}` };
  }
  try {
    const detail = await fn();
    return { ok: true, detail };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
};
window.__polycssLifecycleReady = true;
