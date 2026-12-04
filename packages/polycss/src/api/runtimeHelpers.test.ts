import { afterEach, describe, expect, it, vi } from "vitest";
import type { CameraState, Polygon, Vec3 } from "@layoutit/polycss-core";
import {
  RING_MASK_INNER_RATIO,
  RING_MASK_OUTER_RATIO,
  attachDeclarativeGizmoFallback,
  buildTransformGizmoEntries,
  computeGizmoWrapperPositionCss,
  startDeclarativeArrowDrag,
  startDeclarativePlaneDrag,
  startDeclarativeRingDrag,
  type DeclarativeGizmoDragState,
  type DeclarativeGizmoTarget,
  type TransformGizmoCache,
} from "./controls/gizmoEngine";
import { createSelectionController } from "./controls/selectionEngine";
import {
  applyCameraTransformDirect,
  bindCameraStoreSync,
  createLiveRuntimeCamera,
  writeCameraSnapshotAttrs,
} from "./cameraSnapshotAttrs";
import {
  buildPolyPointerEvent,
  createMeshElementRegistry,
} from "./meshHitTest";
import {
  clearOwnedDomNodes,
  mergeMeshLoadOptions,
  meshSyncTransformEqual,
  pickMeshSyncTransform,
  renderStandaloneMeshIntoWrapper,
  restoreVoxelMeshClass,
  serializeLoadMeshOptions,
} from "./standaloneMesh";
import {
  buildDirectMaterialLeafDescriptor,
  buildFallbackLeafDescriptor,
  buildPolyWrapperTransform,
  cssPropToCamel,
  isAxisAlignedRectUVs,
  readElementDataAttrs,
  readElementStyleRecord,
  syncLeafBorderShapeStyle,
} from "../render/polyLeafDescriptor";
import { computeTextureAtlasPlanPublic } from "../render/textureAtlas";

const QUAD: Polygon = {
  vertices: [
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
  ],
  color: "#ff0000",
  uvs: [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ],
  data: { face: "top" },
  doubleSided: true,
};

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function withFakeLayout(cameraScale: number, fn: () => void): void {
  const TRANSFORM_RE = /translate3d\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px,\s*(-?[\d.]+)px\s*\)/;
  const orig = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function fakeRect(this: Element): DOMRect {
    let x = 0;
    let y = 0;
    let cur: Element | null = this;
    while (cur && cur instanceof HTMLElement) {
      const t = cur.style.transform;
      if (t) {
        const m = TRANSFORM_RE.exec(t);
        if (m) {
          x += parseFloat(m[1]!) * cameraScale;
          y += parseFloat(m[2]!) * cameraScale;
        }
      }
      cur = cur.parentElement;
    }
    const w = this instanceof HTMLElement ? parseFloat(this.style.width || "0") || 0 : 0;
    const h = this instanceof HTMLElement ? parseFloat(this.style.height || "0") || 0 : 0;
    return {
      left: x,
      top: y,
      right: x + w,
      bottom: y + h,
      width: w,
      height: h,
      x,
      y,
      toJSON() {
        return this;
      },
    } as DOMRect;
  };
  try {
    fn();
  } finally {
    Element.prototype.getBoundingClientRect = orig;
  }
}

