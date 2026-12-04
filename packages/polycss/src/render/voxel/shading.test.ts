import { describe, expect, it } from "vitest";
import { canonicalBrushColor, shadeBrushColor } from "./shading";

describe("voxel shading", () => {
  it("preserves translucent alpha without producing NaN channels", () => {
    const shaded = shadeBrushColor(
      [0, 0, 1],
      "rgba(255, 128, 64, 0.5)",
      { direction: [0, 0, 1], color: "#ffffff", intensity: 1 },
      { color: "#ffffff", intensity: 0.4 },
    );
    expect(shaded).toMatch(/^rgba\(\d+, \d+, \d+, 0\.5\)$/);
    expect(shaded).not.toContain("NaN");
  });

  it("shades opaque hex colors into valid hex output", () => {
    const shaded = shadeBrushColor(
      [0, 0, 1],
      "#ff8040",
      { direction: [0, 0, 1], color: "#ffffff", intensity: 1 },
      { color: "#ffffff", intensity: 0.4 },
    );
    expect(shaded).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("canonicalizes opaque and translucent brush colors", () => {
    expect(canonicalBrushColor(undefined)).toBe("#cccccc");
    expect(canonicalBrushColor("rgb(255, 0, 128)")).toBe("#ff0080");
    expect(canonicalBrushColor("rgba(255, 0, 128, 0.5)")).toBe("rgba(255, 0, 128, 0.5)");
  });
});
