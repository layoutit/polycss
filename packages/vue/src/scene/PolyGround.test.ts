import { describe, expect, it } from "vitest";
import { createApp, h } from "vue";
import { PolyCamera } from "../camera/PolyCamera";
import { PolyScene } from "./PolyScene";
import { PolyGround } from "./PolyGround";

describe("PolyGround", () => {
  it("mounts a default ground quad inside a PolyScene", () => {
    const container = document.createElement("div");
    const app = createApp({
      render() {
        return h(PolyCamera, { rotX: 60, rotY: 30, zoom: 10 }, {
          default: () => h(PolyScene, {}, {
            default: () => h(PolyGround),
          }),
        });
      },
    });
    app.mount(container);

    const ground = container.querySelector(".polycss-ground");
    expect(ground).toBeTruthy();
    expect(ground?.querySelectorAll("b, i, u, s").length).toBeGreaterThan(0);
    app.unmount();
  });

  it("applies custom size, z, center, color, and class props", () => {
    const container = document.createElement("div");
    const app = createApp({
      render() {
        return h(PolyCamera, { rotX: 60, rotY: 30, zoom: 10 }, {
          default: () => h(PolyScene, {}, {
            default: () => h(PolyGround, {
              size: 12,
              z: -2,
              center: [1, -3],
              color: "#334455",
              class: "custom-floor",
            }),
          }),
        });
      },
    });
    app.mount(container);

    const ground = container.querySelector(".polycss-ground.custom-floor");
    expect(ground).toBeTruthy();
    const leaves = ground?.querySelectorAll("b, i, u, s") ?? [];
    expect(leaves.length).toBeGreaterThan(0);
    expect(leaves[0].getAttribute("style")).toContain("matrix3d(");
    app.unmount();
  });
});