describe("polyLeafDescriptor", () => {
  it("detects axis-aligned rect UVs and rejects non-rect UVs", () => {
    expect(
      isAxisAlignedRectUVs([
        [0, 0],
        [0.5, 0],
        [0.5, 1],
        [0, 1],
      ]),
    ).toEqual({ u0: 0, u1: 0.5, v0: 0, v1: 1 });
    expect(isAxisAlignedRectUVs([[0, 0], [1, 0], [0, 1]])).toBeNull();
    expect(
      isAxisAlignedRectUVs([
        [0, 0],
        [0.5, 0],
        [1, 1],
        [0, 1],
      ]),
    ).toBeNull();
  });

  it("converts CSS property names and reflects inline style & data attributes", () => {
    expect(cssPropToCamel("--custom-var")).toBe("--custom-var");
    expect(cssPropToCamel("-webkit-mask-image")).toBe("WebkitMaskImage");
    expect(cssPropToCamel("background-color")).toBe("backgroundColor");

    const el = document.createElement("i");
    el.style.backgroundColor = "red";
    el.style.setProperty("--shade", "0.5");
    el.setAttribute("data-poly-index", "3");
    el.setAttribute("id", "ignored");

    expect(readElementStyleRecord(el, { camelCase: true })).toMatchObject({
      backgroundColor: "red",
      "--shade": "0.5",
    });
    expect(readElementStyleRecord(el)).toMatchObject({
      "background-color": "red",
      "--shade": "0.5",
    });
    expect(readElementDataAttrs(el)).toEqual({ "data-poly-index": "3" });
  });

  it("builds direct-material and SSR fallback descriptors plus wrapper transforms", () => {
    const plan = computeTextureAtlasPlanPublic(QUAD, 0, { tileSize: 50, layerElevation: 50 })!;
    expect(plan).not.toBeNull();

    const direct = buildDirectMaterialLeafDescriptor({
      plan,
      material: { texture: "/sprite.png" },
      uvRect: { u0: 0, u1: 0.5, v0: 0, v1: 0.5 },
      className: " custom ",
      pointerEvents: "none",
      imageRendering: "pixelated",
    });
    expect(direct.className).toBe("custom");
    expect(direct.style.backgroundImage).toBe("url(/sprite.png)");
    expect(direct.style.imageRendering).toBe("pixelated");
    expect(direct.style.pointerEvents).toBe("none");
    expect(direct.dataAttrs["data-face"]).toBe("top");
    expect(direct.dataAttrs["data-polycss-double-sided"]).toBe("true");

    const solidFallback = buildFallbackLeafDescriptor({
      plan,
      polygon: QUAD,
      isTextured: false,
      className: "ssr-leaf",
      pointerEvents: "none",
    });
    expect(solidFallback.tag).toBe("b");
    expect(solidFallback.style.backgroundColor).toBe(plan.shadedColor);
    expect(solidFallback.style.pointerEvents).toBe("none");

    const texFallback = buildFallbackLeafDescriptor({
      plan,
      polygon: QUAD,
      isTextured: true,
    });
    expect(texFallback.tag).toBe("s");
    expect(texFallback.style.backgroundColor).toBeUndefined();

    expect(buildPolyWrapperTransform({})).toBeUndefined();
    expect(
      buildPolyWrapperTransform({
        position: [1, 2, 3],
        scale: 2,
        rotation: [10, 20, 30],
      }),
    ).toBe("translate3d(1px, 2px, 3px) scale3d(2, 2, 2) rotateX(10deg) rotateY(20deg) rotateZ(30deg)");
    expect(buildPolyWrapperTransform({ scale: [1, 2, 3] })).toBe("scale3d(1, 2, 3)");

    const leaf = document.createElement("i");
    syncLeafBorderShapeStyle(leaf, "polygon(0 0, 100% 0, 0 100%)", "color: red;", "none", {
      opacity: "0.5",
    });
    expect(leaf.style.pointerEvents).toBe("none");
    expect(leaf.style.opacity).toBe("0.5");
  });
});

