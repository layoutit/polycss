// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ParseResult, Polygon } from "@layoutit/polycss-core";
import {
  createPolyCamera,
  createPolyFirstPersonControls,
  createPolyMapControls,
  createPolyOrbitControls,
  createPolyOrthographicCamera,
  createPolyPerspectiveCamera,
  createPolyScene,
  createSelect,
  createTransformControls,
  type PolyCameraControlTarget,
} from "../runtime";
import * as runtimeExports from "../runtime";

function makeParseResult(polygons: Polygon[]): ParseResult {
  return { polygons, objectUrls: [], warnings: [], dispose: () => {} };
}

function makeQuad(x0: number, y0: number, z0: number, color = "#cc4422"): Polygon {
  return {
    vertices: [
      [x0, y0, z0],
      [x0 + 1, y0, z0],
      [x0 + 1, y0 + 1, z0],
      [x0, y0 + 1, z0],
    ],
    color,
  };
}

function makeHost(): HTMLDivElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  return host;
}

function makeScene(host: HTMLElement, options: Omit<Parameters<typeof createPolyScene>[1], "camera"> = {}) {
  return createPolyScene(host, { camera: createPolyCamera(), ...options });
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("camera.subscribe", () => {
  it("notifies listeners on update and stops after unsubscribe", () => {
    const persp = createPolyPerspectiveCamera({ rotX: 60, rotY: 45, zoom: 1 });
    const seen: number[] = [];
    const unsub = persp.subscribe((state) => {
      seen.push(state.rotY);
    });

    persp.update({ rotY: 90 });
    persp.update({ rotY: 120 });
    unsub();
    persp.update({ rotY: 135 });

    expect(seen).toEqual([90, 120]);

    const ortho = createPolyOrthographicCamera({ zoom: 2 });
    const zooms: number[] = [];
    const unsubOrtho = ortho.subscribe((state) => zooms.push(state.zoom));
    ortho.update({ zoom: 3 });
    ortho.update({ zoom: 3.5 });
    unsubOrtho();
    ortho.update({ zoom: 4 });
    expect(zooms).toEqual([3, 3.5]);
  });
});

describe("createPolyScene adopt-DOM seams", () => {
  it("adopts caller-owned cameraEl and sceneEl without duplicating or removing them on destroy", () => {
    const host = makeHost();
    host.style.position = "sticky";
    const cameraEl = document.createElement("div");
    cameraEl.className = "custom-cam";
    const sceneEl = document.createElement("div");
    sceneEl.className = "custom-scene";
    cameraEl.appendChild(sceneEl);
    host.appendChild(cameraEl);

    const scene = makeScene(host, {
      elements: { cameraEl, sceneEl },
      autoCenter: false,
    });

    expect(scene.cameraEl).toBe(cameraEl);
    expect(scene.sceneElement).toBe(sceneEl);
    expect(host.style.position).toBe("sticky");
    expect(host.querySelectorAll(".polycss-camera").length).toBe(1);
    expect(host.querySelectorAll(".polycss-scene").length).toBe(1);

    const mesh = scene.add(makeParseResult([makeQuad(0, 0, 0)]));
    expect(mesh.element.parentElement).toBe(sceneEl);

    scene.destroy();

    expect(cameraEl.parentElement).toBe(host);
    expect(sceneEl.parentElement).toBe(cameraEl);
    expect(sceneEl.querySelectorAll(".polycss-mesh").length).toBe(0);
  });

  it("adopts caller-owned mesh wrapper and preserves foreign static children and nested meshes", () => {
    const host = makeHost();
    const scene = makeScene(host, { autoCenter: false });

    const customPivot = document.createElement("div");
    customPivot.className = "user-pivot";
    const wrapper = document.createElement("div");
    wrapper.className = "caller-wrapper";
    const staticBadge = document.createElement("span");
    staticBadge.className = "static-badge";
    staticBadge.textContent = "keep-me";
    const nestedWrapper = document.createElement("div");
    nestedWrapper.className = "nested-mesh-slot";
    wrapper.appendChild(staticBadge);
    wrapper.appendChild(nestedWrapper);
    customPivot.appendChild(wrapper);
    scene.sceneElement.appendChild(customPivot);

    const parentMesh = scene.add(makeParseResult([makeQuad(0, 0, 0, "#aa0000")]), {
      wrapper,
      id: "parent-mesh",
    });
    const childMesh = scene.add(makeParseResult([makeQuad(2, 0, 0, "#00aa00")]), {
      wrapper: nestedWrapper,
      id: "child-mesh",
    });

    expect(parentMesh.element).toBe(wrapper);
    expect(wrapper.parentElement).toBe(customPivot);
    expect(wrapper.classList.contains("polycss-mesh")).toBe(true);
    expect(wrapper.querySelector(".static-badge")).toBe(staticBadge);
    expect(wrapper.querySelector(".nested-mesh-slot")).toBe(nestedWrapper);
    expect(nestedWrapper.querySelectorAll("b,i,s,u").length).toBe(1);

    // Updating parent polygons replaces only parent's engine-owned leaves.
    parentMesh.setPolygons([makeQuad(0, 0, 0, "#0000aa"), makeQuad(1, 0, 0, "#0000aa")]);
    expect(wrapper.querySelector(".static-badge")).toBe(staticBadge);
    expect(wrapper.querySelector(".nested-mesh-slot")).toBe(nestedWrapper);
    expect(nestedWrapper.querySelectorAll("b,i,s,u").length).toBe(1);

    // Removing parent clears parent's owned leaves but keeps wrapper + static + nested child.
    parentMesh.remove();
    expect(wrapper.parentElement).toBe(customPivot);
    expect(wrapper.querySelector(".static-badge")).toBe(staticBadge);
    expect(wrapper.querySelector(".nested-mesh-slot")).toBe(nestedWrapper);
    expect(Array.from(wrapper.children)).toEqual([staticBadge, nestedWrapper]);

    childMesh.remove();
    expect(nestedWrapper.parentElement).toBe(wrapper);
    expect(nestedWrapper.childElementCount).toBe(0);

    scene.destroy();
  });

  it("supports autoCenterSource='explicit' with setCenterPolygons and onAutoCenterOffsetChange", () => {
    const host = makeHost();
    const offsets: Array<[number, number, number]> = [];
    const scene = makeScene(host, {
      autoCenter: true,
      autoCenterSource: "explicit",
      onAutoCenterOffsetChange: (offset) => offsets.push([...offset]),
    });

    // Adding a mesh at x=10..11 must NOT shift explicit autoCenter.
    scene.add(makeParseResult([makeQuad(10, 0, 0)]));
    expect(scene.getAutoCenterOffset()).toEqual([0, 0, 0]);
    expect(offsets).toEqual([]);

    // Explicit polygons at x=4..6, y=2..4, z=0 → center [5, 3, 0].
    scene.setCenterPolygons([
      makeQuad(4, 2, 0),
      makeQuad(5, 3, 0),
    ]);
    expect(scene.getAutoCenterOffset()).toEqual([5, 3, 0]);
    expect(offsets).toEqual([[5, 3, 0]]);

    scene.setCenterPolygons(null);
    expect(scene.getAutoCenterOffset()).toEqual([0, 0, 0]);
    expect(offsets).toEqual([[5, 3, 0], [0, 0, 0]]);

    scene.destroy();
  });

  it("supports per-mesh autoCenter and per-mesh textureLighting overrides", () => {
    const host = makeHost();
    const scene = makeScene(host, {
      autoCenter: false,
      textureLighting: "dynamic",
    });

    const mesh = scene.add(makeParseResult([makeQuad(10, 20, 4)]), {
      autoCenter: true,
      textureLighting: "baked",
    });

    // Polygon vertices should be recentered around origin.
    const xs = mesh.polygons[0].vertices.map((v) => v[0]);
    const ys = mesh.polygons[0].vertices.map((v) => v[1]);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(0, 6);
    expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(0, 6);

    const bakedLeaf = mesh.element.querySelector("b,i,s,u") as HTMLElement;
    expect(bakedLeaf.style.getPropertyValue("--pnx")).toBe("");

    // Switching per-mesh override to dynamic via setTransform re-renders with normal vars.
    mesh.setTransform({ textureLighting: "dynamic" });
    const dynamicLeaf = mesh.element.querySelector("b,i,s,u") as HTMLElement;
    expect(dynamicLeaf.style.getPropertyValue("--pnx")).not.toBe("");

    scene.destroy();
  });

  it("auto-rebakes baked meshes when bakedLightPolicy='auto' and freezes when 'manual'", async () => {
    const readBakedPaint = (meshEl: HTMLElement): string => {
      const leaf = meshEl.querySelector("b,i,s,u") as HTMLElement;
      return (
        leaf.style.color ||
        leaf.style.getPropertyValue("--polycss-paint") ||
        meshEl.style.getPropertyValue("--polycss-paint")
      );
    };

    const hostAuto = makeHost();
    const sceneAuto = makeScene(hostAuto, {
      textureLighting: "baked",
      bakedLightPolicy: "auto",
      directionalLight: { direction: [0, 0, 1], color: "#ffffff", intensity: 2 },
      ambientLight: { color: "#ffffff", intensity: 0.2 },
    });
    const meshAuto = sceneAuto.add(makeParseResult([makeQuad(0, 0, 0, "#cc4422")]));
    const colorBefore = readBakedPaint(meshAuto.element);
    expect(colorBefore).not.toBe("");

    sceneAuto.setOptions({
      directionalLight: { direction: [0, 0, -1], color: "#ffffff", intensity: 2 },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const colorAfter = readBakedPaint(meshAuto.element);
    expect(colorAfter).not.toBe(colorBefore);

    const colorBeforeAmbient = colorAfter;
    sceneAuto.setOptions({
      ambientLight: { color: "#ffffff", intensity: 1.5 },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const colorAfterAmbient = readBakedPaint(meshAuto.element);
    expect(colorAfterAmbient).not.toBe(colorBeforeAmbient);
    sceneAuto.destroy();

    const hostManual = makeHost();
    const sceneManual = makeScene(hostManual, {
      textureLighting: "baked",
      bakedLightPolicy: "manual",
      directionalLight: { direction: [0, 0, 1], color: "#ffffff", intensity: 2 },
    });
    const meshManual = sceneManual.add(makeParseResult([makeQuad(0, 0, 0, "#cc4422")]));
    const manualBefore = readBakedPaint(meshManual.element);
    expect(manualBefore).not.toBe("");
    sceneManual.setOptions({
      directionalLight: { direction: [0, 0, -1], color: "#ffffff", intensity: 2 },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const manualAfter = readBakedPaint(meshManual.element);
    expect(manualAfter).toBe(manualBefore);
    sceneManual.destroy();
  });

  it("supports atomicAtlas with cancellation of superseded versions and synchronous onFrameReady", async () => {
    const host = makeHost();
    const readyCalls: number[] = [];
    const scene = makeScene(host, {
      autoCenter: false,
      textureLighting: "baked",
    });

    const mesh = scene.add(makeParseResult([makeQuad(0, 0, 0, "#112233")]), {
      merge: false,
      atomicAtlas: true,
      onFrameReady: () => {
        readyCalls.push(mesh.element.querySelectorAll("b,i,s,u").length);
      },
    });

    // Wait for initial async pagesReady + decode chain to settle.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(readyCalls.length).toBeGreaterThanOrEqual(1);
    const initialCalls = readyCalls.length;

    // Rapidly push 3 versions; only the final version should commit & fire onFrameReady.
    mesh.setPolygons([makeQuad(0, 0, 0, "#223344"), makeQuad(2, 0, 0, "#223344")]);
    mesh.setPolygons([
      makeQuad(0, 0, 0, "#334455"),
      makeQuad(2, 0, 0, "#334455"),
      makeQuad(4, 0, 0, "#334455"),
    ]);
    mesh.setPolygons([
      makeQuad(0, 0, 0, "#445566"),
      makeQuad(2, 0, 0, "#445566"),
      makeQuad(4, 0, 0, "#445566"),
      makeQuad(6, 0, 0, "#445566"),
    ]);

    // Before microtasks flush, old 1-leaf DOM is still mounted (no blank gap).
    expect(mesh.element.querySelectorAll("b,i,s,u").length).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(mesh.element.querySelectorAll("b,i,s,u").length).toBe(4);
    expect(readyCalls.length).toBe(initialCalls + 1);
    expect(readyCalls[readyCalls.length - 1]).toBe(4);

    scene.destroy();
  });

  it("emits opt-in groundShadowFallback only when no receiver exists and hides it once a receiver mounts", () => {
    const hostOff = makeHost();
    const sceneOff = makeScene(hostOff, {
      directionalLight: { direction: [0.4, -0.7, 0.59], color: "#ffffff", intensity: 1 },
    });
    sceneOff.add(makeParseResult([makeQuad(0, 0, 2)]), { castShadow: true });
    expect(sceneOff.sceneElement.querySelector("svg.polycss-shadow")).toBeNull();
    sceneOff.destroy();

    const hostOn = makeHost();
    const sceneOn = makeScene(hostOn, {
      groundShadowFallback: true,
      debugShadowAttrs: true,
      directionalLight: { direction: [0.4, -0.7, 0.59], color: "#ffffff", intensity: 1 },
    });
    sceneOn.add(makeParseResult([makeQuad(0, 0, 2)]), { castShadow: true });
    const getVisibleGround = () => {
      const el = sceneOn.sceneElement.querySelector(
        'svg.polycss-shadow[data-poly-shadow-type="ground"]',
      ) as SVGSVGElement | null;
      return el && el.style.display !== "none" ? el : null;
    };
    expect(getVisibleGround()).not.toBeNull();

    const receiver = sceneOn.add(makeParseResult([makeQuad(0, 0, 0, "#cccccc")]), {
      receiveShadow: true,
    });
    expect(getVisibleGround()).toBeNull();

    receiver.remove();
    receiver.dispose();
    expect(getVisibleGround()).not.toBeNull();
    sceneOn.destroy();
  });

  it("supports adopting sceneEl directly as wrapper without clobbering scene transform or class", () => {
    const host = makeHost();
    const scene = makeScene(host, { autoCenter: false });
    const beforeTransform = scene.sceneElement.style.transform;
    const direct = scene.add(makeParseResult([makeQuad(0, 0, 0, "#44aa88")]), {
      wrapper: scene.sceneElement,
      excludeFromAutoCenter: true,
    });
    expect(scene.sceneElement.classList.contains("polycss-mesh")).toBe(false);
    expect(scene.sceneElement.style.transform).toBe(beforeTransform);
    expect(scene.sceneElement.querySelectorAll("b,i,s,u").length).toBe(1);

    direct.remove();
    direct.dispose();
    expect(scene.sceneElement.querySelectorAll("b,i,s,u").length).toBe(0);
    expect(scene.sceneElement.parentNode).toBe(scene.cameraEl);
    scene.destroy();
  });
});

describe("controls, select, and transform-controls guards", () => {
  it("orbit/map/fpv controls accept PolyCameraControlTarget and preserve host styles when drag/look disabled", () => {
    const host = makeHost();
    host.style.cursor = "cell";
    host.style.touchAction = "pan-y";
    host.style.userSelect = "text";

    const cameraEl = document.createElement("div");
    host.appendChild(cameraEl);
    const camera = createPolyCamera({ rotX: 60, rotY: 45, zoom: 1 });
    let applyCount = 0;
    const target: PolyCameraControlTarget = {
      host,
      cameraEl,
      camera,
      applyCamera: () => {
        applyCount += 1;
      },
    };

    const orbit = createPolyOrbitControls(target, { drag: false, wheel: true });
    expect(host.style.cursor).toBe("cell");
    expect(host.style.touchAction).toBe("pan-y");
    expect(host.style.userSelect).toBe("text");
    orbit.update({ drag: false });
    orbit.destroy();
    expect(host.style.cursor).toBe("cell");
    expect(host.style.touchAction).toBe("pan-y");
    expect(host.style.userSelect).toBe("text");

    const map = createPolyMapControls(target, { drag: false });
    expect(host.style.cursor).toBe("cell");
    map.destroy();
    expect(host.style.cursor).toBe("cell");

    const fpv = createPolyFirstPersonControls(target, { lookEnabled: false, moveEnabled: false });
    expect(host.style.cursor).toBe("cell");
    expect(applyCount).toBeGreaterThanOrEqual(1);
    fpv.destroy();
    expect(host.style.cursor).toBe("cell");
  });

  it("orbit controls support right-drag pan without orbiting", () => {
    const host = makeHost();
    const scene = makeScene(host);
    const orbit = createPolyOrbitControls(scene);
    const initialRotX = scene.camera.state.rotX;
    const initialRotY = scene.camera.state.rotY;
    const initialTarget = [...scene.camera.state.target];

    // Right button pointerdown should be ignored by orbit; mousedown/move/up pans target.
    host.dispatchEvent(new PointerEvent("pointerdown", { button: 2, clientX: 100, clientY: 100, pointerId: 1 }));
    host.dispatchEvent(new MouseEvent("mousedown", { button: 2, clientX: 100, clientY: 100 }));
    host.dispatchEvent(new MouseEvent("mousemove", { button: 2, clientX: 150, clientY: 120 }));
    host.dispatchEvent(new MouseEvent("mouseup", { button: 2, clientX: 150, clientY: 120 }));

    expect(scene.camera.state.rotX).toBe(initialRotX);
    expect(scene.camera.state.rotY).toBe(initialRotY);
    expect(scene.camera.state.target).not.toEqual(initialTarget);

    orbit.destroy();
    scene.destroy();
  });

  it("createSelect honors scopeElement so meshes outside the scope are ignored", () => {
    const host = makeHost();
    const scene = makeScene(host, { autoCenter: false });
    const scope = document.createElement("div");
    const insideWrapper = document.createElement("div");
    scope.appendChild(insideWrapper);
    scene.sceneElement.appendChild(scope);

    const insideMesh = scene.add(makeParseResult([makeQuad(0, 0, 0)]), {
      wrapper: insideWrapper,
      id: "inside",
    });
    const outsideMesh = scene.add(makeParseResult([makeQuad(3, 0, 0)]), {
      id: "outside",
    });

    const onChange = vi.fn();
    const select = createSelect(scene, { scopeElement: scope, onChange });

    // Click outside mesh → ignored (no selection).
    outsideMesh.element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(select.selected).toEqual([]);

    // Click inside mesh → selected.
    insideMesh.element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(select.selected).toEqual([insideMesh]);

    select.destroy();
    scene.destroy();
  });

  it("createTransformControls tags gizmo wrappers with data-poly-transform-controls and supports applyTransform=false + setOptions", () => {
    const host = makeHost();
    const scene = makeScene(host, { autoCenter: false });
    const mesh = scene.add(makeParseResult([makeQuad(0, 0, 0)]));

    const tc = createTransformControls(scene, {
      mode: "translate",
      applyTransform: false,
    });
    tc.attach(mesh);

    const gizmoEls = Array.from(
      scene.sceneElement.querySelectorAll("[data-poly-transform-controls]"),
    );
    expect(gizmoEls.length).toBeGreaterThan(0);

    const countBefore = gizmoEls.length;
    tc.setOptions({ showZ: false });
    const countAfter = scene.sceneElement.querySelectorAll("[data-poly-transform-controls]").length;
    expect(countAfter).toBeLessThan(countBefore);

    tc.destroy();
    scene.destroy();
  });

  it("never deadlocks rebakeInFlight across repeated light updates on empty, stableDom, and voxel meshes", () => {
    const host = makeHost();
    const scene = makeScene(host, {
      autoCenter: false,
      textureLighting: "baked",
      bakedLightPolicy: "auto",
      directionalLight: { direction: [0, 0, 1], color: "#ffffff", intensity: 2 },
      ambientLight: { color: "#ffffff", intensity: 0.2 },
    });

    // Initially empty mesh whose light changes before geometry arrives.
    const emptyThenLoaded = scene.add(makeParseResult([]));
    scene.setOptions({ directionalLight: { direction: [0, 0, -1], color: "#ffffff", intensity: 2 } });
    emptyThenLoaded.setPolygons([makeQuad(0, 0, 0, "#cc4422")]);

    const readColor = (el: HTMLElement): string => {
      const leaf = el.querySelector("b,i,s,u") as HTMLElement | null;
      return leaf?.style.backgroundColor || leaf?.style.color || el.style.getPropertyValue("--polycss-paint");
    };
    const c1 = readColor(emptyThenLoaded.element);
    scene.setOptions({ directionalLight: { direction: [0, 0, 1], color: "#ffffff", intensity: 2 } });
    const c2 = readColor(emptyThenLoaded.element);
    scene.setOptions({ directionalLight: { direction: [0, 0, -1], color: "#ffffff", intensity: 2 } });
    const c3 = readColor(emptyThenLoaded.element);
    expect(c2).not.toBe(c1);
    expect(c3).not.toBe(c2);

    // Triangle mesh using stableDom path must also survive repeated rebakes.
    const tri: Polygon = {
      vertices: [[0, 0, 0], [1, 0, 0], [0.5, 1, 0]],
      color: "#cc4422",
    };
    const triMesh = scene.add(makeParseResult([tri]), { merge: false });
    triMesh.setPolygons([{ ...tri, color: "#dd5533" }], { merge: false, stableDom: true });
    const t1 = readColor(triMesh.element);
    scene.setOptions({ directionalLight: { direction: [0, 0, 1], color: "#ffffff", intensity: 2 } });
    const t2 = readColor(triMesh.element);
    scene.setOptions({ directionalLight: { direction: [0, 0, -1], color: "#ffffff", intensity: 2 } });
    const t3 = readColor(triMesh.element);
    expect(t2).not.toBe(t1);
    expect(t3).not.toBe(t2);

    scene.destroy();
  });

  it("setOptions detects textureQuality updates and clearing optional directionalLight/strategies to undefined", () => {
    const host = makeHost();
    const scene = makeScene(host, {
      autoCenter: false,
      textureLighting: "baked",
      bakedLightPolicy: "auto",
      groundShadowFallback: true,
      directionalLight: { direction: [0.4, -0.7, 0.59], color: "#ffffff", intensity: 1.5 },
      ambientLight: { color: "#ffffff", intensity: 0.2 },
      textureQuality: 1,
    });

    const mesh = scene.add(makeParseResult([makeQuad(0, 0, 1, "#cc4422")]), { castShadow: true });
    const leafBefore = mesh.element.querySelector("b,i,s,u") as HTMLElement;
    const colorBefore = leafBefore.style.backgroundColor || leafBefore.style.color;
    expect(scene.sceneElement.querySelectorAll(".polycss-shadows svg path").length).toBeGreaterThan(0);

    // Clearing directionalLight to undefined must hide directional shadow and rebake to ambient-only.
    scene.setOptions({ directionalLight: undefined });
    const shadowSvg = scene.sceneElement.querySelector(".polycss-shadows svg") as SVGSVGElement | null;
    const shadowVisible = Boolean(shadowSvg && shadowSvg.style.display !== "none" && shadowSvg.querySelectorAll("path").length > 0);
    const leafAfterClear = mesh.element.querySelector("b,i,s,u") as HTMLElement;
    const colorAfterClear = leafAfterClear.style.backgroundColor || leafAfterClear.style.color;
    expect(shadowVisible).toBe(false);
    expect(colorAfterClear).not.toBe(colorBefore);

    // Changing textureQuality must re-render meshes.
    scene.setOptions({ textureQuality: 2 });
    const leafAfterQuality = mesh.element.querySelector("b,i,s,u") as HTMLElement;
    expect(leafAfterQuality).not.toBe(leafAfterClear);

    // Disabling then clearing strategies back to undefined must restore quad `<b>` leaves.
    scene.setOptions({ strategies: { disable: ["b", "i", "u"] } });
    expect(mesh.element.querySelector("s")).not.toBeNull();
    scene.setOptions({ strategies: undefined });
    expect(mesh.element.querySelector("b")).not.toBeNull();

    scene.destroy();
  });

  it("applyStableTopologyUpdate preserves per-mesh textureLighting overrides and destroys shadowRoot cleanly", () => {
    const host = makeHost();
    const cameraEl = document.createElement("div");
    cameraEl.className = "polycss-camera";
    const sceneEl = document.createElement("div");
    sceneEl.className = "polycss-scene";
    cameraEl.appendChild(sceneEl);
    host.appendChild(cameraEl);

    const camera = createPolyCamera({ rotX: 30, rotY: 45 });
    const scene = createPolyScene(host, {
      camera,
      elements: { cameraEl, sceneEl },
      autoCenter: false,
      textureLighting: "dynamic",
      groundShadowFallback: true,
      directionalLight: { direction: [0.4, -0.7, 0.59], intensity: 1 },
    });

    const tri: Polygon = {
      vertices: [[0, 0, 1], [1, 0, 1], [0.5, 1, 1]],
      color: "#ffaa00",
    };
    const gizmo = scene.add(makeParseResult([tri]), {
      merge: false,
      castShadow: true,
      textureLighting: "baked",
    });
    // Two equal-count stableDom updates exercise both initial stable-triangle render
    // and in-place applyStableTopologyUpdate.
    gizmo.setPolygons([{ ...tri, color: "#00aaff" }], { merge: false, stableDom: true });
    gizmo.setPolygons([{ ...tri, color: "#ff00aa" }], { merge: false, stableDom: true });
    const leaf = gizmo.element.querySelector("b,i,s,u") as HTMLElement;
    expect(leaf.style.getPropertyValue("--pnx")).toBe("");
    expect(sceneEl.querySelector(".polycss-shadows")).not.toBeNull();

    scene.destroy();
    // Adopted sceneEl must have no orphan `.polycss-shadows` wrapper left behind.
    expect(sceneEl.querySelector(".polycss-shadows")).toBeNull();
  });

  it("translates a sole groundShadowFallback caster via CSS translate without rewriting SVG d, and re-anchors on rotation/light/multi-caster", () => {
    const host = makeHost();
    const scene = makeScene(host, {
      groundShadowFallback: true,
      debugShadowAttrs: true,
      directionalLight: { direction: [0.4, -0.7, 0.59], color: "#ffffff", intensity: 1 },
    });
    const caster = scene.add(makeParseResult([makeQuad(0, 0, 2)]), { castShadow: true });
    const svg = scene.sceneElement.querySelector(
      'svg.polycss-shadow[data-poly-shadow-type="ground"]',
    ) as SVGSVGElement;
    const path = svg.querySelector("path") as SVGPathElement;
    expect(svg).not.toBeNull();
    expect(path).not.toBeNull();

    const initialTransform = svg.style.transform;
    const initialD = path.getAttribute("d");
    expect(svg.style.getPropertyValue("translate")).toBe("");

    let dWrites = 0;
    const origSetAttr = path.setAttribute.bind(path);
    path.setAttribute = (name: string, value: string) => {
      if (name === "d") dWrites++;
      return origSetAttr(name, value);
    };

    // Position-only XY and XYZ moves use CSS `translate` with zero `d` rewrites
    // and without touching `svg.style.transform` (world [x, y, z] -> CSS [y*50, x*50, z*50]).
    caster.setTransform({ position: [2, -1, 0] });
    expect(dWrites).toBe(0);
    expect(path.getAttribute("d")).toBe(initialD);
    expect(svg.style.transform).toBe(initialTransform);
    expect(svg.style.getPropertyValue("translate")).toBe("-50px 100px 0px");

    caster.setTransform({ position: [2, -1, 3] });
    expect(dWrites).toBe(0);
    expect(path.getAttribute("d")).toBe(initialD);
    expect(svg.style.transform).toBe(initialTransform);
    expect(svg.style.getPropertyValue("translate")).toBe("-50px 100px 150px");

    // Returning to the anchor position clears inline `translate` cleanly.
    caster.setTransform({ position: [0, 0, 0] });
    expect(dWrites).toBe(0);
    expect(svg.style.getPropertyValue("translate")).toBe("");

    // Move away again, then rotate: must clear `translate`, emit full `d` once,
    // and re-anchor at the translated position.
    caster.setTransform({ position: [1, 2, 1] });
    expect(svg.style.getPropertyValue("translate")).toBe("100px 50px 50px");
    caster.setTransform({ rotation: [0, 0, 30] });
    expect(dWrites).toBe(1);
    expect(svg.style.getPropertyValue("translate")).toBe("");
    const rotatedTransform = svg.style.transform;
    expect(rotatedTransform).not.toBe(initialTransform);

    // Subsequent position-only move translates relative to the new anchor [1, 2, 1].
    caster.setTransform({ position: [2, 2, 2] });
    expect(dWrites).toBe(1);
    expect(svg.style.transform).toBe(rotatedTransform);
    expect(svg.style.getPropertyValue("translate")).toBe("0px 50px 50px");

    // Light change clears `translate` and re-emits at the current translated position.
    scene.setOptions({ directionalLight: { direction: [-0.5, -0.5, 0.7], color: "#ffffff", intensity: 1 } });
    expect(dWrites).toBe(2);
    expect(svg.style.getPropertyValue("translate")).toBe("");

    // Adding a second caster disables the sole-caster fast path; moving Z emits `d`
    // once (not twice) when `groundCssZ` changes.
    const caster2 = scene.add(makeParseResult([makeQuad(3, 0, 2)]), { castShadow: true });
    const svgAfterAdd = scene.sceneElement.querySelector(
      'svg.polycss-shadow[data-poly-shadow-type="ground"]',
    ) as SVGSVGElement;
    const pathsAfterAdd = Array.from(svgAfterAdd.querySelectorAll("path"));
    expect(pathsAfterAdd).toHaveLength(2);
    let multiDWrites = 0;
    for (const p of pathsAfterAdd) {
      const orig = p.setAttribute.bind(p);
      p.setAttribute = (name: string, value: string) => {
        if (name === "d") multiDWrites++;
        return orig(name, value);
      };
    }
    caster2.setTransform({ position: [0, 0, -2] });
    // Two paths updated once each (one emit, not two).
    expect(multiDWrites).toBe(2);
    expect(svgAfterAdd.style.getPropertyValue("translate")).toBe("");

    scene.destroy();
  });

  it("recomputes ground Z after setPolygons Z change and tolerates 1-ULP Z drift without spurious rebuilds", () => {
    const host = makeHost();
    const scene = makeScene(host, {
      groundShadowFallback: true,
      debugShadowAttrs: true,
      shadow: { lift: 0.05 },
      directionalLight: { direction: [0.4, -0.7, 0.59], color: "#ffffff", intensity: 1 },
    });
    const caster = scene.add(makeParseResult([makeQuad(0, 0, 0)]), {
      castShadow: true,
      rotation: [0, 0, 20],
      scale: [1.5, 2, 1],
    });
    const getGroundSvg = () =>
      scene.sceneElement.querySelector(
        'svg.polycss-shadow[data-poly-shadow-type="ground"]',
      ) as SVGSVGElement;

    const svg0 = getGroundSvg();
    const path0 = svg0.querySelector("path") as SVGPathElement;
    let dWrites0 = 0;
    const orig0 = path0.setAttribute.bind(path0);
    path0.setAttribute = (name: string, value: string) => {
      if (name === "d") dWrites0++;
      return orig0(name, value);
    };

    // Rotated + non-uniformly scaled sole caster uses CSS translate fast path,
    // including the IEEE-754 1-ULP case (0.1 + 0.05) * 50 vs 2.5 + 5.
    caster.setTransform({ position: [0, 0, 0.1] });
    expect(dWrites0).toBe(0);
    expect(svg0.style.getPropertyValue("translate")).toBe("0px 0px 5px");

    // Receiver toggle hides ground shadow in place and clears inline translate; toggling off restores it.
    const floor = scene.add(makeParseResult([makeQuad(-2, -2, -1, "#999999")]), {
      receiveShadow: false,
    });
    caster.setTransform({ position: [1, 0, 0.1] });
    expect(getGroundSvg().style.getPropertyValue("translate")).toBe("0px 50px 0px");
    floor.setTransform({ receiveShadow: true });
    expect(getGroundSvg().style.display).toBe("none");
    expect(getGroundSvg().style.getPropertyValue("translate")).toBe("");
    floor.setTransform({ receiveShadow: false });
    expect(getGroundSvg().style.display).toBe("block");

    // Changing caster polygon Z via setPolygons marks ground Z stale so the next
    // position move snaps the ground plane to the new minZ instead of keeping the old Z.
    caster.setPolygons([makeQuad(0, 0, 2), makeQuad(2, 0, 3)], { merge: false });
    caster.setTransform({ position: [2, 0, 0] });
    const svgAfterPoly = getGroundSvg();
    expect(svgAfterPoly.style.getPropertyValue("translate")).toBe("");
    // minWorldZ = 2, lift = 0.05 -> groundCssZ = (2 + 0.05) * 50 = 102.500px
    expect(svgAfterPoly.style.transform).toContain("102.500px");

    // Non-finite position safely bails out of the fast path instead of writing NaNpx.
    caster.setTransform({ position: [Number.NaN, 0, 0] });
    expect(getGroundSvg().style.getPropertyValue("translate")).toBe("");

    scene.destroy();
  });
});

describe("@layoutit/polycss/runtime subpath hygiene", () => {
  it("exports imperative runtime without custom elements or snapshot exporter", () => {
    expect(typeof runtimeExports.createPolyScene).toBe("function");
    expect(typeof runtimeExports.createPolyCamera).toBe("function");
    expect(typeof runtimeExports.createPolyOrbitControls).toBe("function");
    expect(typeof runtimeExports.createPolyMapControls).toBe("function");
    expect(typeof runtimeExports.createPolyFirstPersonControls).toBe("function");
    expect(typeof runtimeExports.createSelect).toBe("function");
    expect(typeof runtimeExports.createTransformControls).toBe("function");
    expect(typeof runtimeExports.injectPolyBaseStyles).toBe("function");
    expect(typeof runtimeExports.renderPolygonsWithTextureAtlas).toBe("function");
    expect(typeof runtimeExports.createPolyVoxelRenderer).toBe("function");
    expect(typeof runtimeExports.collectPolyRenderStats).toBe("function");

    expect("PolySceneElement" in runtimeExports).toBe(false);
    expect("exportPolySceneSnapshot" in runtimeExports).toBe(false);
    expect("createPolyBox" in runtimeExports).toBe(false);
    expect("createSelectionController" in runtimeExports).toBe(false);
    expect("attachDeclarativeGizmoFallback" in runtimeExports).toBe(false);
    expect("setInlineStyleProperty" in runtimeExports).toBe(false);
    expect(typeof runtimeExports.pointInMeshElement).toBe("function");
  });
});
