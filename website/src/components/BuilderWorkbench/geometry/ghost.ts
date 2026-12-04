/**
 * Solid cuboid wireframe helper for selected-shape highlighting in `/builder`.
 *
 * Builds the 12 edge sticks of the bbox directly in WORLD coordinates so the
 * resulting `<PolyMesh>` needs no `position` / `scale` wrapper transform.
 */

import type { Polygon } from "@layoutit/polycss-react";

export interface Bbox {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface GhostWorldRect {
  /** Center of the bbox footprint on the floor. */
  worldX: number;
  worldY: number;
  /** Half-extents on each axis, in WORLD units. */
  hx: number;
  hy: number;
  /** Total height of the bbox in WORLD units. Bottom sits at baseZ. */
  height: number;
  /** Base elevation in world units. Default 0. */
  baseZ?: number;
}

/** Solid cyan wireframe edge color. Never set CSS `opacity` on the ghost
 *  wrapper because it would flatten the 3D context. */
const GHOST_COLOR = "#00d9ff";

/** Edge half-thickness in world units (~3 CSS px at BASE_TILE=50). */
const EDGE_HALF = 0.06;

/** Build the 6 axis-aligned face quads of a cuboid with CCW-from-outside
 *  winding so every face's matrix3d determinant stays positive. */
function cuboidFaces(
  x0: number, x1: number,
  y0: number, y1: number,
  z0: number, z1: number,
  color: string,
): Polygon[] {
  const c0: [number, number, number] = [x0, y0, z0];
  const c1: [number, number, number] = [x1, y0, z0];
  const c2: [number, number, number] = [x1, y1, z0];
  const c3: [number, number, number] = [x0, y1, z0];
  const c4: [number, number, number] = [x0, y0, z1];
  const c5: [number, number, number] = [x1, y0, z1];
  const c6: [number, number, number] = [x1, y1, z1];
  const c7: [number, number, number] = [x0, y1, z1];
  return [
    { vertices: [c0, c1, c2, c3], color }, // -Z
    { vertices: [c4, c5, c6, c7], color }, // +Z
    { vertices: [c0, c1, c5, c4], color }, // -Y
    { vertices: [c1, c2, c6, c5], color }, // +X
    { vertices: [c2, c3, c7, c6], color }, // +Y
    { vertices: [c3, c0, c4, c7], color }, // -X
  ];
}

/** Build one continuous cuboid stick for each bbox edge for selected-shape
 *  highlighting. */
export function buildSolidWireframePolygons(
  rect: GhostWorldRect,
  color: string = GHOST_COLOR,
  edgeHalf: number = EDGE_HALF,
): Polygon[] {
  const { worldX, worldY, hx, hy, height } = rect;
  const x0 = worldX - hx;
  const x1 = worldX + hx;
  const y0 = worldY - hy;
  const y1 = worldY + hy;
  const z0 = rect.baseZ ?? 0;
  const z1 = z0 + height;
  const t = edgeHalf;
  const polys: Polygon[] = [];

  for (const y of [y0, y1]) {
    for (const z of [z0, z1]) {
      polys.push(...cuboidFaces(x0, x1, y - t, y + t, z - t, z + t, color));
    }
  }
  for (const x of [x0, x1]) {
    for (const z of [z0, z1]) {
      polys.push(...cuboidFaces(x - t, x + t, y0, y1, z - t, z + t, color));
    }
  }
  for (const x of [x0, x1]) {
    for (const y of [y0, y1]) {
      polys.push(...cuboidFaces(x - t, x + t, y - t, y + t, z0, z1, color));
    }
  }

  return polys;
}
