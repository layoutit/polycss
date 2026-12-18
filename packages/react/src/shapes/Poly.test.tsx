import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { Poly } from "./Poly";
import type { PolyProps } from "./types";

type PolyContext = NonNullable<PolyProps["context"]>;

const DEFAULT_CONTEXT: PolyContext = {
  tileSize: 50,
  layerElevation: 50,
};

const FLAT_TRIANGLE_VERTS: [number, number, number][] = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
];

const VERTICAL_QUAD_VERTS: [number, number, number][] = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 0, 1],
  [0, 0, 1],
];

const NON_RECT_QUAD_VERTS: [number, number, number][] = [
  [0, 0, 0],
  [2, 0, 0],
  [2, 1, 0],
  [0, 2, 0],
];

const IRREGULAR_SOLID_VERTS: [number, number, number][] = [
  [0, 0, 0],
  [2, 0, 0],
  [2, 1, 0],
  [1, 2, 0],
  [0, 1, 0],
];

const OFFAXIS_TRIANGLE_VERTS: [number, number, number][] = [
  [0, 0, 0],
  [1, 1, 0],
  [0, 1, 1],
];

const mountedRoots: Array<ReturnType<typeof createRoot>> = [];

function renderPoly(props: Partial<PolyProps> & { vertices: [number, number, number][] }): HTMLElement {
  const container = document.createElement("div");
  const root = createRoot(container);
  mountedRoots.push(root);
  act(() =>
    root.render(
      React.createElement(Poly, {
        context: DEFAULT_CONTEXT,
        color: "#cccccc",
        ...props,
      } as PolyProps),
    ),
  );
  return container;
}

afterEach(() => {
  while (mountedRoots.length > 0) {
    const root = mountedRoots.pop()!;
    act(() => root.unmount());
  }
});

function getPoly(container: HTMLElement): HTMLElement {
  const poly = container.querySelector("i,b,s,u") as HTMLElement | null;
  expect(poly).toBeTruthy();
  return poly!;
}

describe("Poly — solid color polygon", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders a triangle u element and no SVG", () => {
    const container = renderPoly({ vertices: FLAT_TRIANGLE_VERTS });
    const poly = getPoly(container);
    expect(poly.tagName.toLowerCase()).toBe("u");
    expect(poly.classList.contains("polycss-poly")).toBe(false);
    expect(poly.classList.contains("polycss-poly-atlas")).toBe(false);
    expect(poly.classList.contains("polycss-poly-solid")).toBe(false);
    expect(poly.classList.contains("polycss-poly-textured")).toBe(false);
    expect(container.querySelector("svg")).toBeNull();
  });

  it("triangle u element has a matrix3d transform with 16 values", () => {
    const container = renderPoly({ vertices: FLAT_TRIANGLE_VERTS });
    const poly = getPoly(container);
    const match = poly.style.transform.match(/matrix3d\(([^)]+)\)/);
    expect(match).toBeTruthy();
    expect(match![1].split(",").length).toBe(16);
  });

  it("keeps class-owned constants out of inline styles", () => {
    const container = renderPoly({ vertices: FLAT_TRIANGLE_VERTS });
    const poly = getPoly(container);
    expect(poly.style.position).toBe("");
    expect(poly.style.left).toBe("");
    expect(poly.style.top).toBe("");
    expect(poly.style.transformOrigin).toBe("");
    expect(poly.style.backfaceVisibility).toBe("");
    expect(poly.style.backgroundRepeat).toBe("");
  });

  it("renders null for degenerate vertices", () => {
    const container = renderPoly({
      vertices: [
        [0, 0, 0],
        [0, 0, 0],
        [1, 0, 0],
      ],
    });
    expect(container.querySelector("i,b,s,u")).toBeNull();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("renders null for collinear vertices", () => {
    const container = renderPoly({
      vertices: [
        [0, 0, 0],
        [1, 0, 0],
        [2, 0, 0],
      ],
    });
    expect(container.querySelector("i,b,s,u")).toBeNull();
  });
});

