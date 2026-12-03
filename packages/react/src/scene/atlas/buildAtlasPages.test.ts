/**
 * Smoke tests: buildAtlasPages canvas pipeline (React atlasBrowser copy)
 *
 * happy-dom's canvas stub returns null from getContext("2d"), so pixel-level
 * verification is not possible. We verify:
 *   - the function does not throw on valid plan input
 *   - it returns the correct number of TextureAtlasPage objects
 *   - each page carries the expected width/height from the packed page
 *   - empty plan input produces empty output
 *   - isCancelled() early-exit is respected
 *
 * Note: `url` will be null in the happy-dom environment because canvas.getContext
 * returns null, so `buildAtlasPage` returns `{ url: null }`. That is the
 * expected fall-through in environments without a real 2D canvas context.
 */
import { describe, it, expect, vi } from "vitest";
import type { PackedTextureAtlasEntry, Polygon } from "@layoutit/polycss-core";
import { computeTextureAtlasPlanPublic, expandClipPoints, TEXTURE_TRIANGLE_BLEED } from "@layoutit/polycss-core";
import { buildAtlasPages, drawTexturedAtlasEntry, packTextureAtlasPlansWithScale } from "./index";
import { applyTextureTint, drawImageCover, drawImageUvSample, traceOffsetPolygonPath } from "./buildAtlasPages";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDoc(): Document {
  // Use the real happy-dom document so canvas.toBlob / toDataURL are available.
  return document;
}

function makeDesktopDoc(): Document {
  return {
    defaultView: {
      navigator: { userAgent: "Mozilla/5.0 Chrome/120" },
      CSS: { supports: () => false },
      matchMedia: (query: string) => ({
        matches: query.includes("pointer: fine") || query.includes("hover: hover"),
      }),
    },
    createElement: document.createElement.bind(document),
  } as unknown as Document;
}

function neverCancelled(): boolean {
  return false;
}

// ---------------------------------------------------------------------------
// Polygon fixtures
// ---------------------------------------------------------------------------

const SOLID_RECT: Polygon = {
  vertices: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]],
  color: "#ff0000",
};

const SOLID_TRIANGLE: Polygon = {
  vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]],
  color: "#00ff00",
};

// ---------------------------------------------------------------------------
// Helpers: build a packed atlas from solid polygons
// ---------------------------------------------------------------------------

function buildPacked(polygons: Polygon[]): ReturnType<typeof packTextureAtlasPlansWithScale> {
  const plans = polygons.map((p, i) => computeTextureAtlasPlanPublic(p, i));
  return packTextureAtlasPlansWithScale(plans, 1, makeDesktopDoc());
}

function makeCtx(): {
  ctx: CanvasRenderingContext2D;
  drawImage: ReturnType<typeof vi.fn>;
  fillRect: ReturnType<typeof vi.fn>;
} {
  const drawImage = vi.fn();
  const fillRect = vi.fn();
  return {
    drawImage,
    fillRect,
    ctx: {
      save: vi.fn(),
      restore: vi.fn(),
      setTransform: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      clip: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      fillRect,
      drawImage,
    } as unknown as CanvasRenderingContext2D,
  };
}

function repeatedUvEntry(
  textureWrap?: PackedTextureAtlasEntry["polygon"]["textureWrap"],
  textureAlphaMode?: PackedTextureAtlasEntry["polygon"]["textureAlphaMode"],
): PackedTextureAtlasEntry {
  return {
    polygon: {
      vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]],
      color: "#fef1e2",
      texture: "texture.png",
      textureWrap,
      textureAlphaMode,
    },
    x: 0,
    y: 0,
    canvasW: 1,
    canvasH: 1,
    screenPts: [0, 0, 1, 0, 0, 1],
    uvAffine: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    uvSampleRect: { minU: 0, minV: 0, maxU: 1.75, maxV: 1 },
  } as unknown as PackedTextureAtlasEntry;
}

// ---------------------------------------------------------------------------
// Tests: buildAtlasPages smoke
// ---------------------------------------------------------------------------

