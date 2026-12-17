import { describe, it, expect, beforeEach } from "vitest";
import { injectPolyBaseStyles } from "./styles";

describe("injectPolyBaseStyles", () => {
  beforeEach(() => {
    const existing = document.getElementById("polycss-styles");
    if (existing) existing.remove();
  });

  it("injects a <style> element into document.head", () => {
    injectPolyBaseStyles(document);
    const el = document.getElementById("polycss-styles");
    expect(el).toBeTruthy();
    expect(el?.tagName.toLowerCase()).toBe("style");
  });

  it("is idempotent — calling twice adds only one element", () => {
    injectPolyBaseStyles(document);
    injectPolyBaseStyles(document);
    const els = document.querySelectorAll("#polycss-styles");
    expect(els.length).toBe(1);
  });

  it("sets the style content containing polycss-scene and polycss-camera classes", () => {
    injectPolyBaseStyles(document);
    const el = document.getElementById("polycss-styles")!;
    expect(el.textContent).toContain(".polycss-scene");
    expect(el.textContent).toContain(".polycss-camera");
    expect(el.textContent).toContain("will-change: transform");
  });

  it("puts static polygon rendering defaults on polygon leaf tags", () => {
    injectPolyBaseStyles(document);
    const el = document.getElementById("polycss-styles")!;
    expect(el.textContent).toContain(".polycss-scene i");
    expect(el.textContent).toContain(".polycss-scene b");
    expect(el.textContent).toContain(".polycss-scene s");
    expect(el.textContent).toContain(".polycss-scene u");
    expect(el.textContent).toContain("font-weight: normal");
    expect(el.textContent).toContain("text-decoration: none");
    expect(el.textContent).toContain("box-sizing: border-box");
    expect(el.textContent).toContain("transform-origin: 0 0");
    expect(el.textContent).toContain("backface-visibility: hidden");
    expect(el.textContent).toContain("background-repeat: no-repeat");
    expect(el.textContent).toContain("width: 64px;");
    expect(el.textContent).toContain("height: 64px;");
    expect(el.textContent).toContain("width: var(--polycss-atlas-width, var(--polycss-atlas-size, 64px));");
    expect(el.textContent).toContain("height: var(--polycss-atlas-height, var(--polycss-atlas-size, 64px));");
    expect(el.textContent).toContain("border-width: 0 calc(var(--polycss-tri-size, 32px) * 0.5) var(--polycss-tri-size, 32px) calc(var(--polycss-tri-size, 32px) * 0.5);");
    expect(el.textContent).toContain(".polycss-poly-wrapper > u");
  });

  it("omits dead legacy <q> shadow rules", () => {
    injectPolyBaseStyles(document);
    const el = document.getElementById("polycss-styles")!;
    expect(el.textContent).not.toContain(".polycss-scene q");
    expect(el.textContent).not.toContain("--shadow-proj");
  });

  it("does nothing when doc is null-ish", () => {
    expect(() =>
      injectPolyBaseStyles(null as unknown as Document)
    ).not.toThrow();
  });
});
