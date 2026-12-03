import { describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick } from "vue";
import { boxPolygons } from "@layoutit/polycss-core";
import { Object3D, PerspectiveCamera } from "@layoutit/polycss-core/three";
import { PolyScene } from "../scene/PolyScene";
import { PolyThreeMesh } from "./PolyThreeMesh";
import { PolyThreePerspectiveCamera } from "./PolyThreePerspectiveCamera";

describe("PolyThreeMesh & PolyThreePerspectiveCamera", () => {
  it("renders Three-authored polygons inside a PolyCSS scene", () => {
    const container = document.createElement("div");
    const app = createApp({
      render() {
        return h(PolyThreePerspectiveCamera, {
          fov: 50,
          aspect: 1,
          near: 0.2,
          far: 500,
          zoom: 1.5,
          polyZoom: 20,
          perspective: 900,
          position: [3, 2, 5],
          up: [0, 1, 0],
          lookAt: [0, 0, 0],
          viewportHeight: 420,
          class: "custom-persp",
        }, {
          default: () => h(PolyScene, {}, {
            default: () => h(PolyThreeMesh, {
              polygons: boxPolygons({ size: 1, color: "#66aaff" }),
              position: [1, 2, 3],
              rotation: [0, Math.PI / 4, 0],
              scale: 2,
              autoCenter: true,
            }),
          }),
        });
      },
    });
    app.mount(container);

    expect(container.querySelector(".polycss-camera.custom-persp")).toBeTruthy();
    expect(container.querySelector(".polycss-scene")).toBeTruthy();
    expect(container.querySelector(".polycss-mesh")).toBeTruthy();
    app.unmount();
  });

  it("supports external Object3D, tuple scale, non-zero autoCenter recentering with textureTriangles, and empty polygons", () => {
    const externalObj = new Object3D();
    const externalCam = new PerspectiveCamera(45, 1.5, 0.1, 1000);
    externalCam.position.set(2, 3, 4);
    externalCam.lookAt(0, 0, 0);

    const offsetPoly = [
      {
        color: "#ff8800",
        vertices: [[10, 10, 10], [12, 10, 10], [12, 12, 10], [10, 12, 10]] as [number, number, number][],
        textureTriangles: [
          {
            vertices: [[10, 10, 10], [12, 10, 10], [12, 12, 10]] as [[number, number, number], [number, number, number], [number, number, number]],
            uvs: [[0, 0], [1, 0], [1, 1]] as [[number, number], [number, number], [number, number]],
          },
        ],
      },
    ];

    const container = document.createElement("div");
    const app = createApp({
      render() {
        return h(PolyThreePerspectiveCamera, { camera: externalCam, viewportHeight: 400 }, {
          default: () => h(PolyScene, {}, {
            default: () => [
              h(PolyThreeMesh, {
                object: externalObj,
                polygons: offsetPoly,
                scale: [1, 2, 1],
                autoCenter: true,
                mtl: "test.mtl",
                meshResolution: "lossless",
                parseOptions: { baseUrl: "/" },
              }),
              h(PolyThreeMesh, {
                polygons: [],
                autoCenter: true,
              }),
            ],
          }),
        });
      },
    });
    app.mount(container);

    const meshes = container.querySelectorAll(".polycss-mesh");
    expect(meshes.length).toBeGreaterThanOrEqual(1);
    expect(container.querySelectorAll("b, i, u, s").length).toBeGreaterThan(0);
    app.unmount();
  });

  it("measures perspective camera height via ResizeObserver when viewportHeight is omitted", async () => {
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
          return h(PolyThreePerspectiveCamera, { position: [3, 2, 5], lookAt: [0, 0, 0] });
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
      if (origRO === undefined) vi.unstubAllGlobals();
      else vi.stubGlobal("ResizeObserver", origRO);
    }
  });
});