describe("Poly — non-horizontal geometry", () => {
  it("renders a vertical quad as a plain rect b element", () => {
    const container = renderPoly({ vertices: VERTICAL_QUAD_VERTS });
    const poly = container.querySelector("b") as HTMLElement | null;
    expect(poly).toBeTruthy();
    expect(poly?.className).toBe("");
    expect(poly!.style.transform).toContain("matrix3d(");
    expect(poly!.style.color).not.toBe("");
    expect(poly!.style.backgroundColor).toBe("");
  });

  it("renders an off-axis triangle as a triangle u element", () => {
    const container = renderPoly({ vertices: OFFAXIS_TRIANGLE_VERTS });
    const poly = getPoly(container);
    expect(poly.tagName.toLowerCase()).toBe("u");
    expect(poly.style.transform).toContain("matrix3d(");
  });

  it("renders a solid non-rect quad as a projective b element", () => {
    const container = renderPoly({ vertices: NON_RECT_QUAD_VERTS });
    const poly = getPoly(container);
    expect(poly.tagName.toLowerCase()).toBe("b");
    expect(poly.style.transform).toContain("matrix3d(");
    expect(poly.style.getPropertyValue("border-shape")).toBe("");
    expect(poly.style.width).toBe("");
    expect(poly.style.height).toBe("");
  });

  it("renders projective solid quads as b on Safari 26.4+ and falls back to atlas on legacy Safari 17", () => {
    const nav = document.defaultView?.navigator ?? window.navigator;
    const userAgent = vi.spyOn(nav, "userAgent", "get");
    vi.stubGlobal("CSS", { supports: () => false });

    try {
      userAgent.mockReturnValue(
        "Mozilla/5.0 AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15",
      );
      const modern = getPoly(renderPoly({ vertices: NON_RECT_QUAD_VERTS }));
      expect(modern.tagName.toLowerCase()).toBe("b");
      expect(modern.style.getPropertyValue("border-shape")).toBe("");

      userAgent.mockReturnValue(
        "Mozilla/5.0 AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
      );
      const legacy = getPoly(renderPoly({ vertices: NON_RECT_QUAD_VERTS }));
      expect(legacy.tagName.toLowerCase()).toBe("s");
      expect(legacy.style.getPropertyValue("border-shape")).toBe("");
    } finally {
      userAgent.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

describe("Poly — texture without UVs", () => {
  it("renders a polygon s element", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
      texture: "https://example.com/tex.png",
    });
    const poly = getPoly(container);
    expect(poly.tagName.toLowerCase()).toBe("s");
  });

  it("does not use CSS filter for baked texture lighting", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
      texture: "https://example.com/tex.png",
    });
    expect(getPoly(container).style.filter).toBe("");
  });

  it("renders direct image leaves from source metadata", () => {
    const container = renderPoly({
      vertices: VERTICAL_QUAD_VERTS,
      textureImageSource: {
        url: "https://example.com/source.png",
        width: 320,
        height: 200,
        sourceRect: { x: 16, y: 24, width: 80, height: 40 },
      },
      texturePresentation: { backend: "image" },
      textureImageRendering: "pixelated",
      doubleSided: true,
    });
    const poly = getPoly(container);
    expect(poly.tagName.toLowerCase()).toBe("s");
    expect(poly.getAttribute("data-polycss-texture-backend")).toBe("image");
    expect(poly.getAttribute("data-polycss-texture-ready")).toBe("true");
    expect(poly.getAttribute("data-polycss-texture-image-rendering")).toBe("pixelated");
    expect(poly.getAttribute("data-polycss-texture-source-width")).toBe("80");
    expect(poly.getAttribute("data-polycss-double-sided")).toBe("true");
    expect(poly.style.backgroundImage).toContain("https://example.com/source.png");
  });
});

