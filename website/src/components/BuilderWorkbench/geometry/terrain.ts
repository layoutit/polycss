/**
 * Terrain geometry — vertex-based sparse heightmap for the /builder editor.
 *
 * Heightmap model:
 *   Keys are integer GRID VERTEX indices (i, j); each vertex sits at
 *   world position (i * cellSize, j * cellSize). The value is the
 *   vertex's elevation in WORLD units. Absent keys mean z = 0.
 *
 * Rendering model — **tilted quads, not boxes.**
 *   Each CELL is the square between vertices (i, j) ↔ (i+1, j+1).
 *   If ANY of those 4 corners is non-zero, the cell renders as a
 *   single tilted quad with the actual corner heights. Cells whose
 *   4 corners are all 0 don't render — the flat floor grid is
 *   visible in their place.
 *
 *   Because adjacent cells SHARE corners, raising a vertex
 *   automatically tilts the 4 cells touching it: the cell with the
 *   raised vertex as a corner becomes a ramp pulled toward that
 *   corner, and the cells on the other sides of the raised vertex
 *   form matching ramps. No box rendering, no z-fighting with the
 *   floor — the warp emerges from sharing vertex heights.
 */

/** Sparse heightmap: vertex (i, j) → elevation in world units. */
export type TerrainVertices = Map<string, number>;

export const vertexKey = (i: number, j: number): string => `${i},${j}`;

/** Project a world XY to the nearest VERTEX index. Used for tools —
 *  clicks snap to the closest grid intersection. */
export function worldToVertex(worldX: number, worldY: number, cellSize: number): [number, number] {
  return [Math.round(worldX / cellSize), Math.round(worldY / cellSize)];
}

/** Project a world XY to the CELL index that contains it. */
export function worldToCell(worldX: number, worldY: number, cellSize: number): [number, number] {
  return [Math.floor(worldX / cellSize), Math.floor(worldY / cellSize)];
}

/** Sample the heightmap at a continuous world (x, y) and return both
 *  the surface elevation z AND the slope gradients dz/dx, dz/dy at
 *  that point. The interpolation matches the rendered triangulation
 *  (cells split along the (p00 → p11) diagonal) so a placement queried
 *  via this function lands on the visible surface. */
export interface TerrainSample {
  z: number;
  slopeX: number;
  slopeY: number;
}

export function sampleTerrain(
  vertices: TerrainVertices,
  cellSize: number,
  worldX: number,
  worldY: number,
): TerrainSample {
  const ci = Math.floor(worldX / cellSize);
  const cj = Math.floor(worldY / cellSize);
  const u = (worldX - ci * cellSize) / cellSize;
  const v = (worldY - cj * cellSize) / cellSize;

  const z00 = vertices.get(vertexKey(ci,     cj)) ?? 0;
  const z10 = vertices.get(vertexKey(ci + 1, cj)) ?? 0;
  const z11 = vertices.get(vertexKey(ci + 1, cj + 1)) ?? 0;
  const z01 = vertices.get(vertexKey(ci,     cj + 1)) ?? 0;

  // Z matches the rendered tris: tri1 = p00, p10, p11 (u > v);
  // tri2 = p00, p11, p01 (u <= v). The two triangles share the diagonal
  // p00↔p11, so Z is continuous across it — only the slope is not.
  let z: number;
  if (u > v) {
    z = (1 - u) * z00 + (u - v) * z10 + v * z11;
  } else {
    z = (1 - v) * z00 + u * z11 + (v - u) * z01;
  }

  // Slope uses a single best-fit plane across all 4 corners of the
  // cell, not the per-triangle gradient. On a non-planar cell (e.g.
  // one corner raised) the two triangles have very different slopes,
  // and an object whose footprint straddles the diagonal can't match
  // both. The cell-average plane is the linear approximation that
  // minimises the maximum deviation across the whole face — and it
  // gives the placement a single stable orientation no matter which
  // side of the diagonal its centre lands on. Object's centre still
  // sits exactly on the visible ridge via the per-triangle Z above.
  const slopeX = ((z10 + z11) - (z00 + z01)) / (2 * cellSize);
  const slopeY = ((z01 + z11) - (z00 + z10)) / (2 * cellSize);

  return { z, slopeX, slopeY };
}

/** Convert slope gradients into a [rotX, rotY, 0] Euler triple (in
 *  degrees) that tilts a horizontal mesh so its local +Z aligns with
 *  the surface normal — i.e. `PolyMesh.rotation` values to pass.
 *
 *  Slot mapping accounts for the world↔CSS axis swap (`cssPoints`
 *  maps world (x,y,z) → CSS (y,x,z)). CSS `rotateX` preserves CSS-X
 *  = world-Y, so it tilts the world-X side up/down → it carries
 *  `slopeX`. CSS `rotateY` preserves CSS-Y = world-X, so it tilts
 *  the world-Y side → it carries `slopeY`. The negative sign on the
 *  rotY arm comes from CSS rotateY's left-handed direction in this
 *  axis convention: `rotateY(+α)` takes +CSS-X (= +world-Y) toward
 *  -CSS-Z (down), so to lift +world-Y for a positive slopeY we need
 *  the opposite sign. */
export function rotationForSlope(slopeX: number, slopeY: number): [number, number, number] {
  const rotX = (Math.atan(slopeX) * 180) / Math.PI;
  const rotY = (-Math.atan(slopeY) * 180) / Math.PI;
  return [rotX, rotY, 0];
}
