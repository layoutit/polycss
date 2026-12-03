import { describe, expect, it } from "vitest";
import { createApp } from "vue";
import { cornerShapeGeometryForPlan, parseHex, rgbKey } from "@layoutit/polycss-core";
import type { Polygon } from "@layoutit/polycss-core";
import { computeTextureAtlasPlan } from "./paintDefaults";
import { renderTextureCornerShapeSolidPoly } from "./cornerShapeSolid";

// Octagon in XY plane: exact corner-shape bevel solid.
const OCTAGON: Polygon = {
  color: "#cc4422",
  data: { part: "cap" },
  vertices: [
    [2, 0, 0],
    [8, 0, 0],
    [10, 2, 0],
    [10, 8, 0],
    [8, 10, 0],
    [2, 10, 0],
    [0, 8, 0],
    [0, 2, 0],
  ],
};

describe("renderTextureCornerShapeSolidPoly", () => {
  it("renders dynamic lighting with non-hoisted and hoisted albedo, plus baked and pointerEvents none", () => {
    const entry = computeTextureAtlasPlan(OCTAGON, 0, {});
    expect(entry).toBeTruthy();
    const geometry = cornerShapeGeometryForPlan(entry!);
    expect(geometry).toBeTruthy();

    // Dynamic without matching hoisted default -> emits --psr/g/b
    const hostA = document.createElement("div");
    const appA = createApp({
      render: () =>
        renderTextureCornerShapeSolidPoly({
          entry: entry!,
          geometry: geometry!,
          textureLighting: "dynamic",
          className: " bevel-leaf ",
          pointerEvents: "none",
        }),
    });
    appA.mount(hostA);
    const uA = hostA.querySelector("u")!;
    expect(uA.getAttribute("data-part")).toBe("cap");
    expect(uA.getAttribute("style")).toContain("--psr:");
    expect(uA.getAttribute("style")).toContain("pointer-events:none");
    appA.unmount();

    // Dynamic with matching hoisted default -> skips --psr/g/b
    const hostB = document.createElement("div");
    const colorKey = rgbKey(parseHex("#cc4422"));
    const appB = createApp({
      render: () =>
        renderTextureCornerShapeSolidPoly({
          entry: entry!,
          geometry: geometry!,
          textureLighting: "dynamic",
          solidPaintDefaults: { dynamicColorKey: colorKey },
        }),
    });
    appB.mount(hostB);
    const uB = hostB.querySelector("u")!;
    expect(uB.getAttribute("style")).toContain("--pnx:");
    expect(uB.getAttribute("style")).not.toContain("--psr:");
    appB.unmount();

    // Baked with and without shadedColor
    const hostC = document.createElement("div");
    const appC = createApp({
      render: () =>
        renderTextureCornerShapeSolidPoly({
          entry: { ...entry!, shadedColor: "#442211" },
          geometry: geometry!,
          textureLighting: "baked",
        }),
    });
    appC.mount(hostC);
    expect(hostC.querySelector("u")!.getAttribute("style")).toContain("color:#442211");
    appC.unmount();

    const hostD = document.createElement("div");
    const appD = createApp({
      render: () =>
        renderTextureCornerShapeSolidPoly({
          entry: { ...entry!, shadedColor: "", polygon: { ...OCTAGON, data: undefined } },
          geometry: geometry!,
          textureLighting: "baked",
        }),
    });
    appD.mount(hostD);
    expect(hostD.querySelector("u")!.getAttribute("style")).not.toContain(";color:");
    appD.unmount();
  });
});
