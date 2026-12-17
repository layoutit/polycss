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
import { renderPolygonsWithTextureAtlas, updatePolygonsWithStableTopology } from "./renderPolygons";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDoc(options: {
  cornerShape?: boolean;
  solidTriangleSupported?: boolean;
  borderShape?: boolean;
  pointer?: "fine" | "coarse";
  devicePixelRatio?: number;
  userAgent?: string;
} = {}): Document {
  const solidTriangleOk = options.solidTriangleSupported !== false;
  const pointer = options.pointer ?? "fine";
  const userAgent = options.userAgent ?? (
    solidTriangleOk
      ? "Mozilla/5.0 Chrome/120"
      : "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
  );
  return {
    defaultView: {
      devicePixelRatio: options.devicePixelRatio ?? 1,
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
        matches: pointer === "fine"
          ? (query.includes("pointer: fine") || query.includes("hover: hover"))
          : (query.includes("pointer: coarse") || query.includes("hover: none")),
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

  it("Firefox UA → sets --polycss-tri-size: 96px without inline border-width", () => {
    const doc = makeDoc({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0",
    });
    const result = renderPolygonsWithStableTriangles([TRIANGLE], { doc });
    expect(result).not.toBeNull();
    const element = result!.rendered[0].element;
    expect(element.className).toBe("");
    expect(element.style.getPropertyValue("--polycss-tri-size")).toBe("96px");
    expect(element.style.borderWidth).toBe("");
    result!.dispose();
  });

  it("Desktop Safari UA with corner-shape → sets --polycss-tri-size: 128px without inline width/height", () => {
    const doc = makeDoc({
      cornerShape: true,
      pointer: "fine",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15",
    });
    const result = renderPolygonsWithStableTriangles([TRIANGLE], { doc });
    expect(result).not.toBeNull();
    const element = result!.rendered[0].element;
    expect(element.tagName.toLowerCase()).toBe("u");
    expect(element.className).toBe("");
    expect(element.style.getPropertyValue("--polycss-tri-size")).toBe("128px");
    expect(element.style.width).toBe("");
    expect(element.style.height).toBe("");
    expect(element.style.borderWidth).toBe("");
    result!.dispose();
  });

  it("Retina/scaled desktop Safari UA (DPR=1.5 / DPR=2) with corner-shape → caps --polycss-tri-size at 64px; DPR=3 uses 32px default", () => {
    const ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15";
    const doc15 = makeDoc({ cornerShape: true, pointer: "fine", devicePixelRatio: 1.5, userAgent: ua });
    const doc2 = makeDoc({ cornerShape: true, pointer: "fine", devicePixelRatio: 2, userAgent: ua });
    const doc3 = makeDoc({ cornerShape: true, pointer: "coarse", devicePixelRatio: 3, userAgent: ua });
    const res15 = renderPolygonsWithStableTriangles([TRIANGLE], { doc: doc15 });
    const res2 = renderPolygonsWithStableTriangles([TRIANGLE], { doc: doc2 });
    const res3 = renderPolygonsWithStableTriangles([TRIANGLE], { doc: doc3 });
    expect(res15!.rendered[0].element.style.getPropertyValue("--polycss-tri-size")).toBe("64px");
    expect(res2!.rendered[0].element.style.getPropertyValue("--polycss-tri-size")).toBe("64px");
    expect(res3!.rendered[0].element.style.getPropertyValue("--polycss-tri-size")).toBe("");
    res15!.dispose();
    res2!.dispose();
    res3!.dispose();
  });

  it("optimizeStableTriangleStyle:true still emits --polycss-tri-size on Firefox and WebKit", () => {
    const ffDoc = makeDoc({
      cornerShape: false,
      userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
    });
    const wkDoc = makeDoc({
      cornerShape: true,
      pointer: "fine",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15",
    });
    const opts = { optimizeStableTriangleStyle: true } as Record<string, unknown>;
    const ffRes = renderPolygonsWithStableTriangles([TRIANGLE], { doc: ffDoc, ...opts });
    const wkRes = renderPolygonsWithTextureAtlas([TRIANGLE], { doc: wkDoc, ...opts });
    expect(ffRes!.rendered[0].element.style.getPropertyValue("--polycss-tri-size")).toBe("96px");
    expect(wkRes.rendered[0].element.style.getPropertyValue("--polycss-tri-size")).toBe("128px");
    expect(updatePolygonsWithStableTopology(ffRes!.rendered, [TRIANGLE_2], { doc: ffDoc, ...opts })).toBe(true);
    expect(updatePolygonsWithStableTopology(wkRes.rendered, [TRIANGLE_2], { doc: wkDoc, ...opts })).toBe(true);
    expect(ffRes!.rendered[0].element.style.getPropertyValue("--polycss-tri-size")).toBe("96px");
    expect(wkRes.rendered[0].element.style.getPropertyValue("--polycss-tri-size")).toBe("128px");
    ffRes!.dispose();
    wkRes.dispose();
  });

  it("pins mounted triangle primitive across live DPR flips during stable-topology updates", () => {
    const doc = makeDoc({
      cornerShape: true,
      pointer: "fine",
      devicePixelRatio: 1,
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15",
    });
    const res = renderPolygonsWithStableTriangles([TRIANGLE], { doc });
    const el = res!.rendered[0].element;
    expect(el.style.getPropertyValue("--polycss-tri-size")).toBe("128px");
    // Simulate dragging Safari from a 1x monitor onto a 2x Retina display mid-animation.
    Object.defineProperty(doc.defaultView, "devicePixelRatio", { configurable: true, value: 2 });
    expect(updatePolygonsWithStableTopology(res!.rendered, [TRIANGLE_2], { doc })).toBe(true);
    expect(el.style.getPropertyValue("--polycss-tri-size")).toBe("128px");
    res!.dispose();
  });

  it("Mobile Safari UA with corner-shape → caps --polycss-tri-size at 64px", () => {
    const doc = makeDoc({
      cornerShape: true,
      pointer: "coarse",
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1",
    });
    const result = renderPolygonsWithStableTriangles([TRIANGLE], { doc });
    expect(result).not.toBeNull();
    const element = result!.rendered[0].element;
    expect(element.style.getPropertyValue("--polycss-tri-size")).toBe("64px");
    expect(element.style.width).toBe("");
    expect(element.style.height).toBe("");
    result!.dispose();
  });

  it("Safari UA with corner-shape → sizes u.polycss-corner-shape-solid to 128px desktop / 64px mobile", () => {
    const beveledRect: Polygon = {
      vertices: [[0, 0, 0], [2, 0, 0], [2, 2, 0], [0.5, 2, 0], [0, 1.5, 0]],
      color: "#aaaaaa",
    };
    const desktopDoc = makeDoc({
      cornerShape: true,
      pointer: "fine",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15",
    });
    const mobileDoc = makeDoc({
      cornerShape: true,
      pointer: "coarse",
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1",
    });
    const desktopRes = renderPolygonsWithTextureAtlas([beveledRect], { doc: desktopDoc });
    const mobileRes = renderPolygonsWithTextureAtlas([beveledRect], { doc: mobileDoc });
    expect(desktopRes.rendered[0].element.className).toBe("polycss-corner-shape-solid");
    expect(desktopRes.rendered[0].element.style.width).toBe("128px");
    expect(desktopRes.rendered[0].element.style.height).toBe("128px");
    expect(mobileRes.rendered[0].element.style.width).toBe("64px");
    expect(mobileRes.rendered[0].element.style.height).toBe("64px");
    desktopRes.dispose();
    mobileRes.dispose();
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
