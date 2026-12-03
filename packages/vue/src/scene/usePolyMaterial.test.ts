import { describe, expect, it } from "vitest";
import { ref } from "vue";
import { usePolyMaterial } from "./usePolyMaterial";

describe("usePolyMaterial", () => {
  it("returns a computed material from a plain options object", () => {
    const material = usePolyMaterial({
      texture: "https://example.com/wood.png",
      key: "wood-v1",
    });
    expect(material.value).toEqual({
      texture: "https://example.com/wood.png",
      key: "wood-v1",
    });
    // Stable computed identity when accessed repeatedly without changes.
    expect(material.value).toBe(material.value);
  });

  it("tracks reactive texture and key updates when given a getter", () => {
    const url = ref("https://example.com/a.png");
    const matKey = ref<string | undefined>("v1");
    const material = usePolyMaterial(() => ({
      texture: url.value,
      key: matKey.value,
    }));

    const first = material.value;
    expect(first).toEqual({ texture: "https://example.com/a.png", key: "v1" });
    expect(material.value).toBe(first);

    url.value = "https://example.com/b.png";
    const second = material.value;
    expect(second).not.toBe(first);
    expect(second).toEqual({ texture: "https://example.com/b.png", key: "v1" });

    matKey.value = "v2";
    const third = material.value;
    expect(third).not.toBe(second);
    expect(third).toEqual({ texture: "https://example.com/b.png", key: "v2" });
  });
});
