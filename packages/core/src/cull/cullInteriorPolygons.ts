/**
 * cullInteriorPolygons — remove polygons that are fully enclosed by other
 * polygons of the same mesh and therefore never visible from any external
 * camera direction.
 *
 * Algorithm: for each polygon p,
 *   1. Sample K unit directions on the hemisphere above p's normal.
 *   2. Cast a ray from a point just above p's centroid in each direction.
 *   3. If at least one ray escapes without hitting any other polygon → p
 *      is potentially visible from some external camera → keep it.
 *   4. If every ray hits another polygon → p is fully surrounded → cull it.
 *
 * Acceleration: flat-array SAH-built binary BVH with slab-test AABB traversal.
 * All BVH data is stored in typed Float64Array / Int32Array for cache efficiency.
 * Ray traversal visits only the subtrees whose AABBs the ray intersects.
 *
 * Runs once at parse time inside `loadMesh`, before `mergePolygons`. Zero
 * runtime cost. Conservative by design — false negatives (failing to cull
 * a truly hidden poly) are safe; false positives would be a visual bug.
 */
import type { Polygon, Vec3 } from "../types";
import {
  BVH_PARALLEL_EPS as PARALLEL_EPS,
  buildBVH,
  rayHitsAnyInBVH,
  rayHitsPolygon,
} from "./bvh";

const DEFAULT_HEMISPHERE_SAMPLES = 8;
const RAY_ORIGIN_OFFSET = 1e-3;
const OPEN_TOPOLOGY_MIN_POLYGONS = 100;
const OPEN_TOPOLOGY_MIN_BOUNDARY_EDGES = 128;
const OPEN_TOPOLOGY_BOUNDARY_RATIO = 0.2;

interface PolyMeta {
  centroid: Vec3;
  normal: Vec3;
  vertices: Vec3[];
  /** Flat triangle data: [ax,ay,az, bx,by,bz, cx,cy,cz, ...] per triangle */
  triFlat: Float64Array;
  /** Bounding sphere center + radius² */
  bcx: number; bcy: number; bcz: number; br2: number;
  /** Tangent basis for hemisphere sample rotation. */
  ux: number; uy: number; uz: number;
  vx: number; vy: number; vz: number;
  /** AABB */
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
}

const ORIGIN_INSET = 0.08;

function edgeKey(a: Vec3, b: Vec3): string {
  const ak = `${a[0]},${a[1]},${a[2]}`;
  const bk = `${b[0]},${b[1]},${b[2]}`;
  return ak < bk ? `${ak}|${bk}` : `${bk}|${ak}`;
}

function hasLargeOpenTopology(polygons: Polygon[]): boolean {
  if (polygons.length < OPEN_TOPOLOGY_MIN_POLYGONS) return false;

  const edges = new Map<string, number>();
  for (const polygon of polygons) {
    const vertices = polygon.vertices;
    for (let i = 0; i < vertices.length; i++) {
      const key = edgeKey(vertices[i], vertices[(i + 1) % vertices.length]);
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }

  let boundaryEdges = 0;
  for (const count of edges.values()) {
    if (count === 1) boundaryEdges += 1;
  }
  return (
    boundaryEdges >= OPEN_TOPOLOGY_MIN_BOUNDARY_EDGES &&
    boundaryEdges / Math.max(1, edges.size) > OPEN_TOPOLOGY_BOUNDARY_RATIO
  );
}

function tangentBasis(nx: number, ny: number, nz: number): {
  ux: number; uy: number; uz: number;
  vx: number; vy: number; vz: number;
} {
  const ax = Math.abs(nx) > 0.9 ? 0 : 1;
  const ay = Math.abs(nx) > 0.9 ? 1 : 0;
  let ux = ay * nz;
  let uy = -ax * nz;
  let uz = ax * ny - ay * nx;
  const uLen = Math.hypot(ux, uy, uz);
  ux /= uLen; uy /= uLen; uz /= uLen;
  return {
    ux, uy, uz,
    vx: ny * uz - nz * uy,
    vy: nz * ux - nx * uz,
    vz: nx * uy - ny * ux,
  };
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
  const { ux, uy, uz, vx, vy, vz } = tangentBasis(nx, ny, nz);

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
    centroid: [cx, cy, cz],
    normal: [nx, ny, nz],
    vertices: verts,
    triFlat,
    bcx: cx, bcy: cy, bcz: cz, br2,
    ux, uy, uz, vx, vy, vz,
    minX, minY, minZ, maxX, maxY, maxZ,
  };
}

