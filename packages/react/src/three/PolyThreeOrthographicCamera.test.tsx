import { describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { boxPolygons } from "@layoutit/polycss-core";
import { OrthographicCamera } from "@layoutit/polycss-core/three";
import { PolyScene } from "../scene/PolyScene";
import { PolyThreeMesh } from "./PolyThreeMesh";
import { PolyThreeOrthographicCamera } from "./PolyThreeOrthographicCamera";

describe("PolyThreeOrthographicCamera", () => {
  it("mounts an orthographic camera wrapper with Three frustum props and child scene", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() =>
      root.render(
        <PolyThreeOrthographicCamera
          left={-4}
          right={4}
          top={3}
          bottom={-3}
          near={0.5}
          far={500}
          zoom={2}
          polyZoom={18}
          viewportHeight={360}
          position={[4, 5, 6]}
          up={[0, 1, 0]}
          lookAt={[0, 0, 0]}
          className="custom-ortho"
        >
          <PolyScene>
            <PolyThreeMesh polygons={boxPolygons({ size: 1, color: "#66aaff" })} />
          </PolyScene>
        </PolyThreeOrthographicCamera>,
      ),
    );

    const camEl = container.querySelector(".polycss-camera") as HTMLElement | null;
    expect(camEl).toBeTruthy();
    expect(camEl?.classList.contains("custom-ortho")).toBe(true);
    expect(camEl?.getAttribute("data-polycss-camera-projection")).toBe("orthographic");
    expect(camEl?.getAttribute("data-polycss-camera-perspective")).toBe("none");
    expect(camEl?.getAttribute("data-polycss-camera-applied-perspective")).toBe("1000000px");
    expect(camEl?.style.perspective).toBe("1000000px");
    expect(container.querySelector(".polycss-scene")).toBeTruthy();
    expect(container.querySelector(".polycss-mesh")).toBeTruthy();
    act(() => root.unmount());
  });

  it("supports an external OrthographicCamera instance", () => {
    const external = new OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
    external.position.set(2, 3, 4);
    external.lookAt(0, 0, 0);

    const container = document.createElement("div");
    const root = createRoot(container);
    act(() =>
      root.render(<PolyThreeOrthographicCamera camera={external} viewportHeight={400} />),
    );
    expect(container.querySelector(".polycss-camera")?.getAttribute("data-polycss-camera-projection")).toBe(
      "orthographic",
    );
    act(() => root.unmount());
  });

  it("measures container height via ResizeObserver when viewportHeight is omitted and disconnects on unmount", () => {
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
      const root = createRoot(container);
      act(() =>
        root.render(<PolyThreeOrthographicCamera position={[3, 3, 3]} lookAt={[0, 0, 0]} />),
      );
      expect(observe).toHaveBeenCalledTimes(1);
      act(() => {
        for (const cb of resizeCbs) cb();
      });
      act(() => root.unmount());
      expect(disconnect).toHaveBeenCalledTimes(1);
    } finally {
      if (origRO === undefined) vi.unstubAllGlobals();
      else vi.stubGlobal("ResizeObserver", origRO);
    }
  });

  it("falls back cleanly when ResizeObserver is unavailable", () => {
    const origRO = globalThis.ResizeObserver;
    vi.stubGlobal("ResizeObserver", undefined);
    try {
      const container = document.createElement("div");
      const root = createRoot(container);
      act(() => root.render(<PolyThreeOrthographicCamera />));
      expect(container.querySelector(".polycss-camera")).toBeTruthy();
      act(() => root.unmount());
    } finally {
      if (origRO === undefined) vi.unstubAllGlobals();
      else vi.stubGlobal("ResizeObserver", origRO);
    }
  });
});
