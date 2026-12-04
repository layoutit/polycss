import { describe, it, expect } from "vitest";
import { parseColor } from "./lighting";

describe("parseColor", () => {
  it("parses 6-digit hex", () => {
    const result = parseColor("#112233");
    expect(result).toEqual({ rgb: [17, 34, 51], alpha: 1 });
  });

  it("parses 3-digit hex", () => {
    const result = parseColor("#abc");
    expect(result).toEqual({ rgb: [170, 187, 204], alpha: 1 });
  });

  it("parses rgb()", () => {
    const result = parseColor("rgb(100, 200, 50)");
    expect(result).toEqual({ rgb: [100, 200, 50], alpha: 1 });
  });

  it("parses rgba()", () => {
    const result = parseColor("rgba(10, 20, 30, 0.5)");
    expect(result).toEqual({ rgb: [10, 20, 30], alpha: 0.5 });
  });

  it("returns null for empty string", () => {
    expect(parseColor("")).toBeNull();
  });

  it("returns null for unparseable strings", () => {
    expect(parseColor("notacolor12345")).toBeNull();
  });

  it("trims whitespace", () => {
    const result = parseColor("  #ff0000  ");
    expect(result?.rgb).toEqual([255, 0, 0]);
  });

  it("caches identical inputs", () => {
    const a = parseColor("#445566");
    const b = parseColor("#445566");
    expect(a).toBe(b);
  });
});
