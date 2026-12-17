/**
 * Feature tests: solid triangle primitive dispatch (border vs corner-bevel)
 *
 * Covers the resolveSolidTrianglePrimitive observable result via the public
 * renderPolygonsWithStableTriangles API — whether the element gets inline
 * corner-shape paint (corner-bevel) or keeps border-triangle paint (border).
 *
 * We also verify the dispatch from renderPolygonsWithTextureAtlas:
 * triangles use the cheapest supported primitive and fall through correctly.
 */
import { describe, it, expect } from "vitest";
import type { Polygon } from "@layoutit/polycss-core";
import { renderPolygonsWithStableTriangles } from "./stableTriangle";
import { renderPolygonsWithTextureAtlas } from "./renderPolygons";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDoc(options: {
  cornerShape?: boolean;
  solidTriangleSupported?: boolean;
  borderShape?: boolean;
  userAgent?: string;
} = {}): Document {
  const solidTriangleOk = options.solidTriangleSupported !== false;
  const userAgent = options.userAgent ?? (
    solidTriangleOk
      ? "Mozilla/5.0 Chrome/120"
      : "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
  );
  return {
    defaultView: {
      navigator: {
        userAgent,
      },
      CSS: {
        supports: (property: string, value?: string) => {
          if (property === "border-shape") return options.borderShape === true;
          if (property.startsWith("corner-") && value === "bevel") return options.cornerShape === true;
          return false;
        },
      },
      matchMedia: (query: string) => ({
        matches: query.includes("pointer: fine") || query.includes("hover: hover"),
      }),
    },
    createElement(tagName: string) {
      return document.createElement(tagName);
    },
  } as unknown as Document;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const TRIANGLE: Polygon = {
  vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]],
  color: "#ff0000",
};

const TRIANGLE_2: Polygon = {
  vertices: [[1, 0, 0], [2, 0, 0], [1, 1, 0]],
  color: "#00ff00",
};

// ---------------------------------------------------------------------------
// Tests: corner-bevel vs border primitive selection
// ---------------------------------------------------------------------------

describe("solid triangle primitive — corner-bevel vs border", () => {
  it("corner-shape supported → corner paint is classless and CSS-owned", () => {
    const doc = makeDoc({ cornerShape: true });
    const result = renderPolygonsWithStableTriangles([TRIANGLE], { doc });
    expect(result).not.toBeNull();
    const element = result!.rendered[0].element;
    expect(element.className).toBe("");
    expect(element.style.getPropertyValue("corner-top-left-shape")).toBe("");
    expect(element.style.borderWidth).toBe("");
    result!.dispose();
  });

  it("corner-shape NOT supported → border paint is classless", () => {
    const doc = makeDoc({ cornerShape: false });
    const result = renderPolygonsWithStableTriangles([TRIANGLE], { doc });
    expect(result).not.toBeNull();
    const element = result!.rendered[0].element;
    expect(element.className).toBe("");
    expect(element.style.getPropertyValue("corner-top-left-shape")).toBe("");
    result!.dispose();
  });

  it("Firefox UA → uses the large border triangle primitive inline", () => {
    const doc = makeDoc({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0",
    });
    const result = renderPolygonsWithStableTriangles([TRIANGLE], { doc });
    expect(result).not.toBeNull();
    const element = result!.rendered[0].element;
    expect(element.className).toBe("");
    expect(element.style.borderWidth).toBe("0px 48px 96px");
    result!.dispose();
  });

  it("Safari UA with corner-shape → uses the 128px corner-bevel-large primitive inline", () => {
    const doc = makeDoc({
      cornerShape: true,
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15",
    });
    const result = renderPolygonsWithStableTriangles([TRIANGLE], { doc });
    expect(result).not.toBeNull();
    const element = result!.rendered[0].element;
    expect(element.tagName.toLowerCase()).toBe("u");
    expect(element.className).toBe("");
    expect(element.style.width).toBe("128px");
    expect(element.style.height).toBe("128px");
    expect(element.style.borderWidth).toBe("");
    result!.dispose();
  });

  it("Safari UA without corner-shape → renderPolygonsWithStableTriangles returns null", () => {
    const doc = makeDoc({ solidTriangleSupported: false });
    const result = renderPolygonsWithStableTriangles([TRIANGLE], { doc });
    expect(result).toBeNull();
  });

  it("Safari UA → triangle falls through to atlas <s> via renderPolygonsWithTextureAtlas", () => {
    const doc = makeDoc({ solidTriangleSupported: false, borderShape: false });
    const result = renderPolygonsWithTextureAtlas([TRIANGLE], { doc });
    // Safari: u not supported, i disabled (no border-shape), falls to s
    const tags: Record<string, number> = { b: 0, i: 0, s: 0, u: 0 };
    for (const { element } of result.rendered) {
      const tag = element.tagName.toLowerCase();
      tags[tag] = (tags[tag] ?? 0) + 1;
    }
    expect(tags.u).toBe(0);
    expect(tags.s).toBe(1);
    result.dispose();
  });
});

// ---------------------------------------------------------------------------
// Tests: strategy disable interactions with triangle primitive
// ---------------------------------------------------------------------------

describe("solid triangle primitive — strategy disable interactions", () => {
  it("disabling u → triangle goes to <i> when border-shape is supported", () => {
    const doc = makeDoc({ borderShape: true, cornerShape: false });
    const result = renderPolygonsWithTextureAtlas([TRIANGLE], {
      doc,
      strategies: { disable: ["u"] },
    });
    const tags: Record<string, number> = { b: 0, i: 0, s: 0, u: 0 };
    for (const { element } of result.rendered) {
      const tag = element.tagName.toLowerCase();
      tags[tag] = (tags[tag] ?? 0) + 1;
    }
    expect(tags.u).toBe(0);
    expect(tags.i).toBe(1);
    result.dispose();
  });

  it("disabling u and i → triangle falls to atlas <s>", () => {
    const doc = makeDoc({ borderShape: false, cornerShape: false });
    const result = renderPolygonsWithTextureAtlas([TRIANGLE], {
      doc,
      strategies: { disable: ["u", "i"] },
    });
    const tags: Record<string, number> = { b: 0, i: 0, s: 0, u: 0 };
    for (const { element } of result.rendered) {
      const tag = element.tagName.toLowerCase();
      tags[tag] = (tags[tag] ?? 0) + 1;
    }
    expect(tags.u).toBe(0);
    expect(tags.i).toBe(0);
    expect(tags.s).toBe(1);
    result.dispose();
  });

  it("renderPolygonsWithStableTriangles returns null when u is disabled", () => {
    const doc = makeDoc({ cornerShape: true });
    const result = renderPolygonsWithStableTriangles([TRIANGLE], {
      doc,
      strategies: { disable: ["u"] },
    });
    expect(result).toBeNull();
  });

  it("multiple triangles: all use the CSS-owned primitive consistently", () => {
    const doc = makeDoc({ cornerShape: true });
    const result = renderPolygonsWithStableTriangles([TRIANGLE, TRIANGLE_2], { doc });
    expect(result).not.toBeNull();
    for (const { element } of result!.rendered) {
      expect(element.className).toBe("");
      expect(element.style.getPropertyValue("corner-top-left-shape")).toBe("");
      expect(element.style.borderWidth).toBe("");
    }
    result!.dispose();
  });
});
