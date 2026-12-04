import { describe, it, expect, afterEach, vi } from "vitest";
import { createApp, h, ref } from "vue";
import type { PolyMeshHandle } from "../scene/events";
import { PolyCamera } from "../camera/PolyCamera";
import { PolyScene } from "../scene/PolyScene";
import {
  PolyBox,
  PolyPlane,
  PolyRing,
  PolyOctahedron,
  PolySphere,
  PolyTetrahedron,
  PolyIcosahedron,
  PolyDodecahedron,
  PolyCylinder,
  PolyCone,
  PolyTorus,
} from "./PolyShapes";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

function renderShape(
  shapeVNode: ReturnType<typeof h> | (() => ReturnType<typeof h>),
  sceneProps: Record<string, unknown> = {},
): HTMLElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const app = createApp({
    setup() {
      return () =>
        h(PolyCamera, {}, {
          default: () =>
            h(PolyScene, sceneProps, {
              default: () => (typeof shapeVNode === "function" ? shapeVNode() : shapeVNode),
            }),
        });
    },
  });
  app.mount(container);
  return container;
}

function hasLeaves(container: HTMLElement): boolean {
  return container.querySelectorAll("i,b,s,u").length > 0;
}

describe("PolyBox (Vue)", () => {
  it("renders leaf DOM inside PolyCamera > PolyScene", () => {
    const container = renderShape(h(PolyBox, { size: 100, color: "#ff6644" }));
    expect(hasLeaves(container)).toBe(true);
  });

  it("threads face overrides into boxPolygons", () => {
    const full = renderShape(h(PolyBox, { size: 100, color: "#ff6644" }));
    const withoutTop = renderShape(h(PolyBox, {
      size: 100,
      color: "#ff6644",
      faces: { top: false },
    }));
    // Voxel camera-facing culling mounts 3 faces for a full box and 2 when top is omitted.
    expect(full.querySelectorAll("i,b,s,u")).toHaveLength(3);
    expect(withoutTop.querySelectorAll("i,b,s,u")).toHaveLength(2);
  });

  it("forwards PolyMesh attrs, class, click handlers, ref handle, and default slot children", () => {
    const onClick = vi.fn();
    const boxRef = ref<PolyMeshHandle | null>(null);
    // Compile-time type check: PolyBox $props must expose full ShapeMeshProps.
    const typedCheck: Partial<InstanceType<typeof PolyBox>["$props"]> = {
      size: 100,
      castShadow: true,
      receiveShadow: false,
      seamBleed: 0,
      merge: true,
      textureLighting: "baked",
      onClick,
    };
    expect(typedCheck.castShadow).toBe(true);
    const container = renderShape(
      () =>
        h(
          PolyBox,
          {
            ref: boxRef,
            size: 100,
            color: "#ff6644",
            castShadow: true,
            class: "custom-vue-box",
            onClick,
          },
          { default: () => h("span", { class: "slot-child" }, "label") },
        ),
      { directionalLight: { direction: [0.4, -0.7, 0.59], intensity: 1 } },
    );
    const meshEl = container.querySelector(".polycss-mesh") as HTMLElement | null;
    expect(meshEl?.classList.contains("custom-vue-box")).toBe(true);
    expect(container.querySelector(".slot-child")?.textContent).toBe("label");
    expect(container.querySelector("svg.polycss-shadow")).not.toBeNull();
    expect(typeof boxRef.value?.rebakeAtlas).toBe("function");
    expect(boxRef.value?.element).toBe(meshEl);
    const leaf = container.querySelector("i,b,s,u") as HTMLElement | null;
    leaf?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("PolyPlane (Vue)", () => {
  it("renders leaf DOM inside PolyCamera > PolyScene", () => {
    const container = renderShape(h(PolyPlane, { axis: 2, size: 50, color: "#cccccc" }));
    expect(hasLeaves(container)).toBe(true);
  });

  it("threads offset into planePolygons", () => {
    const base = renderShape(h(PolyPlane, { axis: 2, size: 1, color: "#cccccc" }));
    const shifted = renderShape(h(PolyPlane, {
      axis: 2,
      size: 1,
      offset: [5, 5],
      color: "#cccccc",
    }));
    const baseTransform = (base.querySelector("i,b,s,u") as HTMLElement).style.transform;
    const shiftedTransform = (shifted.querySelector("i,b,s,u") as HTMLElement).style.transform;
    expect(shiftedTransform).not.toBe(baseTransform);
  });
});

describe("PolyRing (Vue)", () => {
  it("renders leaf DOM inside PolyCamera > PolyScene", () => {
    const container = renderShape(h(PolyRing, { axis: 2, radius: 50, segments: 8 }));
    expect(hasLeaves(container)).toBe(true);
  });
});

describe("PolyOctahedron (Vue)", () => {
  it("renders leaf DOM inside PolyCamera > PolyScene", () => {
    const container = renderShape(
      h(PolyOctahedron, { center: [0, 0, 0], size: 50, color: "#aabbcc" }),
    );
    expect(hasLeaves(container)).toBe(true);
  });
});

describe("PolyTetrahedron (Vue)", () => {
  it("renders leaf DOM inside PolyCamera > PolyScene", () => {
    const container = renderShape(h(PolyTetrahedron, { size: 100, color: "#aabb00" }));
    expect(hasLeaves(container)).toBe(true);
  });
});

describe("PolySphere (Vue)", () => {
  it("renders leaf DOM inside PolyCamera > PolyScene", () => {
    const container = renderShape(h(PolySphere, { radius: 50, subdivisions: 1, color: "#3b82f6" }));
    expect(hasLeaves(container)).toBe(true);
  });
});

describe("PolyIcosahedron (Vue)", () => {
  it("renders leaf DOM inside PolyCamera > PolyScene", () => {
    const container = renderShape(h(PolyIcosahedron, { size: 80, color: "#8800ff" }));
    expect(hasLeaves(container)).toBe(true);
  });
});

describe("PolyDodecahedron (Vue)", () => {
  it("renders leaf DOM inside PolyCamera > PolyScene", () => {
    const container = renderShape(h(PolyDodecahedron, { size: 80, color: "#ff88cc" }));
    expect(hasLeaves(container)).toBe(true);
  });
});

describe("PolyCylinder (Vue)", () => {
  it("renders leaf DOM inside PolyCamera > PolyScene", () => {
    const container = renderShape(
      h(PolyCylinder, { radius: 40, height: 80, radialSegments: 6 }),
    );
    expect(hasLeaves(container)).toBe(true);
  });
});

describe("PolyCone (Vue)", () => {
  it("renders leaf DOM inside PolyCamera > PolyScene", () => {
    const container = renderShape(
      h(PolyCone, { radius: 40, height: 80, radialSegments: 6 }),
    );
    expect(hasLeaves(container)).toBe(true);
  });
});

describe("PolyTorus (Vue)", () => {
  it("renders leaf DOM inside PolyCamera > PolyScene", () => {
    const container = renderShape(
      h(PolyTorus, { radius: 40, tube: 10, radialSegments: 4, tubularSegments: 6 }),
    );
    expect(hasLeaves(container)).toBe(true);
  });
});
