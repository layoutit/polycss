/**
 * computeLightVisibility — for each polygon of a mesh, determines whether
 * direct light from a given direction physically reaches it (ray from the
 * polygon's centroid toward the light source is unblocked) or is occluded
 * by other geometry of the same mesh.
 *
 * This is the CPU equivalent of one shadow-map sample per polygon from the
 * light's POV. Used by the baked atlas pipeline so polygons in shadow get
 * lit with ambient-only color, matching Three.js's depth-pass occlusion.
 *
 * Algorithm: Möller-Trumbore ray-triangle intersection per candidate, with
 * a flat-array BVH for any-hit traversal. Cost: O(F log F) per mesh per
 * light direction. Cottage at ~240 polys: ~5-10 ms. Caller should cache by
 * (mesh geometry version, lightDir hash) and only recompute on change.
 */
import type { Polygon, Vec3 } from "../types";
import {
  BVH_PARALLEL_EPS as PARALLEL_EPS,
  buildBVH,
  rayHitsAnyInBVH,
} from "./bvh";

const RAY_ORIGIN_OFFSET = 1e-3;
const LIGHT_VISIBILITY_SAH_BUCKETS = 12;

interface PolyMeta {
  triFlat: Float64Array;
  centroid: Vec3;
  normal: Vec3;
  bcx: number; bcy: number; bcz: number; br2: number;
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
}

function precompute(p: Polygon): PolyMeta | null {
  const verts = p.vertices;
  if (!verts || verts.length < 3) return null;
  let cx = 0, cy = 0, cz = 0;
  for (const [x, y, z] of verts) { cx += x; cy += y; cz += z; }
  const inv = 1 / verts.length;
  cx *= inv; cy *= inv; cz *= inv;
  const v0 = verts[0], v1 = verts[1], v2 = verts[2];
  const e1x = v1[0] - v0[0], e1y = v1[1] - v0[1], e1z = v1[2] - v0[2];
  const e2x = v2[0] - v0[0], e2y = v2[1] - v0[1], e2z = v2[2] - v0[2];
  let nx = e1y * e2z - e1z * e2y;
  let ny = e1z * e2x - e1x * e2z;
  let nz = e1x * e2y - e1y * e2x;
  const nLen = Math.hypot(nx, ny, nz);
  if (nLen < PARALLEL_EPS) return null;
  nx /= nLen; ny /= nLen; nz /= nLen;
  const nTri = verts.length - 2;
  const triFlat = new Float64Array(nTri * 9);
  let ti = 0;
  for (let i = 1; i < verts.length - 1; i++) {
    const a = verts[0], b = verts[i], c = verts[i + 1];
    triFlat[ti++] = a[0]; triFlat[ti++] = a[1]; triFlat[ti++] = a[2];
    triFlat[ti++] = b[0]; triFlat[ti++] = b[1]; triFlat[ti++] = b[2];
    triFlat[ti++] = c[0]; triFlat[ti++] = c[1]; triFlat[ti++] = c[2];
  }
  let br2 = 0;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const [x, y, z] of verts) {
    const ddx = x - cx, ddy = y - cy, ddz = z - cz;
    const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
    if (d2 > br2) br2 = d2;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return {
    centroid: [cx, cy, cz], normal: [nx, ny, nz],
    triFlat, bcx: cx, bcy: cy, bcz: cz, br2,
    minX, minY, minZ, maxX, maxY, maxZ,
  };
}

/**
 * Returns a Set of polygon indices that are OCCLUDED from the light
 * (a ray from the polygon's centroid in the +lightDir direction hits
 * another polygon of the same mesh before escaping to infinity).
 *
 * `lightDir` is the direction TO the light source (matching the
 * convention used by `shadePolygon`'s caller — points from the
 * surface toward the light).
 *
 * Caller should cache by mesh-geometry version + lightDir hash;
 * recompute only when either changes.
 */
export function computeLightVisibility(
  polygons: readonly Polygon[],
  lightDir: Vec3,
  skipIndices?: ReadonlySet<number>,
): Set<number> {
  const occluded = new Set<number>();
  if (polygons.length < 2) return occluded;
  const lLen = Math.hypot(lightDir[0], lightDir[1], lightDir[2]);
  if (lLen < PARALLEL_EPS) return occluded;
  const lx = lightDir[0] / lLen, ly = lightDir[1] / lLen, lz = lightDir[2] / lLen;
  const meta: Array<PolyMeta | null> = polygons.map(precompute);
  // skipIndices: caller-supplied set of polygon indices to exclude from BOTH
  // being raytraced AND from being raytrace candidates. Used to drop
  // overlapping/duplicate polygons (e.g. back-to-back inner/outer wall
  // pairs on imported OBJ meshes) that would otherwise self-occlude and
  // false-positive a fully-lit outer face as shadowed.
  if (skipIndices && skipIndices.size > 0) {
    for (const i of skipIndices) meta[i] = null;
  }
  const bvh = buildBVH(meta, LIGHT_VISIBILITY_SAH_BUCKETS);
  const stack = new Int32Array(Math.max(64, bvh.nodeCount));
  for (let i = 0; i < polygons.length; i++) {
    const p = meta[i];
    if (!p) continue;
    // Push origin slightly along the OUTWARD NORMAL so the ray doesn't
    // immediately self-hit the polygon's own plane (Möller-Trumbore is
    // sensitive to t close to 0). The offset is in mesh units; geometry
    // at parser scale typically spans ~1-10 units, so 1e-3 = 0.001 units
    // is safely sub-feature-size.
    const ox = p.centroid[0] + p.normal[0] * RAY_ORIGIN_OFFSET;
    const oy = p.centroid[1] + p.normal[1] * RAY_ORIGIN_OFFSET;
    const oz = p.centroid[2] + p.normal[2] * RAY_ORIGIN_OFFSET;
    // Back-facing-to-light polys can never be lit (n·L <= 0). Don't
    // call them occluded — that's a different concept handled by the
    // standard Lambert formula. Mark them as "no direct light" via
    // the front-face dot test outside; here we only care about
    // front-facing polys that are blocked by other geometry.
    const ndotL = p.normal[0] * lx + p.normal[1] * ly + p.normal[2] * lz;
    if (ndotL <= 0) continue;
    if (rayHitsAnyInBVH(ox, oy, oz, lx, ly, lz, i, bvh, stack)) {
      occluded.add(i);
    }
  }
  return occluded;
}