describe("buildAtlasPages — smoke tests", () => {
  it("returns an empty array for empty pages input", async () => {
    const result = await buildAtlasPages([], "baked", makeDoc(), 1, neverCancelled);
    expect(result).toEqual([]);
  });

  it("does not throw for a single solid-polygon page", async () => {
    const { packed, atlasScale } = buildPacked([SOLID_RECT]);
    await expect(
      buildAtlasPages(packed.pages, "baked", makeDoc(), atlasScale, neverCancelled),
    ).resolves.toBeDefined();
  });

  it("returns one TextureAtlasPage per packed page", async () => {
    const { packed, atlasScale } = buildPacked([SOLID_RECT, SOLID_TRIANGLE]);
    const pages = await buildAtlasPages(packed.pages, "baked", makeDoc(), atlasScale, neverCancelled);
    expect(pages.length).toBe(packed.pages.length);
  });

  it("each returned page has width and height matching the packed page", async () => {
    const { packed, atlasScale } = buildPacked([SOLID_RECT]);
    const pages = await buildAtlasPages(packed.pages, "baked", makeDoc(), atlasScale, neverCancelled);
    for (let i = 0; i < pages.length; i++) {
      expect(pages[i].width).toBe(packed.pages[i].width);
      expect(pages[i].height).toBe(packed.pages[i].height);
    }
  });

  it("isCancelled early-exit: returns fewer pages when cancelled after first", async () => {
    const { packed, atlasScale } = buildPacked([SOLID_RECT, SOLID_TRIANGLE]);
    if (packed.pages.length < 2) {
      // If both polygons pack onto one page, skip this test
      return;
    }
    let callCount = 0;
    const cancelAfterFirst = () => {
      callCount++;
      return callCount > 1;
    };
    const pages = await buildAtlasPages(packed.pages, "baked", makeDoc(), atlasScale, cancelAfterFirst);
    expect(pages.length).toBeLessThan(packed.pages.length);
  });

  it("does not throw for dynamic lighting mode", async () => {
    const { packed, atlasScale } = buildPacked([SOLID_RECT]);
    await expect(
      buildAtlasPages(packed.pages, "dynamic", makeDoc(), atlasScale, neverCancelled),
    ).resolves.toBeDefined();
  });

  it("url field is present on each returned page (may be null in stub env)", async () => {
    const { packed, atlasScale } = buildPacked([SOLID_RECT]);
    const pages = await buildAtlasPages(packed.pages, "baked", makeDoc(), atlasScale, neverCancelled);
    for (const page of pages) {
      // url is either a string (data URL / blob URL) or null (stub canvas env)
      expect(page.url === null || typeof page.url === "string").toBe(true);
    }
  });

  it("draws repeated glTF texture tiles for affine UVs", () => {
    const { ctx, drawImage } = makeCtx();
    const image = { naturalWidth: 512, naturalHeight: 512, width: 512, height: 512 } as HTMLImageElement;

    drawTexturedAtlasEntry(
      ctx,
      repeatedUvEntry({ s: "repeat", t: "repeat" }),
      image,
      1,
    );

    expect(drawImage.mock.calls.map((call) => [call[1], call[2]])).toEqual([
      [0, 0],
      [512, 0],
    ]);
  });

  it("keeps legacy single-tile drawing without explicit texture wrap", () => {
    const { ctx, drawImage } = makeCtx();
    const image = { naturalWidth: 512, naturalHeight: 512, width: 512, height: 512 } as HTMLImageElement;

    drawTexturedAtlasEntry(ctx, repeatedUvEntry(), image, 1);

    expect(drawImage.mock.calls.map((call) => [call[1], call[2]])).toEqual([[0, 0]]);
  });

  it("fills opaque texture alpha with the polygon base color", () => {
    const { ctx, fillRect } = makeCtx();
    const image = { naturalWidth: 512, naturalHeight: 512, width: 512, height: 512 } as HTMLImageElement;

    drawTexturedAtlasEntry(
      ctx,
      repeatedUvEntry({ s: "repeat", t: "repeat" }, "opaque"),
      image,
      1,
    );

    expect(fillRect).toHaveBeenCalledWith(0, 0, 1, 1);
  });
});

describe("drawTexturedAtlasEntry — textured-triangle clip bleed", () => {
  function makeClipCtx() {
    const moveTo = vi.fn();
    const lineTo = vi.fn();
    return {
      moveTo,
      lineTo,
      ctx: {
        save: vi.fn(),
        restore: vi.fn(),
        setTransform: vi.fn(),
        beginPath: vi.fn(),
        moveTo,
        lineTo,
        closePath: vi.fn(),
        clip: vi.fn(),
        fillRect: vi.fn(),
        drawImage: vi.fn(),
      } as unknown as CanvasRenderingContext2D,
    };
  }

  const SCREEN_PTS = [0, 0, 40, 0, 0, 40];

  function triangleClipEntry(bleedRatio?: number): PackedTextureAtlasEntry {
    return {
      polygon: {
        vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]],
        color: "#ffffff",
        texture: "texture.png",
      },
      x: 10,
      y: 20,
      canvasW: 40,
      canvasH: 40,
      screenPts: SCREEN_PTS,
      textureTriangles: [{ screenPts: SCREEN_PTS }],
      bleedRatio,
    } as unknown as PackedTextureAtlasEntry;
  }

  function tracedPoints(entry: PackedTextureAtlasEntry): number[] {
    const { ctx, moveTo, lineTo } = makeClipCtx();
    const image = { naturalWidth: 64, naturalHeight: 64, width: 64, height: 64 } as HTMLImageElement;
    drawTexturedAtlasEntry(ctx, entry, image, 1);
    return [...moveTo.mock.calls, ...lineTo.mock.calls].flatMap((call) => [call[0], call[1]]);
  }

  function expectedPoints(ratio: number): number[] {
    const expanded = expandClipPoints(SCREEN_PTS, TEXTURE_TRIANGLE_BLEED * ratio);
    return [0, 1, 2].flatMap((i) => [10 + expanded[i * 2], 20 + expanded[i * 2 + 1]]);
  }

  it("scales the clip expansion by entry.bleedRatio (seamBleed=0 disables it)", () => {
    // bleedRatio is stamped from seamBleedPrimitiveRatio(options.seamBleed); the
    // drifted copy ignored it and always expanded by the full bleed.
    expect(tracedPoints(triangleClipEntry(0))).toEqual(expectedPoints(0));
    expect(tracedPoints(triangleClipEntry(0.5))).toEqual(expectedPoints(0.5));
  });

  it("defaults a missing bleedRatio to the full triangle bleed", () => {
    expect(tracedPoints(triangleClipEntry(undefined))).toEqual(expectedPoints(1));
    expect(tracedPoints(triangleClipEntry(undefined))).not.toEqual(expectedPoints(0));
  });
});