describe("cameraSnapshotAttrs & camera store sync", () => {
  it("creates a live runtime camera, writes snapshot attrs, and syncs store bidirectionally", () => {
    let projection: "orthographic" | "perspective" = "perspective";
    let perspectiveStyle = "24000px";
    const cam = createLiveRuntimeCamera({
      zoom: 1.5,
      rotX: 45,
      rotY: 30,
      initialProjection: projection,
      initialPerspectiveStyle: perspectiveStyle,
      getProjection: () => projection,
      getPerspectiveStyle: () => perspectiveStyle,
    });
    expect(cam.type).toBe("perspective");
    expect(cam.perspectiveStyle).toBe("24000px");

    const cameraEl = document.createElement("div");
    const sceneEl = document.createElement("div");
    writeCameraSnapshotAttrs(cameraEl, cam, { applyPerspective: true });
    expect(cameraEl.dataset.polycssCameraProjection).toBe("perspective");
    expect(cameraEl.style.perspective).toBe("24000px");

    const listeners = new Set<() => void>();
    let state: { cameraState: CameraState } = { cameraState: { ...cam.state } };
    const store = {
      getState: () => state,
      subscribe: (fn: () => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      updateCameraFromRef: vi.fn((c: { state: CameraState }) => {
        state = { cameraState: { ...c.state } };
      }),
    };
    const applyCamera = vi.fn();
    const unbind = bindCameraStoreSync(cam, store, () => ({ applyCamera }) as never);

    cam.update({ zoom: 2 });
    expect(store.updateCameraFromRef).toHaveBeenCalledTimes(1);

    state = { cameraState: { ...cam.state, rotY: 90 } };
    for (const fn of listeners) fn();
    expect(cam.state.rotY).toBe(90);
    expect(applyCamera).toHaveBeenCalledTimes(1);

    applyCameraTransformDirect({
      runtimeScene: null,
      sceneEl,
      cameraEl,
      handle: cam,
      autoCenterOffset: [0, 0, 0],
      projection,
      perspectiveStyle,
    });
    expect(sceneEl.style.transform).toContain("rotate(90deg)");

    applyCameraTransformDirect({
      runtimeScene: { applyCamera } as never,
      sceneEl,
      cameraEl,
      handle: cam,
      autoCenterOffset: [0, 0, 0],
      projection,
      perspectiveStyle,
    });
    expect(applyCamera).toHaveBeenCalledTimes(2);
    unbind();
  });
});

describe("meshHitTest registry, pointer events, and standaloneMesh", () => {
  it("registers meshes, resolves hit-test fallback, and builds pointer events", () => {
    type FakeHandle = { id: string; element: HTMLElement };
    const reg = createMeshElementRegistry<FakeHandle>();
    const meshEl = document.createElement("div");
    meshEl.className = "polycss-mesh";
    const leaf = document.createElement("b");
    leaf.getBoundingClientRect = () =>
      ({ left: 10, top: 10, right: 60, bottom: 60, width: 50, height: 50, x: 10, y: 10, toJSON() { return this; } }) as DOMRect;
    meshEl.appendChild(leaf);
    document.body.appendChild(meshEl);

    const handle: FakeHandle = { id: "m1", element: meshEl };
    reg.registerMeshElement(meshEl, handle);
    expect(reg.findPolyMeshHandle(leaf)).toBe(handle);
    expect(reg.findMeshUnderPoint(25, 25)).toBe(handle);
    expect(reg.findMeshUnderPoint(25, 25, () => false)).toBeNull();

    const camEl = document.createElement("div");
    camEl.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100, x: 0, y: 0, toJSON() { return this; } }) as DOMRect;
    const nativeEv = new MouseEvent("click");
    const spyStop = vi.spyOn(nativeEv, "stopPropagation");
    const polyEv = buildPolyPointerEvent({
      handle,
      nativeEvent: nativeEv,
      clientX: 100,
      clientY: 50,
      cameraEl: camEl,
      pointerDownAt: { x: 97, y: 46 },
      resolveHandle: reg.findPolyMeshHandle,
    });
    expect(polyEv.pointer.x).toBeCloseTo(0);
    expect(polyEv.pointer.y).toBeCloseTo(0);
    expect(polyEv.delta).toBe(5);
    polyEv.stopPropagation();
    expect(spyStop).toHaveBeenCalledOnce();

    reg.unregisterMeshElement(meshEl);
    expect(reg.findPolyMeshHandle(leaf)).toBeNull();
  });

  it("mounts standalone mesh leaves preserving static children and restores voxel class", () => {
    const wrapper = document.createElement("div");
    const staticChild = document.createElement("span");
    wrapper.appendChild(staticChild);
    const owned = new Set<Node>();

    const mounted = renderStandaloneMeshIntoWrapper(wrapper, owned, [QUAD], {
      doc: document,
      textureLighting: "baked",
    });
    expect(owned.size).toBe(1);
    expect(wrapper.lastChild).toBe(staticChild);
    mounted.dispose();
    expect(owned.size).toBe(0);
    expect(wrapper.children.length).toBe(1);

    const empty = renderStandaloneMeshIntoWrapper(wrapper, owned, [], {
      doc: document,
      textureLighting: "baked",
    });
    empty.dispose();
    clearOwnedDomNodes(owned);

    const voxelFace = document.createElement("div");
    voxelFace.className = "polycss-voxel-face";
    wrapper.appendChild(voxelFace);
    restoreVoxelMeshClass(wrapper);
    expect(wrapper.classList.contains("polycss-voxel-mesh")).toBe(true);
  });
});

