import type { Vec3 } from "../types";

export function crossVec(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
