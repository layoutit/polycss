import { describe, expect, it } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { PolyCamera } from "../camera/PolyCamera";
import { PolyScene } from "./PolyScene";
import { PolyGround } from "./PolyGround";

describe("PolyGround", () => {
  it("mounts a default ground quad inside a PolyScene", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() =>
      root.render(
        <PolyCamera rotX={60} rotY={30} zoom={10}>
          <PolyScene>
            <PolyGround />
          </PolyScene>
        </PolyCamera>,
      ),
    );
    const ground = container.querySelector(".polycss-ground");
    expect(ground).toBeTruthy();
    expect(ground?.querySelectorAll("b, i, u, s").length).toBeGreaterThan(0);
    act(() => root.unmount());
  });

  it("applies custom size, z, center, color, and className props", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() =>
      root.render(
        <PolyCamera rotX={60} rotY={30} zoom={10}>
          <PolyScene>
            <PolyGround size={12} z={-2} center={[1, -3]} color="#334455" className="custom-floor" />
          </PolyScene>
        </PolyCamera>,
      ),
    );
    const ground = container.querySelector(".polycss-ground.custom-floor");
    expect(ground).toBeTruthy();
    const leaves = ground?.querySelectorAll("b, i, u, s") ?? [];
    expect(leaves.length).toBeGreaterThan(0);
    expect(leaves[0].getAttribute("style")).toContain("matrix3d(");
    act(() => root.unmount());
  });
});