describe("buildAtlasPages — canvas tint, cover, UV sample, and offset path helpers", () => {
  it("applyTextureTint multiplies opaque pixels in linear light and leaves transparent pixels untouched", () => {
    // Pixel 0: opaque mid-gray (128, 128, 128, 255); Pixel 1: fully transparent (200, 100, 50, 0);
    // Pixel 2: very dark sRGB (5, 5, 5, 255) exercising the linear segment <= 0.04045 / 0.0031308.
    const data = new Uint8ClampedArray([
      128, 128, 128, 255,
      200, 100, 50, 0,
      5, 5, 5, 255,
    ]);
    const putImageData = vi.fn();
    const ctx = {
      getImageData: vi.fn(() => ({ data })),
      putImageData,
    } as unknown as CanvasRenderingContext2D;

    applyTextureTint(ctx, 2, 4, 3, 1, { r: 0.5, g: 1.0, b: 0.25 }, 2);
    expect(putImageData).toHaveBeenCalledTimes(1);
    // Linear 0.5 on sRGB 128 (~0.2159 linear -> 0.1079 -> ~93 sRGB), g unchanged (128), b darker than r.
    expect(data[0]).toBeGreaterThan(80);
    expect(data[0]).toBeLessThan(110);
    expect(data[1]).toBe(128);
    expect(data[2]).toBeLessThan(data[0]);
    // Transparent pixel must remain untouched.
    expect(Array.from(data.slice(4, 8))).toEqual([200, 100, 50, 0]);
    // Dark pixel linear branch stays clamped in [0, 255].
    expect(data[8]).toBeLessThanOrEqual(5);
    expect(data[9]).toBe(5);
  });

  it("drawImageCover scales and centers an image to cover target dimensions", () => {
    const { ctx, drawImage } = makeCtx();
    const img = { naturalWidth: 100, naturalHeight: 50 } as HTMLImageElement;
    drawImageCover(ctx, img, 10, 20, 40, 40, 2);
    expect(drawImage).toHaveBeenCalledWith(img, -10, 20, 80, 40);
  });

  it("drawImageUvSample samples sub-rects and clamps degenerate 0-width/0-height UVs to 1px", () => {
    const { ctx, drawImage } = makeCtx();
    const img = { naturalWidth: 100, naturalHeight: 100 } as HTMLImageElement;
    drawImageUvSample(ctx, img, { minU: 0.25, maxU: 0.75, minV: 0.1, maxV: 0.6 }, 5, 6, 20, 30, 1);
    expect(drawImage).toHaveBeenCalledWith(img, 25, 10, 50, 50, 5, 6, 20, 30);

    drawImage.mockClear();
    drawImageUvSample(ctx, img, { minU: 0.5, maxU: 0.5, minV: 0.5, maxV: 0.5 }, 0, 0, 10, 10, 1);
    expect(drawImage).toHaveBeenCalledWith(img, 50, 50, 1, 1, 0, 0, 10, 10);
  });

  it("traceOffsetPolygonPath applies offsetX and offsetY to every vertex", () => {
    const moveTo = vi.fn();
    const lineTo = vi.fn();
    const closePath = vi.fn();
    const ctx = { moveTo, lineTo, closePath } as unknown as CanvasRenderingContext2D;
    traceOffsetPolygonPath(ctx, 10, 20, [0, 0, 4, 0, 0, 6], 2, -3);
    expect(moveTo).toHaveBeenCalledWith(12, 17);
    expect(lineTo).toHaveBeenNthCalledWith(1, 16, 17);
    expect(lineTo).toHaveBeenNthCalledWith(2, 12, 23);
    expect(closePath).toHaveBeenCalledTimes(1);
  });
});