describe("gizmoEngine declarative helpers & selectionEngine", () => {
  it("builds translate/rotate entries, runs declarative drags, and handles camera fallback", () => {
    expect(RING_MASK_INNER_RATIO).toBeLessThan(RING_MASK_OUTER_RATIO);
    const tEntries = buildTransformGizmoEntries({
      mode: "translate",
      polygons: [QUAD],
      size: 1,
      showX: true,
      showY: true,
      showZ: false,
      rotX: 60,
      rotY: 45,
      hoveredKey: "x",
      draggingKey: null,
    });
    expect(tEntries.arrows.length).toBe(4);
    expect(tEntries.planes.length).toBe(1);

    const rEntries = buildTransformGizmoEntries({
      mode: "rotate",
      polygons: [QUAD],
      size: 1,
      showX: true,
      showY: false,
      showZ: true,
      rotX: 60,
      rotY: 45,
      hoveredKey: null,
      draggingKey: "x",
    });
    expect(rEntries.rings.length).toBe(2);
    expect(computeGizmoWrapperPositionCss([1, 2, 3], [QUAD])).toEqual([125, 75, 150]);

    const onObjectChange = vi.fn();
    const rebakeAtlas = vi.fn();
    const target: DeclarativeGizmoTarget = {
      getPosition: () => [10, 20, 30] as Vec3,
      getRotation: () => [0, 0, 0] as Vec3,
      rebakeAtlas,
    };
    const wrapper = document.createElement("div");
    wrapper.setAttribute("data-poly-transform-controls", "");
    const cameraEl = document.createElement("div");
    const planeEl = document.createElement("div");
    planeEl.className = "polycss-transform-gizmo polycss-transform-plane polycss-transform-plane--xy";
    const planeLeaf = document.createElement("b");
    planeLeaf.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 50, bottom: 50, width: 50, height: 50, x: 0, y: 0, toJSON() { return this; } }) as DOMRect;
    planeEl.appendChild(planeLeaf);
    wrapper.appendChild(planeEl);
    cameraEl.appendChild(wrapper);
    document.body.appendChild(cameraEl);

    const state: DeclarativeGizmoDragState<DeclarativeGizmoTarget> = {
      target,
      mode: "translate",
      shaftLengthCss: 100,
      enabled: true,
      showX: true,
      showY: true,
      showZ: true,
      translationSnap: null,
      rotationSnap: null,
      onObjectChange,
    };

    withFakeLayout(2, () => {
      startDeclarativeArrowDrag(tEntries.arrows[0]!.spec, wrapper, 0, 0, () => state);
      window.dispatchEvent(new PointerEvent("pointermove", { clientX: 10, clientY: 0 }));
      window.dispatchEvent(new PointerEvent("pointerup"));
      expect(onObjectChange).toHaveBeenCalledWith({ object: target, position: [15, 20, 30] });

      startDeclarativePlaneDrag(tEntries.planes[0]!.spec, wrapper, 0, 0, () => state);
      window.dispatchEvent(new PointerEvent("pointermove", { clientX: 8, clientY: 6 }));
      window.dispatchEvent(new PointerEvent("pointerup"));
      expect(onObjectChange).toHaveBeenLastCalledWith({ object: target, position: [14, 23, 30] });

      startDeclarativeRingDrag(rEntries.rings[0]!.spec, wrapper, 100, 0, () => ({
        ...state,
        mode: "rotate",
      }));
      window.dispatchEvent(new PointerEvent("pointermove", { clientX: 0, clientY: 100 }));
      window.dispatchEvent(new PointerEvent("pointerup"));
      expect(rebakeAtlas).toHaveBeenCalledOnce();
    });

    const detach = attachDeclarativeGizmoFallback(cameraEl, () => state);
    withFakeLayout(2, () => {
      cameraEl.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 25, clientY: 25 }));
      window.dispatchEvent(new PointerEvent("pointerup"));
    });
    detach();
  });

  it("caches per-handle gizmo polygons across intra-quadrant camera ticks and single-handle hover", () => {
    const cache: TransformGizmoCache = new Map();
    const t1 = buildTransformGizmoEntries({
      mode: "translate",
      polygons: [QUAD],
      size: 1,
      showX: true,
      showY: true,
      showZ: true,
      rotX: 60,
      rotY: 40,
      hoveredKey: null,
      draggingKey: null,
      cache,
    });
    const t2 = buildTransformGizmoEntries({
      mode: "translate",
      polygons: [QUAD],
      size: 1,
      showX: true,
      showY: true,
      showZ: true,
      rotX: 62,
      rotY: 42,
      hoveredKey: null,
      draggingKey: null,
      cache,
    });
    expect(t2.arrows.map((a) => a.polygons)).toEqual(t1.arrows.map((a) => a.polygons));
    for (let i = 0; i < t1.arrows.length; i++) {
      expect(t2.arrows[i]!.polygons).toBe(t1.arrows[i]!.polygons);
    }
    for (let i = 0; i < t1.planes.length; i++) {
      expect(t2.planes[i]!.polygons).toBe(t1.planes[i]!.polygons);
    }

    const tHover = buildTransformGizmoEntries({
      mode: "translate",
      polygons: [QUAD],
      size: 1,
      showX: true,
      showY: true,
      showZ: true,
      rotX: 62,
      rotY: 42,
      hoveredKey: t1.arrows[0]!.spec.key,
      draggingKey: null,
      cache,
    });
    expect(tHover.arrows[0]!.polygons).not.toBe(t2.arrows[0]!.polygons);
    for (let i = 1; i < t2.arrows.length; i++) {
      expect(tHover.arrows[i]!.polygons).toBe(t2.arrows[i]!.polygons);
    }

    const r1 = buildTransformGizmoEntries({
      mode: "rotate",
      polygons: [QUAD],
      size: 1,
      showX: true,
      showY: true,
      showZ: true,
      rotX: 10,
      rotY: 20,
      hoveredKey: null,
      draggingKey: null,
      cache,
    });
    const r2 = buildTransformGizmoEntries({
      mode: "rotate",
      polygons: [QUAD],
      size: 1,
      showX: true,
      showY: true,
      showZ: true,
      rotX: 85,
      rotY: 210,
      hoveredKey: null,
      draggingKey: null,
      cache,
    });
    for (let i = 0; i < r1.rings.length; i++) {
      expect(r2.rings[i]!.polygons).toBe(r1.rings[i]!.polygons);
    }
  });

  it("manages selection add/remove/toggle/clear and click delegation", () => {
    const onChange = vi.fn();
    const onMiss = vi.fn();
    const ctrl = createSelectionController<string>({
      getMultiple: () => true,
      getClearOnMiss: () => true,
      getFilter: () => undefined,
      resolveTarget: (el) => el?.getAttribute("data-id") ?? null,
      onChange,
      onPointerMissed: onMiss,
    });
    ctrl.add("a");
    ctrl.add("a");
    expect(onChange).toHaveBeenCalledTimes(1);
    ctrl.add("b");
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(ctrl.has("a")).toBe(true);
    ctrl.remove("missing");
    ctrl.remove("a");
    ctrl.toggle("b");
    ctrl.toggle("c");
    ctrl.clear();
    expect(ctrl.selected).toEqual([]);

    const host = document.createElement("div");
    const item = document.createElement("div");
    item.setAttribute("data-id", "x");
    host.appendChild(item);
    const detach = ctrl.attach(host);
    item.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(ctrl.selected).toEqual(["x"]);
    item.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(ctrl.selected).toEqual([]);
    host.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onMiss).toHaveBeenCalledOnce();
    detach();
  });

  it("serializes LoadMeshOptions safely across cycles, DAGs, non-plain objects, special numbers, and empty options", () => {
    expect(serializeLoadMeshOptions(undefined)).toBe("");
    expect(serializeLoadMeshOptions({})).toBe("");
    expect(serializeLoadMeshOptions({ mtlUrl: undefined })).toBe("");
    expect(
      serializeLoadMeshOptions(mergeMeshLoadOptions({ mtlUrl: undefined }, undefined, undefined)),
    ).toBe("");

    // True cycle must not throw RangeError.
    const cyclic: Record<string, unknown> = { mtlUrl: "a.mtl" };
    cyclic.self = cyclic;
    expect(() => serializeLoadMeshOptions(cyclic as never)).not.toThrow();

    // Shared non-cyclic DAG object serializes identically to an equivalent literal.
    const shared = { x: 1 };
    expect(serializeLoadMeshOptions({ a: shared, b: shared } as never)).toBe(
      serializeLoadMeshOptions({ a: { x: 1 }, b: { x: 1 } } as never),
    );

    // Value-serialized built-ins (URL, Date, RegExp) distinguish values and match equal copies.
    expect(serializeLoadMeshOptions({ x: new URL("https://a.test/1") } as never)).toBe(
      serializeLoadMeshOptions({ x: new URL("https://a.test/1") } as never),
    );
    expect(serializeLoadMeshOptions({ x: new URL("https://a.test/1") } as never)).not.toBe(
      serializeLoadMeshOptions({ x: new URL("https://b.test/2") } as never),
    );
    expect(serializeLoadMeshOptions({ x: new Date(1000) } as never)).not.toBe(
      serializeLoadMeshOptions({ x: new Date(2000) } as never),
    );
    expect(serializeLoadMeshOptions({ x: /foo/i } as never)).not.toBe(
      serializeLoadMeshOptions({ x: /bar/g } as never),
    );

    // Opaque built-ins / host objects must not collide to "{}".
    expect(serializeLoadMeshOptions({ x: new AbortController().signal } as never)).not.toBe(
      serializeLoadMeshOptions({ x: new AbortController().signal } as never),
    );
    expect(serializeLoadMeshOptions({ x: new Map([["a", 1]]) } as never)).not.toBe(
      serializeLoadMeshOptions({ x: new Map([["b", 2]]) } as never),
    );
    expect(serializeLoadMeshOptions({ x: new Set([1]) } as never)).not.toBe(
      serializeLoadMeshOptions({ x: new Set([2]) } as never),
    );
    expect(serializeLoadMeshOptions({ buf: new Uint8Array([1, 2]) } as never)).not.toBe(
      serializeLoadMeshOptions({ buf: { 0: 1, 1: 2 } } as never),
    );

    // Special numbers and BigInt must not collapse to null or plain numbers.
    const kNan = serializeLoadMeshOptions({ objOptions: { targetSize: Number.NaN } });
    const kInf = serializeLoadMeshOptions({ objOptions: { targetSize: Number.POSITIVE_INFINITY } });
    const kNull = serializeLoadMeshOptions({ objOptions: { targetSize: null as never } });
    expect(kNan).not.toBe(kInf);
    expect(kNan).not.toBe(kNull);
    expect(serializeLoadMeshOptions({ x: BigInt(1) } as never)).not.toBe(
      serializeLoadMeshOptions({ x: 1 } as never),
    );

    // pickMeshSyncTransform / meshSyncTransformEqual coerce undefined === false and handle NaN.
    expect(
      meshSyncTransformEqual(
        pickMeshSyncTransform({ castShadow: undefined, shadowDefinition: Number.NaN }),
        pickMeshSyncTransform({ castShadow: false, shadowDefinition: Number.NaN }),
      ),
    ).toBe(true);
  });
});
