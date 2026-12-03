import type { Vec3 } from "../types";

export interface BoxBounds3D {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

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

/** Unit vector; falls back to +Z for a zero-length input. */
export function unitVec3(v: readonly [number, number, number]): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-9) return [0, 0, 1];
  return [v[0] / len, v[1] / len, v[2] / len];
}

/** Transform a 3D point by a column-major 4x4 matrix. */
export function transformPointMat4(
  matrix: readonly number[],
  point: readonly [number, number, number],
): Vec3 {
  return [
    matrix[0]! * point[0] + matrix[4]! * point[1] + matrix[8]! * point[2] + matrix[12]!,
    matrix[1]! * point[0] + matrix[5]! * point[1] + matrix[9]! * point[2] + matrix[13]!,
    matrix[2]! * point[0] + matrix[6]! * point[1] + matrix[10]! * point[2] + matrix[14]!,
  ];
}

export function boundsOverlap3D(a: BoxBounds3D, b: BoxBounds3D, tolerance: number): boolean {
  return a.minX <= b.maxX + tolerance &&
    b.minX <= a.maxX + tolerance &&
    a.minY <= b.maxY + tolerance &&
    b.minY <= a.maxY + tolerance &&
    a.minZ <= b.maxZ + tolerance &&
    b.minZ <= a.maxZ + tolerance;
}
