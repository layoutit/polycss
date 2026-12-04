import { describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick } from "vue";
import { boxPolygons } from "@layoutit/polycss-core";
import { OrthographicCamera } from "@layoutit/polycss-core/three";
import { PolyScene } from "../scene/PolyScene";
import { PolyThreeMesh } from "./PolyThreeMesh";
import { PolyThreeOrthographicCamera } from "./PolyThreeOrthographicCamera";

describe("PolyThreeOrthographicCamera", () => {
  it("mounts an orthographic camera wrapper with Three frustum props and child scene", () => {
    const container = document.createElement("div");
    const app = createApp({
      render() {
        return h(
          PolyThreeOrthographicCamera,
          {
            left: -4,
            right: 4,
            top: 3,
            bottom: -3,
            near: 0.5,
            far: 500,
            zoom: 2,
            polyZoom: 18,
            viewportHeight: 360,
            position: [4, 5, 6],
            up: [0, 1, 0],
            lookAt: [0, 0, 0],
            class: "custom-ortho",
          },
          {
            default: () =>
              h(PolyScene, {}, {
                default: () =>
                  h(PolyThreeMesh, {
                    polygons: boxPolygons({ size: 1, color: "#66aaff" }),
                  }),
              }),
          },
        );
      },
    });
    app.mount(container);

    const camEl = container.querySelector(".polycss-camera") as HTMLElement | null;
    expect(camEl).toBeTruthy();
    expect(camEl?.classList.contains("custom-ortho")).toBe(true);
    expect(camEl?.getAttribute("data-polycss-camera-projection")).toBe("orthographic");
    expect(camEl?.getAttribute("data-polycss-camera-perspective")).toBe("none");
    expect(camEl?.getAttribute("data-polycss-camera-applied-perspective")).toBe("1000000px");
    expect(camEl?.style.perspective).toBe("1000000px");
    expect(container.querySelector(".polycss-scene")).toBeTruthy();
    expect(container.querySelector(".polycss-mesh")).toBeTruthy();
    app.unmount();
  });

  it("supports an external OrthographicCamera instance", () => {
    const external = new OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
    external.position.set(2, 3, 4);
    external.lookAt(0, 0, 0);

    const container = document.createElement("div");
    const app = createApp({
      render() {
        return h(PolyThreeOrthographicCamera, {
          camera: external,
          viewportHeight: 400,
        });
      },
    });
    app.mount(container);

    const camEl = container.querySelector(".polycss-camera");
    expect(camEl?.getAttribute("data-polycss-camera-projection")).toBe("orthographic");
    app.unmount();
  });

  it("measures container height via ResizeObserver when viewportHeight is omitted and disconnects on unmount", async () => {
    const observe = vi.fn();
    const disconnect = vi.fn();
    const resizeCbs: Array<() => void> = [];
    const origRO = globalThis.ResizeObserver;

    class MockResizeObserver {
      constructor(cb: () => void) {
        resizeCbs.push(cb);
      }
      observe = observe;
      disconnect = disconnect;
    }
    vi.stubGlobal("ResizeObserver", MockResizeObserver);

    try {
      const container = document.createElement("div");
      const app = createApp({
        render() {
          return h(PolyThreeOrthographicCamera, {
            position: [3, 3, 3],
            lookAt: [0, 0, 0],
          });
        },
      });
      app.mount(container);
      await nextTick();

      expect(observe).toHaveBeenCalledTimes(1);
      for (const cb of resizeCbs) cb();
      await nextTick();

      app.unmount();
      expect(disconnect).toHaveBeenCalledTimes(1);
    } finally {
      if (origRO === undefined) {
        vi.unstubAllGlobals();
      } else {
        vi.stubGlobal("ResizeObserver", origRO);
      }
    }
  });

  it("falls back cleanly when ResizeObserver is unavailable", async () => {
    const origRO = globalThis.ResizeObserver;
    vi.stubGlobal("ResizeObserver", undefined);
    try {
      const container = document.createElement("div");
      const app = createApp({
        render() {
          return h(PolyThreeOrthographicCamera, {});
        },
      });
      app.mount(container);
      await nextTick();
      expect(container.querySelector(".polycss-camera")).toBeTruthy();
      app.unmount();
    } finally {
      if (origRO === undefined) {
        vi.unstubAllGlobals();
      } else {
        vi.stubGlobal("ResizeObserver", origRO);
      }
    }
  });
});