describe("Poly — border-shape", () => {
  beforeEach(() => {
    vi.stubGlobal("CSS", {
      supports: vi.fn((property: string) => property === "border-shape"),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders solid non-rect polygons with border-shape when supported", () => {
    const container = renderPoly({ vertices: IRREGULAR_SOLID_VERTS });
    const poly = getPoly(container);
    expect(poly.tagName.toLowerCase()).toBe("i");
    expect(poly.className).toBe("");
    expect(poly.style.boxSizing).toBe("");
    expect(poly.style.borderStyle).toBe("");
    expect(poly.style.borderWidth).toBe("");
    expect(poly.style.color).not.toBe("");
    expect(poly.style.getPropertyValue("border-shape")).toContain("polygon(");
    expect(poly.getAttribute("style")).toMatch(/^transform:\s*[^;]+;border-shape:\s*[^;]+;color:/);
    expect(poly.style.width).toBe("");
    expect(poly.style.height).toBe("");
    expect(poly.style.getPropertyValue("--polycss-local-w")).toBe("");
    expect(poly.style.getPropertyValue("--polycss-local-h")).toBe("");
    expect(poly.style.backgroundImage).toBe("");
  });

  it("keeps textured polygons on atlas when border-shape is supported", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
      texture: "https://example.com/tex.png",
    });
    const poly = getPoly(container);
    expect(poly.style.boxSizing).toBe("");
    expect(poly.style.borderStyle).toBe("");
    expect(poly.style.borderWidth).toBe("");
    expect(poly.style.color).toBe("");
    expect(poly.style.backgroundClip).toBe("");
  });

  it("falls back to atlas for solid non-rect polygons when border-shape is unsupported", () => {
    vi.stubGlobal("CSS", {
      supports: vi.fn(() => false),
    });

    const container = renderPoly({ vertices: IRREGULAR_SOLID_VERTS });
    const poly = getPoly(container);
    expect(poly.tagName.toLowerCase()).toBe("s");
    expect(poly.style.getPropertyValue("border-shape")).toBe("");
  });

  it("falls back to atlas for solid non-rect polygons on non-desktop pointers", () => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: query.includes("pointer: coarse") || query.includes("hover: none"),
    })));

    const container = renderPoly({ vertices: IRREGULAR_SOLID_VERTS });
    const poly = getPoly(container);
    expect(poly.tagName.toLowerCase()).toBe("s");
    expect(poly.style.getPropertyValue("border-shape")).toBe("");
  });
});

describe("Poly — UV-mapped texture", () => {
  beforeEach(() => {
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:test"),
      revokeObjectURL: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders a polygon s element when uvs + texture are provided", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
      texture: "https://example.com/tex.png",
      uvs: [[0, 0], [1, 0], [0, 1]],
    });
    const poly = getPoly(container);
    expect(poly.tagName.toLowerCase()).toBe("s");
    expect(poly.style.transform).toContain("matrix3d(");
  });

});

