import { describe, expect, it } from "vitest";
import type { Polygon, SolidTriangleFrame } from "@layoutit/polycss-core";
import {
  renderPolygonsWithTextureAtlas,
  updatePolygonsWithStableTopology,
  updateStableTriangleFrame,
} from "../renderPolygons";

function makeTri(dx = 0, color = "#e05a2b"): Polygon {
  return {
    vertices: [
      [dx, 0, 0],
      [dx + 2, 0, 0],
      [dx, 2, 0],
    ],
    color,
  };
}

function makeQuad(dx = 0, color = "#3b82f6"): Polygon {
  return {
    vertices: [
      [dx, 0, 0],
      [dx + 2, 0, 0],
      [dx + 2, 2, 0],
      [dx, 2, 0],
    ],
    color,
  };
}

describe("updatePolygonsWithStableTopology & updateStableTriangleFrame", () => {
  it("rejects mismatched lengths, index drift, and color-only mode on non-triangles", () => {
    const polys = [makeQuad(0)];
    const atlas = renderPolygonsWithTextureAtlas(polys, { textureLighting: "baked" });
    try {
      expect(updatePolygonsWithStableTopology(atlas.rendered, [])).toBe(false);
      expect(
        updatePolygonsWithStableTopology(
          [{ ...atlas.rendered[0]!, polygonIndex: 2 }],
          polys,
        ),
      ).toBe(false);
      expect(
        updatePolygonsWithStableTopology(atlas.rendered, polys, {
          textureLighting: "baked",
          optimizeStableTriangleStyle: true,
          stableTriangleUpdateMode: "color-only",
        } as Record<string, unknown>),
      ).toBe(false);
    } finally {
      atlas.dispose();
    }
  });

  it("updates mixed solid quads and triangles in place without replacing DOM elements", () => {
    const initial = [makeQuad(0, "#3b82f6"), makeTri(3, "#e05a2b")];
    const atlas = renderPolygonsWithTextureAtlas(initial, { textureLighting: "baked" });
    const [quadEl, triEl] = atlas.rendered.map((item) => item.element);
    try {
      const next = [makeQuad(1, "#22c55e"), makeTri(4, "#f59e0b")];
      expect(updatePolygonsWithStableTopology(atlas.rendered, next, { textureLighting: "baked" })).toBe(true);
      expect(atlas.rendered[0]!.element).toBe(quadEl);
      expect(atlas.rendered[1]!.element).toBe(triEl);
      expect(triEl!.style.visibility).not.toBe("hidden");

      // Degenerate triangle hides cleanly rather than forcing full rebuild.
      const degenerate: Polygon = {
        vertices: [[0, 0, 0], [0, 0, 0], [0, 0, 0]],
        color: "#f59e0b",
      };
      expect(
        updatePolygonsWithStableTopology(atlas.rendered, [next[0]!, degenerate], { textureLighting: "baked" }),
      ).toBe(true);
      expect(triEl!.style.visibility).toBe("hidden");
    } finally {
      atlas.dispose();
    }
  });

  it("exercises optimizeStableTriangleStyle modes (full, transform-only, color-only, plan-only, adaptive)", () => {
    const polys = [makeTri(0, "#cc4422"), makeTri(3, "#2288cc")];
    const atlas = renderPolygonsWithTextureAtlas(polys, { textureLighting: "baked" });
    try {
      const moved = [makeTri(1, "#ee5533"), makeTri(4, "#3399dd")];
      expect(
        updatePolygonsWithStableTopology(atlas.rendered, moved, {
          textureLighting: "baked",
          optimizeStableTriangleStyle: true,
          stableTriangleUpdateMode: "plan-only",
        } as Record<string, unknown>),
      ).toBe(true);
      expect(
        updatePolygonsWithStableTopology(atlas.rendered, moved, {
          textureLighting: "baked",
          optimizeStableTriangleStyle: true,
          stableTriangleUpdateMode: "transform-only",
        } as Record<string, unknown>),
      ).toBe(true);
      expect(
        updatePolygonsWithStableTopology(atlas.rendered, moved, {
          textureLighting: "baked",
          optimizeStableTriangleStyle: true,
          stableTriangleUpdateMode: "color-only",
          stableTriangleColorPolicy: "adaptive",
        } as Record<string, unknown>),
      ).toBe(true);
      expect(
        updatePolygonsWithStableTopology(atlas.rendered, moved, {
          textureLighting: "baked",
          optimizeStableTriangleStyle: true,
          stableTriangleColorPolicy: "adaptive",
        } as Record<string, unknown>),
      ).toBe(true);
    } finally {
      atlas.dispose();
    }
  });

  it("updates triangles via updateStableTriangleFrame and rejects invalid frames/modes", () => {
    const polys = [makeTri(0, "#cc4422"), makeTri(3, "#2288cc")];
    const atlas = renderPolygonsWithTextureAtlas(polys, { textureLighting: "baked" });
    const frame: SolidTriangleFrame = {
      polygonCount: 2,
      vertices: new Float64Array([
        1, 0, 0, 3, 0, 0, 1, 2, 0,
        4, 0, 0, 6, 0, 0, 4, 2, 0,
      ]),
    };
    try {
      // Rejected when optimizeStableTriangleStyle is off, dynamic, adaptive, color-only, or short buffer.
      expect(updateStableTriangleFrame(atlas.rendered, polys, frame, { textureLighting: "baked" })).toBe(false);
      expect(
        updateStableTriangleFrame(atlas.rendered, polys, frame, {
          textureLighting: "dynamic",
          optimizeStableTriangleStyle: true,
        } as Record<string, unknown>),
      ).toBe(false);
      expect(
        updateStableTriangleFrame(atlas.rendered, polys, frame, {
          textureLighting: "baked",
          optimizeStableTriangleStyle: true,
          stableTriangleColorPolicy: "adaptive",
        } as Record<string, unknown>),
      ).toBe(false);
      expect(
        updateStableTriangleFrame(atlas.rendered, polys, frame, {
          textureLighting: "baked",
          optimizeStableTriangleStyle: true,
          stableTriangleUpdateMode: "color-only",
        } as Record<string, unknown>),
      ).toBe(false);
      expect(
        updateStableTriangleFrame(
          atlas.rendered,
          polys,
          { polygonCount: 2, vertices: new Float64Array(9) },
          { textureLighting: "baked", optimizeStableTriangleStyle: true } as Record<string, unknown>,
        ),
      ).toBe(false);

      // Accepted in full, transform-only, and plan-only modes, plus degenerate triangle hiding.
      expect(
        updateStableTriangleFrame(atlas.rendered, polys, frame, {
          textureLighting: "baked",
          optimizeStableTriangleStyle: true,
        } as Record<string, unknown>),
      ).toBe(true);
      expect(
        updateStableTriangleFrame(atlas.rendered, polys, frame, {
          textureLighting: "baked",
          optimizeStableTriangleStyle: true,
          stableTriangleUpdateMode: "transform-only",
        } as Record<string, unknown>),
      ).toBe(true);
      expect(
        updateStableTriangleFrame(atlas.rendered, polys, frame, {
          textureLighting: "baked",
          optimizeStableTriangleStyle: true,
          stableTriangleUpdateMode: "plan-only",
        } as Record<string, unknown>),
      ).toBe(true);

      const degenerateFrame: SolidTriangleFrame = {
        polygonCount: 2,
        vertices: new Float64Array([
          0, 0, 0, 0, 0, 0, 0, 0, 0,
          4, 0, 0, 6, 0, 0, 4, 2, 0,
        ]),
      };
      expect(
        updateStableTriangleFrame(atlas.rendered, polys, degenerateFrame, {
          textureLighting: "baked",
          optimizeStableTriangleStyle: true,
        } as Record<string, unknown>),
      ).toBe(true);
      expect(atlas.rendered[0]!.element.style.visibility).toBe("hidden");
    } finally {
      atlas.dispose();
    }
  });
});