/**
 * Precompute K Fibonacci-spiral hemisphere samples as a flat Float64Array.
 * Layout: [lx0, ly0, lz0, lx1, ly1, lz1, ...]
 */
function hemisphereSamplesFlat(k: number): Float64Array {
  const cached = hemisphereSampleCache.get(k);
  if (cached) return cached;
  const phi = (1 + Math.sqrt(5)) / 2;
  const out = new Float64Array(k * 3);
  for (let i = 0; i < k; i++) {
    const z = (i + 0.5) / k;
    const r = Math.sqrt(Math.max(0, 1 - z * z));
    const theta = 2 * Math.PI * (i / phi);
    out[i * 3]     = r * Math.cos(theta);
    out[i * 3 + 1] = r * Math.sin(theta);
    out[i * 3 + 2] = z;
  }
  hemisphereSampleCache.set(k, out);
  return out;
}

const hemisphereSampleCache = new Map<number, Float64Array>();

export interface CullInteriorOptions {
  /** Hemisphere ray samples per polygon. Higher = fewer false positives, slower. Default 8. */
  samples?: number;
  /** Bypass the "large open topology" safety bail-out. By default a mesh
   *  with >20% boundary edges is treated as open (terrain, partial geometry)
   *  and culling is skipped to avoid false-positive removals on exposed faces.
   *  Buildings imported from OBJ commonly have windows/doors that push the
   *  boundary ratio above the threshold while STILL having clearly enclosed
   *  interior walls that should be culled — set this when the caller has
   *  another signal (e.g. mesh is known to be a building / room) that
   *  interior culling is desired. Default false. */
  force?: boolean;
  /** Fraction of sample directions that must find at least one escaping
   *  origin for the polygon to count as visible. Default `1 / samples`
   *  (the original "any escape keeps" behaviour). Raise to ~0.5 to
   *  classify polygons as interior when MOST hemisphere directions are
   *  blocked — catches interior panels of building meshes (the cottage's
   *  porch trim, back-of-wall door frames) that have a sliver of clear
   *  sky through windows/openings but are otherwise enclosed. */
  minEscapeRatio?: number;
}

