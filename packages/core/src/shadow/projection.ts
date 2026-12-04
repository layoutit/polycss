// Pure-math helpers for CPU shadow projection.
//
// Renderers use these helpers to project caster outlines into SVG shadow paths.
import type { Vec3 } from "../types";

/** Minimum absolute value of the up-axis light component before the
 *  projection blows up (we divide by it). Matches the --clz clamp in
 *  the dynamic-mode applyDynamicLightVars helper so baked + dynamic
 *  behave identically when the light is near-horizontal. */
export const BAKED_SHADOW_MIN_UP = 0.01;

/**
 * 2D convex hull (Andrew's monotone chain, O(n log n)). Returns the
 * hull vertices in CCW order. Used to compute a receiver mesh's XY
 * footprint when subtracting it from the global ground shadow.
 */
export function convexHull2D(
  points: ReadonlyArray<readonly [number, number]>,
): Array<[number, number]> {
  const n = points.length;
  if (n <= 1) return points.map((p) => [p[0], p[1]]);
  const sorted = points.map((p) => [p[0], p[1]] as [number, number]);
  sorted.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (
    o: [number, number],
    a: [number, number],
    b: [number, number],
  ): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Array<[number, number]> = [];
  for (const p of sorted) {
    while (lower.length >= 2 &&
      cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Array<[number, number]> = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i]!;
    while (upper.length >= 2 &&
      cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * Signed area of a 2D polygon (positive for CCW vertex order, negative
 * for CW). Used by `ensureCcw2D` to normalize winding before concatenating
 * polygons into a compound SVG path under `fill-rule="nonzero"`: mixed
 * CCW/CW subpaths would cancel each other's winding in the overlap
 * region and paint an unintended hole.
 */
export function polygonSignedArea2D(
  vertices: ReadonlyArray<readonly [number, number]>,
): number {
  let a = 0;
  const n = vertices.length;
  for (let i = 0; i < n; i++) {
    const p = vertices[i]!;
    const q = vertices[(i + 1) % n]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/**
 * Returns the polygon's vertices in CCW order, reversing if necessary.
 * Operates on a copy — input is left unmodified.
 */
export function ensureCcw2D(
  vertices: ReadonlyArray<readonly [number, number]>,
): Array<[number, number]> {
  const copy = vertices.map((v) => [v[0], v[1]] as [number, number]);
  if (polygonSignedArea2D(copy) < 0) copy.reverse();
  return copy;
}

/**
 * Projects a single CSS-3D vertex onto the shadow ground plane, returning
 * the resulting 2D point in CSS coordinates. Evaluated on the CPU for a
 * fixed light + ground so many projected vertices can be merged into one
 * SVG shadow path.
 *
 * `cssVertex` is a 3D point that has already been through the world→CSS
 * axis swap and unit scale (so its components are dimensionless CSS-space
 * coordinates). `lightDir` follows the scene `--clx/--cly/--clz` convention.
 */
export function projectCssVertexToGround(
  cssVertex: Vec3,
  lightDir: Vec3,
  groundCssZ: number,
): [number, number] {
  const len = Math.hypot(lightDir[0], lightDir[1], lightDir[2]) || 1;
  const lx = lightDir[0] / len;
  const ly = lightDir[1] / len;
  const lzRaw = lightDir[2] / len;
  const lz =
    Math.sign(lzRaw || 1) * Math.max(Math.abs(lzRaw), BAKED_SHADOW_MIN_UP);
  const zDelta = cssVertex[2] - groundCssZ;
  return [
    cssVertex[0] - (lx / lz) * zDelta,
    cssVertex[1] - (ly / lz) * zDelta,
  ];
}