describe("Poly — material direct path", () => {
  const RECT_QUAD_VERTS: [number, number, number][] = [
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
  ];

  const RECT_UVS: [number, number][] = [
    [0, 1],
    [0, 0],
    [1, 0],
    [1, 1],
  ];

  const MATERIAL = { texture: "https://example.com/atlas.png", key: "atlas" };

  it("renders background-image from material.texture when uvs form an axis-aligned rect", () => {
    const container = renderPoly({
      vertices: RECT_QUAD_VERTS,
      material: MATERIAL,
      uvs: RECT_UVS,
    });
    const poly = getPoly(container);
    // JSDOM may quote the URL: url("...") or url(...)
    expect(poly.style.backgroundImage).toContain(MATERIAL.texture);
  });

  it("renders the matrix3d transform for the direct material path", () => {
    const container = renderPoly({
      vertices: RECT_QUAD_VERTS,
      material: MATERIAL,
      uvs: RECT_UVS,
    });
    const poly = getPoly(container);
    expect(poly.style.transform).toContain("matrix3d(");
    expect(poly.style.width).toBe("");
    expect(poly.style.height).toBe("");
  });

  it("sets backgroundSize and backgroundPosition for a full UV rect [0,1]x[0,1]", () => {
    const container = renderPoly({
      vertices: RECT_QUAD_VERTS,
      material: MATERIAL,
      uvs: RECT_UVS,
    });
    const poly = getPoly(container);
    // For full UVs: du=1, dv=1 → sourceW=canvasW, sourceH=canvasH → 0,0 offset.
    expect(poly.style.backgroundPosition).toBe("0px 0px");
  });

  it("sets correct backgroundPosition for a partial UV slice", () => {
    // Tile (tc=1, tr=0) of a 2×2 grid: u0=0, u1=0.5, vTop=0.5, vBot=0
    const partialUVs: [number, number][] = [
      [0, 0.5], // TL: u0=0, vTop=0.5
      [0, 0],   // TR: u0=0, vBot=0
      [0.5, 0], // BR: u1=0.5, vBot=0
      [0.5, 0.5], // BL: u1=0.5, vTop=0.5
    ];
    const container = renderPoly({
      vertices: RECT_QUAD_VERTS,
      material: MATERIAL,
      uvs: partialUVs,
    });
    const poly = getPoly(container);
    // u0=0 → offsetX=0; vMax=0.5 → offsetY=(1-0.5)*sourceH = 0.5*sourceH
    expect(poly.style.backgroundPosition).toContain("0px");
  });

  it("falls back to atlas path when material is set but UVs are triangle (3 verts)", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
      material: MATERIAL,
      uvs: [[0, 0], [1, 0], [0, 1]],
    });
    const poly = getPoly(container);
    // Triangle UVs → not axis-aligned rect → atlas path → no direct material url
    expect(poly.style.backgroundImage).not.toContain(MATERIAL.texture);
  });

  it("falls back to atlas path when material is set but no uvs provided", () => {
    const container = renderPoly({
      vertices: RECT_QUAD_VERTS,
      material: MATERIAL,
    });
    const poly = getPoly(container);
    // No UVs → not axis-aligned rect → goes through atlas (which has no texture → solid color fallback)
    expect(poly.style.backgroundImage).not.toContain(MATERIAL.texture);
  });
});

describe("Poly — dynamic lighting", () => {
  beforeEach(() => {
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:dyn-test"),
      revokeObjectURL: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("emits per-polygon normal vars in dynamic mode", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
      textureLighting: "dynamic",
    });
    const poly = getPoly(container);
    // The calc-driven background-color + background-blend-mode now live
    // in the global stylesheet (scoped to data-polycss-lighting="dynamic"
    // on the scene). Per-polygon style only carries the surface normal —
    // much smaller payload per element on big meshes.
    expect(poly.style.getPropertyValue("--pnx")).not.toBe("");
    expect(poly.style.getPropertyValue("--pny")).not.toBe("");
    expect(poly.style.getPropertyValue("--pnz")).not.toBe("");
  });

  it("does not emit the dynamic style hooks in baked mode", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
    });
    const poly = getPoly(container);
    expect(poly.style.backgroundBlendMode).toBe("");
    expect(poly.style.getPropertyValue("--pnx")).toBe("");
    expect(poly.getAttribute("style") ?? "").not.toContain("mask-image");
  });
});