export function cullInteriorPolygons(
  polygons: Polygon[],
  options?: CullInteriorOptions,
): Polygon[] {
  const k = options?.samples ?? DEFAULT_HEMISPHERE_SAMPLES;
  if (polygons.length < 4 || k < 1) return polygons;
  if (!options?.force && hasLargeOpenTopology(polygons)) return polygons;
  // Default keeps original any-escape behaviour. Threshold semantics:
  // need at least `minEscapingSamples` of `k` sample directions to have
  // at least one escaping origin. `minEscapeRatio: 0.5` means ≥4 of 8
  // directions must escape — drops polys that only escape through a
  // narrow slot.
  const minEscapingSamples = Math.max(1, Math.ceil(k * (options?.minEscapeRatio ?? (1 / k))));

  const meta: Array<PolyMeta | null> = polygons.map(precompute);
  const samplesFlat = hemisphereSamplesFlat(k);
  const kept: Polygon[] = [];
  const bvh = buildBVH(meta);
  // BVH traversal stack — depth bounded by log2(N). Pre-allocate generously.
  const stack = new Int32Array(Math.max(64, bvh.nodeCount));

  // Reusable fixed-size origins buffer (1 centroid + maxVerts vertices + maxVerts edge-mids).
  // Polygons from parsed OBJ rarely exceed 8 vertices; 64 origins is a safe upper bound.
  const MAX_ORIGINS = 64 * 3;
  const origBuf = new Float64Array(MAX_ORIGINS);

  for (let i = 0; i < polygons.length; i++) {
    const p = meta[i];
    if (!p) { kept.push(polygons[i]); continue; }

    const nx = p.normal[0], ny = p.normal[1], nz = p.normal[2];
    const offX = RAY_ORIGIN_OFFSET * nx;
    const offY = RAY_ORIGIN_OFFSET * ny;
    const offZ = RAY_ORIGIN_OFFSET * nz;

    // Step 1 — cheap pre-test: cast a single ray along +normal.
    {
      const ox1 = p.centroid[0] + offX;
      const oy1 = p.centroid[1] + offY;
      const oz1 = p.centroid[2] + offZ;
      if (!rayHitsAnyInBVH(ox1, oy1, oz1, nx, ny, nz, i, bvh, stack)) {
        kept.push(polygons[i]); continue;
      }
    }

    // Step 2 — multi-origin K-sample hemisphere test.
    const { ux, uy, uz, vx, vy, vz } = p;
    const cx0 = p.centroid[0], cy0 = p.centroid[1], cz0 = p.centroid[2];
    const verts = p.vertices;
    const vCount = verts.length;

    // Build origins into origBuf (flat: ox,oy,oz, ...).
    let oCnt = 0;
    // 1× centroid.
    origBuf[oCnt++] = cx0 + offX;
    origBuf[oCnt++] = cy0 + offY;
    origBuf[oCnt++] = cz0 + offZ;
    // N× vertex insets.
    for (let vi = 0; vi < vCount; vi++) {
      const v = verts[vi];
      origBuf[oCnt++] = v[0] + (cx0 - v[0]) * ORIGIN_INSET + offX;
      origBuf[oCnt++] = v[1] + (cy0 - v[1]) * ORIGIN_INSET + offY;
      origBuf[oCnt++] = v[2] + (cz0 - v[2]) * ORIGIN_INSET + offZ;
    }
    // N× edge-midpoint insets.
    for (let vi = 0; vi < vCount; vi++) {
      const a = verts[vi];
      const b = verts[(vi + 1) % vCount];
      const mx = (a[0] + b[0]) * 0.5;
      const my = (a[1] + b[1]) * 0.5;
      const mz = (a[2] + b[2]) * 0.5;
      origBuf[oCnt++] = mx + (cx0 - mx) * ORIGIN_INSET + offX;
      origBuf[oCnt++] = my + (cy0 - my) * ORIGIN_INSET + offY;
      origBuf[oCnt++] = mz + (cz0 - mz) * ORIGIN_INSET + offZ;
    }

    // Default path (minEscapingSamples=1) keeps the original any-escape
    // fast path bit-identical: first escaping (sample, origin) pair
    // breaks both loops and the polygon is kept. Required for stability
    // of downstream tests that pin polygon counts on specific fixtures.
    // The threshold branch (minEscapingSamples > 1) is only used by the
    // light-visibility / interior building helpers that opted into
    // {force, minEscapeRatio}.
    if (minEscapingSamples <= 1) {
      let escaped = false;
      outer: for (let si = 0; si < samplesFlat.length; si += 3) {
        const lx = samplesFlat[si], ly = samplesFlat[si + 1], lz = samplesFlat[si + 2];
        const rdx = lx * ux + ly * vx + lz * nx;
        const rdy = lx * uy + ly * vy + lz * ny;
        const rdz = lx * uz + ly * vz + lz * nz;
        for (let oi = 0; oi < oCnt; oi += 3) {
          const rox = origBuf[oi], roy = origBuf[oi + 1], roz = origBuf[oi + 2];
          if (!rayHitsAnyInBVH(rox, roy, roz, rdx, rdy, rdz, i, bvh, stack)) {
            escaped = true;
            break outer;
          }
        }
      }
      if (escaped) kept.push(polygons[i]);
    } else {
      let escapingSamples = 0;
      for (let si = 0; si < samplesFlat.length; si += 3) {
        const lx = samplesFlat[si], ly = samplesFlat[si + 1], lz = samplesFlat[si + 2];
        const rdx = lx * ux + ly * vx + lz * nx;
        const rdy = lx * uy + ly * vy + lz * ny;
        const rdz = lx * uz + ly * vz + lz * nz;
        for (let oi = 0; oi < oCnt; oi += 3) {
          const rox = origBuf[oi], roy = origBuf[oi + 1], roz = origBuf[oi + 2];
          if (!rayHitsAnyInBVH(rox, roy, roz, rdx, rdy, rdz, i, bvh, stack)) {
            escapingSamples++;
            break;
          }
        }
      }
      if (escapingSamples >= minEscapingSamples) kept.push(polygons[i]);
    }
  }

  return kept;
}
