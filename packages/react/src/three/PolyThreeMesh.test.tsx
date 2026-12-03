import { describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { boxPolygons } from "@layoutit/polycss-core";
import { Object3D, PerspectiveCamera } from "@layoutit/polycss-core/three";
import { PolyScene } from "../scene/PolyScene";
import { PolyThreeMesh } from "./PolyThreeMesh";
import { PolyThreePerspectiveCamera } from "./PolyThreePerspectiveCamera";

function renderToDiv(element: React.ReactElement) {
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => root.render(element));
  return { container, unmount: () => act(() => root.unmount()) };
}

describe("PolyThreeMesh & PolyThreePerspectiveCamera", () => {
  it("renders Three-authored polygons inside a PolyCSS scene", () => {
    const { container, unmount } = renderToDiv(
      <PolyThreePerspectiveCamera
        fov={50}
        aspect={1}
        near={0.2}
        far={500}
        zoom={1.5}
        polyZoom={20}
        perspective={900}
        position={[3, 2, 5]}
        up={[0, 1, 0]}
        lookAt={[0, 0, 0]}
        viewportHeight={420}
        className="custom-persp"
      >
        <PolyScene>
          <PolyThreeMesh
            polygons={boxPolygons({ size: 1, color: "#66aaff" })}
            position={[1, 2, 3]}
            rotation={[0, Math.PI / 4, 0]}
            scale={2}
            autoCenter
          />
        </PolyScene>
      </PolyThreePerspectiveCamera>,
    );

    expect(container.querySelector(".polycss-camera.custom-persp")).toBeTruthy();
    expect(container.querySelector(".polycss-scene")).toBeTruthy();
    expect(container.querySelector(".polycss-mesh")).toBeTruthy();
    unmount();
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

    const { container, unmount } = renderToDiv(
      <PolyThreePerspectiveCamera camera={externalCam} viewportHeight={400}>
        <PolyScene>
          <PolyThreeMesh
            object={externalObj}
            polygons={offsetPoly}
            scale={[1, 2, 1]}
            autoCenter
            mtl="test.mtl"
            meshResolution="lossless"
            parseOptions={{ baseUrl: "/" }}
          />
          <PolyThreeMesh polygons={[]} autoCenter />
        </PolyScene>
      </PolyThreePerspectiveCamera>,
    );

    const meshes = container.querySelectorAll(".polycss-mesh");
    expect(meshes.length).toBeGreaterThanOrEqual(1);
    expect(container.querySelectorAll("b, i, u, s").length).toBeGreaterThan(0);
    unmount();
  });

  it("measures perspective camera height via ResizeObserver when viewportHeight is omitted", () => {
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
      const { unmount } = renderToDiv(
        <PolyThreePerspectiveCamera position={[3, 2, 5]} lookAt={[0, 0, 0]} />,
      );
      expect(observe).toHaveBeenCalledTimes(1);
      act(() => {
        for (const cb of resizeCbs) cb();
      });
      unmount();
      expect(disconnect).toHaveBeenCalledTimes(1);
    } finally {
      if (origRO === undefined) vi.unstubAllGlobals();
      else vi.stubGlobal("ResizeObserver", origRO);
    }
  });
});