describe("Poly — transform props", () => {
  it("renders a wrapper div when position is provided", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
      position: [10, 20, 30],
    });
    const wrapper = container.querySelector(".polycss-poly-wrapper");
    expect(wrapper).toBeTruthy();
  });

  it("wrapper div has translate3d transform from position prop", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
      position: [10, 20, 30],
    });
    const wrapper = container.querySelector(".polycss-poly-wrapper") as HTMLElement;
    expect(wrapper.style.transform).toContain("translate3d(10px, 20px, 30px)");
  });

  it("does not render a wrapper div when transforms are identity", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
      scale: 1,
    });
    expect(container.querySelector(".polycss-poly-wrapper")).toBeNull();
  });

  it("renders a wrapper div when rotation is provided", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
      rotation: [45, 0, 0],
    });
    expect(container.querySelector(".polycss-poly-wrapper")).toBeTruthy();
  });
});

describe("Poly — DOM passthrough", () => {
  it("forwards aria-label", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
      "aria-label": "my polygon",
    });
    expect(getPoly(container).getAttribute("aria-label")).toBe("my polygon");
  });

  it("forwards aria-hidden", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
      "aria-hidden": true,
    });
    expect(getPoly(container).getAttribute("aria-hidden")).toBe("true");
  });

  it("forwards data field as data-* attrs", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
      data: { foo: "bar", num: 42 },
    });
    const poly = getPoly(container);
    expect(poly.getAttribute("data-foo")).toBe("bar");
    expect(poly.getAttribute("data-num")).toBe("42");
  });

  it("applies pointerEvents=none when passed", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
      pointerEvents: "none",
    });
    expect(getPoly(container).style.pointerEvents).toBe("none");
  });

  it("appends custom className to the polygon element", () => {
    const container = renderPoly({
      vertices: FLAT_TRIANGLE_VERTS,
      className: "my-custom-class",
    });
    expect(getPoly(container).classList.contains("my-custom-class")).toBe(true);
  });

  it("unmounts cleanly in StrictMode without leaking solid fallback atlas leaves", () => {
    vi.stubGlobal("CSS", {
      supports: vi.fn(() => false),
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      act(() =>
        root.render(
          React.createElement(
            React.StrictMode,
            null,
            React.createElement(Poly, {
              context: DEFAULT_CONTEXT,
              color: "#cccccc",
              vertices: IRREGULAR_SOLID_VERTS,
            } as PolyProps),
          ),
        ),
      );
      expect(getPoly(container).tagName.toLowerCase()).toBe("s");
      act(() => root.unmount());
      expect(container.querySelector("i,b,s,u")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("preserves user CSS custom properties on corner-shape bevels and cleans up corner-*-shape when transitioning to a triangle", () => {
    const BEVELED_RECT: [number, number, number][] = [
      [0, 0, 0], [2, 0, 0], [2, 2, 0], [0.5, 2, 0], [0, 1.5, 0],
    ];
    vi.stubGlobal("CSS", {
      supports: vi.fn((prop: string, val: string) => prop.startsWith("corner-") && val === "bevel"),
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      act(() =>
        root.render(
          React.createElement(Poly, {
            context: DEFAULT_CONTEXT,
            color: "#3366aa",
            vertices: BEVELED_RECT,
            style: { "--user-var": "42", opacity: 0.7 } as React.CSSProperties,
          }),
        ),
      );
      const bevelEl = getPoly(container);
      expect(bevelEl.tagName.toLowerCase()).toBe("u");
      expect(bevelEl.classList.contains("polycss-corner-shape-solid")).toBe(true);
      expect(bevelEl.style.getPropertyValue("--user-var")).toBe("42");
      expect(bevelEl.style.opacity).toBe("0.7");
      expect(bevelEl.getAttribute("style")).toContain("corner-top-left-shape");

      act(() =>
        root.render(
          React.createElement(Poly, {
            context: DEFAULT_CONTEXT,
            color: "#cc3333",
            vertices: FLAT_TRIANGLE_VERTS,
          }),
        ),
      );
      const triEl = getPoly(container);
      expect(triEl.tagName.toLowerCase()).toBe("u");
      expect(triEl.getAttribute("style") ?? "").not.toContain("corner-");
    } finally {
      act(() => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
