/**
 * <poly-scene> custom element tests — registration, attribute parsing,
 * connect/disconnect lifecycle, attribute changes.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PolySceneElement } from "./PolySceneElement";

beforeAll(() => {
  if (!customElements.get("poly-scene")) {
    customElements.define("poly-scene", PolySceneElement);
  }
});

describe("PolySceneElement", () => {
  let host: HTMLElement;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    if (host.parentNode) host.parentNode.removeChild(host);
  });

  describe("registration", () => {
    it("is registered as <poly-scene>", () => {
      expect(customElements.get("poly-scene")).toBe(PolySceneElement);
    });

    it("includes the documented observed attributes", () => {
      const observed = PolySceneElement.observedAttributes;
      expect(observed).toContain("perspective");
      expect(observed).toContain("rot-x");
      expect(observed).toContain("rot-y");
      expect(observed).toContain("zoom");
      expect(observed).toContain("texture-quality");
      expect(observed).toContain("texture-leaf-sizing");
      expect(observed).toContain("texture-backend");
      expect(observed).toContain("texture-projection");
      expect(observed).toContain("directional-direction");
      expect(observed).toContain("directional-color");
      expect(observed).toContain("directional-intensity");
      expect(observed).toContain("ambient-color");
      expect(observed).toContain("ambient-intensity");
      expect(observed).toContain("auto-center");
    });
  });

  describe("connectedCallback", () => {
    it("creates a SceneHandle on connect, exposed via getScene()", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      expect(el.getScene()).toBeNull();
      host.appendChild(el);
      expect(el.getScene()).not.toBeNull();
    });

    it("dispatches polycss:scene-ready on connect", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      let dispatched = false;
      el.addEventListener("polycss:scene-ready", () => {
        dispatched = true;
      });
      host.appendChild(el);
      expect(dispatched).toBe(true);
    });

    it("inserts a .polycss-scene wrapper into the element", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      host.appendChild(el);
      expect(el.querySelector(".polycss-scene")).not.toBeNull();
    });

    it("is idempotent — re-running connectedCallback doesn't recreate the scene", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      host.appendChild(el);
      const first = el.getScene();
      el.connectedCallback();
      expect(el.getScene()).toBe(first);
    });
  });

  describe("disconnectedCallback", () => {
    it("destroys the scene on disconnect", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      host.appendChild(el);
      expect(el.getScene()).not.toBeNull();
      host.removeChild(el);
      expect(el.getScene()).toBeNull();
    });
  });

  describe("attribute parsing", () => {
    it("parses perspective as a number", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      el.setAttribute("perspective", "2000");
      host.appendChild(el);
      // Perspective lives on the .polycss-camera wrapper, not on .polycss-scene.
      const cameraEl = el.querySelector(".polycss-camera") as HTMLElement;
      expect(cameraEl.style.perspective).toBe("2000px");
    });

    it("parses perspective=false as the orthographic-stand-in finite perspective", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      el.setAttribute("perspective", "false");
      host.appendChild(el);
      // Perspective lives on the .polycss-camera wrapper, not on .polycss-scene.
      const cameraEl = el.querySelector(".polycss-camera") as HTMLElement;
      expect(cameraEl.style.perspective).toBe("1000000px");
    });

    it("parses rot-x and rot-y as numbers", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      el.setAttribute("rot-x", "30");
      el.setAttribute("rot-y", "60");
      host.appendChild(el);
      const sceneEl = el.querySelector(".polycss-scene") as HTMLElement;
      const transform = sceneEl.style.transform;
      expect(transform).toContain("rotateX(30deg)");
      // rotY in our API maps to CSS rotate() (i.e. rotateZ) so the model
      // spins around its vertical world-Z axis, matching React's PolyCamera.
      expect(transform).toContain("rotate(60deg)");
    });

    it("parses zoom as a number", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      el.setAttribute("zoom", "1.5");
      host.appendChild(el);
      const sceneEl = el.querySelector(".polycss-scene") as HTMLElement;
      // User zoom (px per world unit) → CSS scale = zoom / DEFAULT_TILE.
      // 1.5 / 50 = 0.03.
      expect(sceneEl.style.transform).toContain("scale(0.03)");
    });

    it("ignores invalid perspective value and falls back to orthographic stand-in", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      el.setAttribute("perspective", "not-a-number");
      host.appendChild(el);
      // Perspective lives on the .polycss-camera wrapper, not on .polycss-scene.
      // Invalid perspective → implicit orthographic camera → 1000000px stand-in
      const cameraEl = el.querySelector(".polycss-camera") as HTMLElement;
      expect(cameraEl.style.perspective).toBe("1000000px");
    });

    it("parses directional + ambient light attributes independently", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      el.setAttribute("directional-direction", "1, 0, 0");
      el.setAttribute("directional-color", "#ff0000");
      el.setAttribute("directional-intensity", "1.5");
      el.setAttribute("ambient-color", "#222222");
      el.setAttribute("ambient-intensity", "0.3");
      host.appendChild(el);
      // No throw means parse succeeded.
      expect(el.getScene()).not.toBeNull();
    });

    it("ignores malformed directional-direction", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      el.setAttribute("directional-direction", "1, 0");
      host.appendChild(el);
      expect(el.getScene()).not.toBeNull();
    });

    it("parses auto-center as a boolean (presence)", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      el.setAttribute("auto-center", "");
      host.appendChild(el);
      expect(el.getScene()?.getOptions().autoCenter).toBe(true);
    });

    it("parses texture-leaf-sizing", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      el.setAttribute("texture-leaf-sizing", "local");
      host.appendChild(el);
      expect(el.getScene()?.getOptions().textureLeafSizing).toBe("local");
    });

    it("parses texture backend and projection", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      el.setAttribute("texture-backend", "image");
      el.setAttribute("texture-projection", "projective");
      host.appendChild(el);
      expect(el.getScene()?.getOptions().textureBackend).toBe("image");
      expect(el.getScene()?.getOptions().textureProjection).toBe("projective");
    });

  });

  describe("attributeChangedCallback", () => {
    it("re-applies options when an attribute changes", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      el.setAttribute("rot-x", "0");
      host.appendChild(el);
      const sceneEl = el.querySelector(".polycss-scene") as HTMLElement;
      const before = sceneEl.style.transform;
      el.setAttribute("rot-x", "90");
      expect(sceneEl.style.transform).not.toBe(before);
      expect(sceneEl.style.transform).toContain("rotateX(90deg)");
    });

    it("noop when oldValue === newValue", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      host.appendChild(el);
      // No throw on bogus same-same call
      expect(() =>
        el.attributeChangedCallback("rot-x", null, null),
      ).not.toThrow();
    });

    it("noop when scene is not yet initialized", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      // Not connected — no scene
      expect(() =>
        el.attributeChangedCallback("rot-x", "0", "10"),
      ).not.toThrow();
    });

    it("updates implicit camera perspective live and survives subsequent applyCamera calls", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      el.setAttribute("perspective", "800px");
      host.appendChild(el);

      const cameraEl = el.querySelector(".polycss-camera") as HTMLElement;
      expect(cameraEl.style.perspective).toBe("800px");

      el.setAttribute("perspective", "1600px");
      expect(cameraEl.style.perspective).toBe("1600px");
      expect(cameraEl.getAttribute("data-polycss-camera-perspective")).toBe("1600px");
      expect(el.getScene()!.camera.perspectiveStyle).toBe("1600px");

      // Subsequent camera moves must NOT snap perspective back to 800px.
      el.setAttribute("rot-x", "45");
      expect(cameraEl.style.perspective).toBe("1600px");
      expect(cameraEl.getAttribute("data-polycss-camera-perspective")).toBe("1600px");

      // Toggling to orthographic must also survive applyCamera().
      el.setAttribute("perspective", "false");
      el.getScene()!.applyCamera();
      expect(el.getScene()!.camera.type).toBe("orthographic");
      expect(cameraEl.style.perspective).toBe("1000000px");
      expect(cameraEl.getAttribute("data-polycss-camera-perspective")).toBe("none");
    });

    it("clears directionalLight when directional-direction attribute is removed", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      el.setAttribute("directional-direction", "1,1,1");
      host.appendChild(el);

      expect(el.getScene()!.getOptions().directionalLight).toBeDefined();
      el.removeAttribute("directional-direction");
      expect(el.getScene()!.getOptions().directionalLight).toBeUndefined();
    });

    it("preserves unrelated imperative setOptions when toggling another attribute", () => {
      const el = document.createElement("poly-scene") as PolySceneElement;
      host.appendChild(el);
      el.getScene()!.setOptions({ textureQuality: 0.5 });
      expect(el.getScene()!.getOptions().textureQuality).toBe(0.5);

      el.setAttribute("auto-center", "");
      expect(el.getScene()!.getOptions().autoCenter).toBe(true);
      expect(el.getScene()!.getOptions().textureQuality).toBe(0.5);
    });
  });
});
