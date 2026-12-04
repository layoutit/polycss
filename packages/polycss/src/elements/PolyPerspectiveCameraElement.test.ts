/**
 * Tests for <poly-perspective-camera>.
 *
 * Regression coverage: updating the `perspective` attribute at runtime must
 * NOT recreate the camera handle, because <poly-scene> captures the handle
 * by identity at mount time and would be orphaned by a swap — leaving every
 * later rot-x/rot-y/zoom/target update silently no-op'd. The fix mutates the
 * wrapper's CSS perspective in place instead.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PolyPerspectiveCameraElement } from "./PolyPerspectiveCameraElement";
import { PolySceneElement } from "./PolySceneElement";

beforeAll(() => {
  if (!customElements.get("poly-perspective-camera")) {
    customElements.define("poly-perspective-camera", PolyPerspectiveCameraElement);
  }
  if (!customElements.get("poly-scene")) {
    customElements.define("poly-scene", PolySceneElement);
  }
});

describe("<poly-perspective-camera>", () => {
  let host: HTMLElement;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    if (host.parentNode) host.parentNode.removeChild(host);
  });

  it("creates a camera handle on connect", () => {
    const el = document.createElement("poly-perspective-camera") as PolyPerspectiveCameraElement;
    host.appendChild(el);
    expect(el.getCamera()).not.toBeNull();
  });

  it("preserves the same camera handle when `perspective` attribute changes", () => {
    const el = document.createElement("poly-perspective-camera") as PolyPerspectiveCameraElement;
    el.setAttribute("perspective", "32000");
    host.appendChild(el);
    const handleBefore = el.getCamera();
    el.setAttribute("perspective", "2000");
    const handleAfter = el.getCamera();
    expect(handleAfter).toBe(handleBefore);
  });

  it("updates the descendant scene's single .polycss-camera CSS perspective when `perspective` changes", () => {
    const el = document.createElement("poly-perspective-camera") as PolyPerspectiveCameraElement;
    el.setAttribute("perspective", "32000");
    const sceneEl = document.createElement("poly-scene");
    el.appendChild(sceneEl);
    host.appendChild(el);
    const wrappers = el.querySelectorAll(".polycss-camera");
    expect(wrappers.length).toBe(1);
    const wrapper = wrappers[0] as HTMLElement;
    expect(wrapper.style.perspective).toBe("32000px");
    el.setAttribute("perspective", "2000");
    expect(wrapper.style.perspective).toBe("2000px");
    expect(el.getCamera()!.perspectiveStyle).toBe("2000px");
  });

  it("forwards rot-x updates to the live camera handle", () => {
    const el = document.createElement("poly-perspective-camera") as PolyPerspectiveCameraElement;
    el.setAttribute("rot-x", "65");
    host.appendChild(el);
    const handle = el.getCamera()!;
    el.setAttribute("rot-x", "90");
    expect(handle.state.rotX).toBe(90);
  });

  it("forwards rot-x updates even after a `perspective` change", () => {
    const el = document.createElement("poly-perspective-camera") as PolyPerspectiveCameraElement;
    el.setAttribute("rot-x", "65");
    host.appendChild(el);
    const handle = el.getCamera()!;
    el.setAttribute("perspective", "2000");
    el.setAttribute("rot-x", "90");
    expect(handle.state.rotX).toBe(90);
    expect(handle.perspectiveStyle).toBe("2000px");
  });

  it("keeps live perspective across descendant <poly-scene> applyCamera calls", () => {
    host.innerHTML = `
      <poly-perspective-camera perspective="800">
        <poly-scene></poly-scene>
      </poly-perspective-camera>
    `;
    const camEl = host.querySelector("poly-perspective-camera") as PolyPerspectiveCameraElement;
    const sceneEl = host.querySelector("poly-scene") as unknown as {
      getScene: () => { camera: { type: string; perspectiveStyle: string }; applyCamera: () => void } | null;
      querySelector: (s: string) => HTMLElement | null;
    };
    const scene = sceneEl.getScene()!;
    expect(scene.camera.type).toBe("perspective");
    expect(scene.camera.perspectiveStyle).toBe("800px");

    camEl.setAttribute("perspective", "1600");
    camEl.setAttribute("rot-x", "45");
    scene.applyCamera();

    expect(scene.camera.perspectiveStyle).toBe("1600px");
    const sceneCameraDiv = sceneEl.querySelector(":scope > .polycss-camera");
    expect(sceneCameraDiv?.style.perspective).toBe("1600px");
    expect(sceneCameraDiv?.getAttribute("data-polycss-camera-perspective")).toBe("1600px");
  });
});
