import { describe, expect, it } from "vitest";
import type { Polygon, SolidTriangleFrame } from "@layoutit/polycss-core";
import type { InternalRenderTextureAtlasOptions } from "../types";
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
      const colorOnlyOpts: InternalRenderTextureAtlasOptions = {
        textureLighting: "baked",
        optimizeStableTriangleStyle: true,
        stableTriangleUpdateMode: "color-only",
      };
      expect(updatePolygonsWithStableTopology(atlas.rendered, polys, colorOnlyOpts)).toBe(false);
    } finally {
      atlas.dispose();
    }
  });

  it("updates mixed solid quads and triangles in place without replacing DOM elements", () => {
    const initial = [makeQuad(0, "#3b82f6"), makeTri(3, "#e05a2b")];
    const atlas = renderPolygonsWithTextureAtlas(initial, { textureLighting: "baked" });
    const [quadEl, triEl] = atlas.rendered.map((item) => item.element);
    const beforeTriTransform = triEl!.style.transform;
    try {
      const next = [makeQuad(1, "#22c55e"), makeTri(4, "#f59e0b")];
      expect(updatePolygonsWithStableTopology(atlas.rendered, next, { textureLighting: "baked" })).toBe(true);
      expect(atlas.rendered[0]!.element).toBe(quadEl);
      expect(atlas.rendered[1]!.element).toBe(triEl);
      expect(triEl!.style.transform).not.toBe(beforeTriTransform);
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

  it("exercises optimizeStableTriangleStyle modes (plan-only, transform-only, color-only, adaptive)", () => {
    const polys = [makeTri(0, "#cc4422"), makeTri(3, "#2288cc")];
    const atlas = renderPolygonsWithTextureAtlas(polys, { textureLighting: "baked" });
    const triEl = atlas.rendered[0]!.element;
    try {
      const moved = [makeTri(1, "#22cc66"), makeTri(4, "#3399dd")];
      const beforeStyle = triEl.getAttribute("style");

      const planOnlyOpts: InternalRenderTextureAtlasOptions = {
        textureLighting: "baked",
        optimizeStableTriangleStyle: true,
        stableTriangleDebug: "plan-only",
      };
      expect(updatePolygonsWithStableTopology(atlas.rendered, moved, planOnlyOpts)).toBe(true);
      expect(triEl.getAttribute("style")).toBe(beforeStyle);

      const transformOnlyOpts: InternalRenderTextureAtlasOptions = {
        textureLighting: "baked",
        optimizeStableTriangleStyle: true,
        stableTriangleUpdateMode: "transform-only",
      };
      const beforeTransform = triEl.style.transform;
      const beforeColor = triEl.style.color || triEl.style.borderBottomColor || triEl.style.backgroundColor;
      expect(updatePolygonsWithStableTopology(atlas.rendered, moved, transformOnlyOpts)).toBe(true);
      expect(triEl.style.transform).not.toBe(beforeTransform);
      expect(triEl.style.color || triEl.style.borderBottomColor || triEl.style.backgroundColor).toBe(beforeColor);

      const colorOnlyOpts: InternalRenderTextureAtlasOptions = {
        textureLighting: "baked",
        optimizeStableTriangleStyle: true,
        stableTriangleUpdateMode: "color-only",
        stableTriangleColorPolicy: "adaptive",
      };
      const transformAfterMove = triEl.style.transform;
      expect(updatePolygonsWithStableTopology(atlas.rendered, moved, colorOnlyOpts)).toBe(true);
      expect(triEl.style.transform).toBe(transformAfterMove);
      expect(triEl.style.color || triEl.style.borderBottomColor || triEl.style.backgroundColor).not.toBe(beforeColor);

      const adaptiveFullOpts: InternalRenderTextureAtlasOptions = {
        textureLighting: "baked",
        optimizeStableTriangleStyle: true,
        stableTriangleColorPolicy: "adaptive",
      };
      expect(updatePolygonsWithStableTopology(atlas.rendered, [makeTri(2, "#aa22ee"), makeTri(5, "#3399dd")], adaptiveFullOpts)).toBe(true);
      expect(triEl.style.transform).not.toBe(transformAfterMove);
    } finally {
      atlas.dispose();
    }
  });

  it("updates triangles via updateStableTriangleFrame and rejects invalid frames/modes", () => {
    const polys = [makeTri(0, "#cc4422"), makeTri(3, "#2288cc")];
    const atlas = renderPolygonsWithTextureAtlas(polys, { textureLighting: "baked" });
    const triEl = atlas.rendered[0]!.element;
    const frame: SolidTriangleFrame = {
      polygonCount: 2,
      vertices: new Float64Array([
        1, 0, 0, 3, 0, 0, 1, 2, 0,
        4, 0, 0, 6, 0, 0, 4, 2, 0,
      ]),
    };
    try {
      expect(updateStableTriangleFrame(atlas.rendered, polys, frame, { textureLighting: "baked" })).toBe(false);
      const dynamicOpts: InternalRenderTextureAtlasOptions = {
        textureLighting: "dynamic",
        optimizeStableTriangleStyle: true,
      };
      expect(updateStableTriangleFrame(atlas.rendered, polys, frame, dynamicOpts)).toBe(false);
      const adaptiveOpts: InternalRenderTextureAtlasOptions = {
        textureLighting: "baked",
        optimizeStableTriangleStyle: true,
        stableTriangleColorPolicy: "adaptive",
      };
      expect(updateStableTriangleFrame(atlas.rendered, polys, frame, adaptiveOpts)).toBe(false);
      const colorOnlyOpts: InternalRenderTextureAtlasOptions = {
        textureLighting: "baked",
        optimizeStableTriangleStyle: true,
        stableTriangleUpdateMode: "color-only",
      };
      expect(updateStableTriangleFrame(atlas.rendered, polys, frame, colorOnlyOpts)).toBe(false);
      const fullOpts: InternalRenderTextureAtlasOptions = {
        textureLighting: "baked",
        optimizeStableTriangleStyle: true,
      };
      expect(
        updateStableTriangleFrame(
          atlas.rendered,
          polys,
          { polygonCount: 2, vertices: new Float64Array(9) },
          fullOpts,
        ),
      ).toBe(false);

      const styleBeforePlanOnly = triEl.getAttribute("style");
      const planOnlyOpts: InternalRenderTextureAtlasOptions = {
        textureLighting: "baked",
        optimizeStableTriangleStyle: true,
        stableTriangleDebug: "plan-only",
      };
      expect(updateStableTriangleFrame(atlas.rendered, polys, frame, planOnlyOpts)).toBe(true);
      expect(triEl.getAttribute("style")).toBe(styleBeforePlanOnly);

      const transformBefore = triEl.style.transform;
      const transformOnlyOpts: InternalRenderTextureAtlasOptions = {
        textureLighting: "baked",
        optimizeStableTriangleStyle: true,
        stableTriangleUpdateMode: "transform-only",
      };
      expect(updateStableTriangleFrame(atlas.rendered, polys, frame, transformOnlyOpts)).toBe(true);
      expect(triEl.style.transform).not.toBe(transformBefore);

      const movedFrame: SolidTriangleFrame = {
        polygonCount: 2,
        vertices: new Float64Array([
          2, 0, 0, 4, 0, 0, 2, 2, 0,
          5, 0, 0, 7, 0, 0, 5, 2, 0,
        ]),
      };
      const transformBeforeFull = triEl.style.transform;
      expect(updateStableTriangleFrame(atlas.rendered, polys, movedFrame, fullOpts)).toBe(true);
      expect(triEl.style.transform).not.toBe(transformBeforeFull);

      const degenerateFrame: SolidTriangleFrame = {
        polygonCount: 2,
        vertices: new Float64Array([
          0, 0, 0, 0, 0, 0, 0, 0, 0,
          4, 0, 0, 6, 0, 0, 4, 2, 0,
        ]),
      };
      expect(updateStableTriangleFrame(atlas.rendered, polys, degenerateFrame, fullOpts)).toBe(true);
      expect(triEl.style.visibility).toBe("hidden");
    } finally {
      atlas.dispose();
    }
  });
});
