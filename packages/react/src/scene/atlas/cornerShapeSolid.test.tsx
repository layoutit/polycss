import { describe, expect, it } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { cornerShapeGeometryForPlan, parseHex, rgbKey } from "@layoutit/polycss-core";
import type { Polygon } from "@layoutit/polycss-core";
import { computeTextureAtlasPlan } from "./paintDefaults";
import { TextureCornerShapeSolidPoly } from "./cornerShapeSolid";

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

describe("TextureCornerShapeSolidPoly", () => {
  it("renders dynamic lighting with non-hoisted and hoisted albedo, plus baked and pointerEvents none", () => {
    const entry = computeTextureAtlasPlan(OCTAGON, 0, {});
    expect(entry).toBeTruthy();
    const geometry = cornerShapeGeometryForPlan(entry!);
    expect(geometry).toBeTruthy();

    const hostA = document.createElement("div");
    const rootA = createRoot(hostA);
    act(() =>
      rootA.render(
        <TextureCornerShapeSolidPoly
          entry={entry!}
          geometry={geometry!}
          textureLighting="dynamic"
          className=" bevel-leaf "
          pointerEvents="none"
          style={{ opacity: 0.8 }}
        />,
      ),
    );
    const uA = hostA.querySelector("u")!;
    expect(uA.getAttribute("style")).toContain("--psr:");
    expect(uA.getAttribute("style")).toMatch(/pointer-events:\s*none/);
    act(() => rootA.unmount());

    const hostB = document.createElement("div");
    const rootB = createRoot(hostB);
    const colorKey = rgbKey(parseHex("#cc4422"));
    act(() =>
      rootB.render(
        <TextureCornerShapeSolidPoly
          entry={entry!}
          geometry={geometry!}
          textureLighting="dynamic"
          solidPaintDefaults={{ dynamicColorKey: colorKey }}
        />,
      ),
    );
    const uB = hostB.querySelector("u")!;
    expect(uB.getAttribute("style")).toContain("--pnx:");
    expect(uB.getAttribute("style")).not.toContain("--psr:");
    act(() => rootB.unmount());

    const hostC = document.createElement("div");
    const rootC = createRoot(hostC);
    act(() =>
      rootC.render(
        <TextureCornerShapeSolidPoly
          entry={{ ...entry!, shadedColor: "#442211" }}
          geometry={geometry!}
          textureLighting="baked"
        />,
      ),
    );
    expect(hostC.querySelector("u")!.getAttribute("style")).toContain("color:#442211");
    act(() => rootC.unmount());

    const hostD = document.createElement("div");
    const rootD = createRoot(hostD);
    act(() =>
      rootD.render(
        <TextureCornerShapeSolidPoly
          entry={{ ...entry!, shadedColor: "", polygon: { ...OCTAGON, data: undefined } }}
          geometry={geometry!}
          textureLighting="baked"
        />,
      ),
    );
    expect(hostD.querySelector("u")!.getAttribute("style")).not.toContain(";color:");
    act(() => rootD.unmount());
  });
});
