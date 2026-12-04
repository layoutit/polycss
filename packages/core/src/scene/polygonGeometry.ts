/**
 * Polygon geometry helpers — pure math operating on Polygon vertices.
 */
import type { Polygon, Vec3 } from "../types";

export interface PolygonFace {
  /** Vertices in CCW-from-outside order. Same as Polygon.vertices. */
  v: Vec3[];
  /** Original polygon's color, if any. */
  color?: string;
}

/**
 * Surface a polygon as a single face. The returned array always has length 1;
 * the indirection lets face-oriented consumers keep a common loop shape.
 *
 * Returns an empty array for degenerate polygons (< 3 vertices).
 */
export function polygonFaces(p: Polygon): PolygonFace[] {
  if (!p.vertices || p.vertices.length < 3) return [];
  return [{
    v: p.vertices.map((vert) => [vert[0], vert[1], vert[2]] as Vec3),
    color: p.color,
  }];
}
