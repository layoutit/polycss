/**
 * Shared flat-array SAH BVH and Möller–Trumbore ray-triangle intersection.
 *
 * Used by `cullInteriorPolygons` and `computeLightVisibility` for fast any-hit
 * ray occlusion queries.
 */

export const BVH_PARALLEL_EPS = 1e-9;
export const BVH_MIN_HIT_T = 1e-3;

const BVH_STRIDE = 9;
const BVH_LEAF_SIZE = 6;
const DEFAULT_SAH_BUCKETS = 8;

export interface BvhPolyMeta {
  /** Flat triangle data: [ax,ay,az, bx,by,bz, cx,cy,cz, ...] per triangle */
  triFlat: Float64Array;
  /** Bounding sphere center + radius² */
  bcx: number;
  bcy: number;
  bcz: number;
  br2: number;
  /** Axis-aligned bounding box */
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface BVH<TMeta extends BvhPolyMeta = BvhPolyMeta> {
  data: Float64Array;
  nodeCount: number;
  polyIndices: Int32Array;
  meta: Array<TMeta | null>;
}

/**
 * Möller–Trumbore ray-triangle intersection (flat array variant).
 * Returns true if the ray hits the triangle at t > BVH_MIN_HIT_T.
 */
export function rayTriFlat(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  tf: Float64Array,
  base: number,
): boolean {
  const ax = tf[base]!;
  const ay = tf[base + 1]!;
  const az = tf[base + 2]!;
  const e1x = tf[base + 3]! - ax;
  const e1y = tf[base + 4]! - ay;
  const e1z = tf[base + 5]! - az;
  const e2x = tf[base + 6]! - ax;
  const e2y = tf[base + 7]! - ay;
  const e2z = tf[base + 8]! - az;
  const hx = dy * e2z - dz * e2y;
  const hy = dz * e2x - dx * e2z;
  const hz = dx * e2y - dy * e2x;
  const det = e1x * hx + e1y * hy + e1z * hz;
  if (det > -BVH_PARALLEL_EPS && det < BVH_PARALLEL_EPS) return false;
  const invDet = 1 / det;
  const sx = ox - ax;
  const sy = oy - ay;
  const sz = oz - az;
  const u = invDet * (sx * hx + sy * hy + sz * hz);
  if (u < 0 || u > 1) return false;
  const qx = sy * e1z - sz * e1y;
  const qy = sz * e1x - sx * e1z;
  const qz = sx * e1y - sy * e1x;
  const v = invDet * (dx * qx + dy * qy + dz * qz);
  if (v < 0 || u + v > 1) return false;
  return invDet * (e2x * qx + e2y * qy + e2z * qz) > BVH_MIN_HIT_T;
}

/**
 * Test if ray hits any triangle in polygon `q`, using a bounding-sphere
 * pre-reject before triangle testing.
 */
export function rayHitsPolygon(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  q: BvhPolyMeta,
): boolean {
  const vx = q.bcx - ox;
  const vy = q.bcy - oy;
  const vz = q.bcz - oz;
  const proj = vx * dx + vy * dy + vz * dz;
  const perpX = vx - proj * dx;
  const perpY = vy - proj * dy;
  const perpZ = vz - proj * dz;
  if (perpX * perpX + perpY * perpY + perpZ * perpZ > q.br2) return false;
  const tf = q.triFlat;
  const n = tf.length;
  for (let b = 0; b < n; b += 9) {
    if (rayTriFlat(ox, oy, oz, dx, dy, dz, tf, b)) return true;
  }
  return false;
}

/** Half-surface-area of an AABB (factor 2 cancels in SAH ratios). */
function aabbSA(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): number {
  const dx = maxX - minX;
  const dy = maxY - minY;
  const dz = maxZ - minZ;
  return dx * dy + dy * dz + dz * dx;
}

/**
 * Build a flat-array SAH-bucketed binary BVH over polygon metadata.
 * Node layout (9 Float64 values per node):
 *   [0..5] AABB: minX minY minZ maxX maxY maxZ
 *   [6]    isLeaf: 1 = leaf, 0 = internal
 *   [7,8]  internal: leftIdx, rightIdx; leaf: start, end into polyIndices
 */
export function buildBVH<TMeta extends BvhPolyMeta>(
  meta: Array<TMeta | null>,
  sahBuckets = DEFAULT_SAH_BUCKETS,
): BVH<TMeta> {
  const valid: number[] = [];
  for (let i = 0; i < meta.length; i++) {
    if (meta[i]) valid.push(i);
  }
  const n = valid.length;
  const polyIndices = new Int32Array(n);
  for (let i = 0; i < n; i++) polyIndices[i] = valid[i]!;

  const centX = new Float64Array(n);
  const centY = new Float64Array(n);
  const centZ = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const m = meta[polyIndices[i]!]!;
    centX[i] = (m.minX + m.maxX) * 0.5;
    centY[i] = (m.minY + m.maxY) * 0.5;
    centZ[i] = (m.minZ + m.maxZ) * 0.5;
  }

  const maxNodes = 2 * Math.max(1, n) + 1;
  const data = new Float64Array(maxNodes * BVH_STRIDE);
  let nodeCount = 0;

  const bMinX = new Float64Array(sahBuckets);
  const bMinY = new Float64Array(sahBuckets);
  const bMinZ = new Float64Array(sahBuckets);
  const bMaxX = new Float64Array(sahBuckets);
  const bMaxY = new Float64Array(sahBuckets);
  const bMaxZ = new Float64Array(sahBuckets);
  const bCnt = new Int32Array(sahBuckets);
  const lSA = new Float64Array(sahBuckets - 1);
  const lCnt = new Int32Array(sahBuckets - 1);
  const rSA = new Float64Array(sahBuckets - 1);
  const rCnt = new Int32Array(sahBuckets - 1);

  function buildNode(start: number, end: number): number {
    const ni = nodeCount++;
    const base = ni * BVH_STRIDE;
    const count = end - start;

    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (let i = start; i < end; i++) {
      const m = meta[polyIndices[i]!]!;
      if (m.minX < minX) minX = m.minX;
      if (m.maxX > maxX) maxX = m.maxX;
      if (m.minY < minY) minY = m.minY;
      if (m.maxY > maxY) maxY = m.maxY;
      if (m.minZ < minZ) minZ = m.minZ;
      if (m.maxZ > maxZ) maxZ = m.maxZ;
    }
    data[base] = minX;
    data[base + 1] = minY;
    data[base + 2] = minZ;
    data[base + 3] = maxX;
    data[base + 4] = maxY;
    data[base + 5] = maxZ;

    if (count <= BVH_LEAF_SIZE) {
      data[base + 6] = 1;
      data[base + 7] = start;
      data[base + 8] = end;
      return ni;
    }

    let cxMin = Infinity;
    let cyMin = Infinity;
    let czMin = Infinity;
    let cxMax = -Infinity;
    let cyMax = -Infinity;
    let czMax = -Infinity;
    for (let i = start; i < end; i++) {
      if (centX[i]! < cxMin) cxMin = centX[i]!;
      if (centX[i]! > cxMax) cxMax = centX[i]!;
      if (centY[i]! < cyMin) cyMin = centY[i]!;
      if (centY[i]! > cyMax) cyMax = centY[i]!;
      if (centZ[i]! < czMin) czMin = centZ[i]!;
      if (centZ[i]! > czMax) czMax = centZ[i]!;
    }
    const extX = cxMax - cxMin;
    const extY = cyMax - cyMin;
    const extZ = czMax - czMin;

    if (extX === 0 && extY === 0 && extZ === 0) {
      data[base + 6] = 1;
      data[base + 7] = start;
      data[base + 8] = end;
      return ni;
    }

    const nodeSA = aabbSA(minX, minY, minZ, maxX, maxY, maxZ);
    const invSA = nodeSA > 0 ? 1 / nodeSA : 0;
    let bestCost = count + 1;
    let bestAxis = 0;
    let bestSplitVal = 0;

    for (let axis = 0; axis < 3; axis++) {
      const cMin = axis === 0 ? cxMin : axis === 1 ? cyMin : czMin;
      const ext = axis === 0 ? extX : axis === 1 ? extY : extZ;
      if (ext === 0) continue;
      const centArr = axis === 0 ? centX : axis === 1 ? centY : centZ;
      const scale = sahBuckets / ext;

      bMinX.fill(Infinity);
      bMinY.fill(Infinity);
      bMinZ.fill(Infinity);
      bMaxX.fill(-Infinity);
      bMaxY.fill(-Infinity);
      bMaxZ.fill(-Infinity);
      bCnt.fill(0);

      for (let i = start; i < end; i++) {
        let b = ((centArr[i]! - cMin) * scale) | 0;
        if (b >= sahBuckets) b = sahBuckets - 1;
        const m = meta[polyIndices[i]!]!;
        if (m.minX < bMinX[b]!) bMinX[b] = m.minX;
        if (m.maxX > bMaxX[b]!) bMaxX[b] = m.maxX;
        if (m.minY < bMinY[b]!) bMinY[b] = m.minY;
        if (m.maxY > bMaxY[b]!) bMaxY[b] = m.maxY;
        if (m.minZ < bMinZ[b]!) bMinZ[b] = m.minZ;
        if (m.maxZ > bMaxZ[b]!) bMaxZ[b] = m.maxZ;
        bCnt[b]!++;
      }

      let lx0 = Infinity;
      let ly0 = Infinity;
      let lz0 = Infinity;
      let lx1 = -Infinity;
      let ly1 = -Infinity;
      let lz1 = -Infinity;
      let lc = 0;
      for (let k = 0; k < sahBuckets - 1; k++) {
        if (bMinX[k]! < lx0) lx0 = bMinX[k]!;
        if (bMaxX[k]! > lx1) lx1 = bMaxX[k]!;
        if (bMinY[k]! < ly0) ly0 = bMinY[k]!;
        if (bMaxY[k]! > ly1) ly1 = bMaxY[k]!;
        if (bMinZ[k]! < lz0) lz0 = bMinZ[k]!;
        if (bMaxZ[k]! > lz1) lz1 = bMaxZ[k]!;
        lc += bCnt[k]!;
        lSA[k] = aabbSA(lx0, ly0, lz0, lx1, ly1, lz1);
        lCnt[k] = lc;
      }

      let rx0 = Infinity;
      let ry0 = Infinity;
      let rz0 = Infinity;
      let rx1 = -Infinity;
      let ry1 = -Infinity;
      let rz1 = -Infinity;
      let rc = 0;
      for (let k = sahBuckets - 2; k >= 0; k--) {
        const kb = k + 1;
        if (bMinX[kb]! < rx0) rx0 = bMinX[kb]!;
        if (bMaxX[kb]! > rx1) rx1 = bMaxX[kb]!;
        if (bMinY[kb]! < ry0) ry0 = bMinY[kb]!;
        if (bMaxY[kb]! > ry1) ry1 = bMaxY[kb]!;
        if (bMinZ[kb]! < rz0) rz0 = bMinZ[kb]!;
        if (bMaxZ[kb]! > rz1) rz1 = bMaxZ[kb]!;
        rc += bCnt[kb]!;
        rSA[k] = aabbSA(rx0, ry0, rz0, rx1, ry1, rz1);
        rCnt[k] = rc;
      }

      for (let k = 0; k < sahBuckets - 1; k++) {
        if (lCnt[k] === 0 || rCnt[k] === 0) continue;
        const cost = 0.125 + (lSA[k]! * lCnt[k]! + rSA[k]! * rCnt[k]!) * invSA;
        if (cost < bestCost) {
          bestCost = cost;
          bestAxis = axis;
          bestSplitVal = cMin + (k + 1) / scale;
        }
      }
    }

    const centArr2 = bestAxis === 0 ? centX : bestAxis === 1 ? centY : centZ;
    let lo = start;
    let hi = end - 1;
    while (lo <= hi) {
      if (centArr2[lo]! < bestSplitVal) {
        lo++;
      } else {
        const tmp = polyIndices[lo]!;
        polyIndices[lo] = polyIndices[hi]!;
        polyIndices[hi] = tmp;
        const t0 = centX[lo]!;
        centX[lo] = centX[hi]!;
        centX[hi] = t0;
        const t1 = centY[lo]!;
        centY[lo] = centY[hi]!;
        centY[hi] = t1;
        const t2 = centZ[lo]!;
        centZ[lo] = centZ[hi]!;
        centZ[hi] = t2;
        hi--;
      }
    }
    let mid = lo;
    if (mid === start || mid === end) mid = (start + end) >> 1;

    data[base + 6] = 0;
    const left = buildNode(start, mid);
    const right = buildNode(mid, end);
    data[ni * BVH_STRIDE + 7] = left;
    data[ni * BVH_STRIDE + 8] = right;

    return ni;
  }

  if (n > 0) buildNode(0, n);
  return { data, nodeCount, polyIndices, meta };
}

/**
 * Any-hit ray traversal over the BVH. Returns true immediately on first hit.
 */
export function rayHitsAnyInBVH<TMeta extends BvhPolyMeta>(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  selfIdx: number,
  bvh: BVH<TMeta>,
  stack: Int32Array,
): boolean {
  if (bvh.nodeCount === 0) return false;
  const { data, polyIndices, meta } = bvh;

  const invDx = dx !== 0 ? 1 / dx : dx >= 0 ? Infinity : -Infinity;
  const invDy = dy !== 0 ? 1 / dy : dy >= 0 ? Infinity : -Infinity;
  const invDz = dz !== 0 ? 1 / dz : dz >= 0 ? Infinity : -Infinity;

  let top = 0;
  stack[top++] = 0;

  while (top > 0) {
    const ni = stack[--top]!;
    const base = ni * BVH_STRIDE;

    const tx1 = (data[base]! - ox) * invDx;
    const tx2 = (data[base + 3]! - ox) * invDx;
    let tMin = tx1 < tx2 ? tx1 : tx2;
    let tMax = tx1 < tx2 ? tx2 : tx1;

    const ty1 = (data[base + 1]! - oy) * invDy;
    const ty2 = (data[base + 4]! - oy) * invDy;
    const tyMin = ty1 < ty2 ? ty1 : ty2;
    const tyMax = ty1 < ty2 ? ty2 : ty1;
    if (tMin > tyMax || tyMin > tMax) continue;
    if (tyMin > tMin) tMin = tyMin;
    if (tyMax < tMax) tMax = tyMax;

    const tz1 = (data[base + 2]! - oz) * invDz;
    const tz2 = (data[base + 5]! - oz) * invDz;
    const tzMin = tz1 < tz2 ? tz1 : tz2;
    const tzMax = tz1 < tz2 ? tz2 : tz1;
    if (tMin > tzMax || tzMin > tMax) continue;
    if (tzMax < tMax) tMax = tzMax;

    if (tMax < BVH_MIN_HIT_T) continue;

    if (data[base + 6] === 1) {
      const start = data[base + 7]! | 0;
      const end = data[base + 8]! | 0;
      for (let k = start; k < end; k++) {
        const j = polyIndices[k]!;
        if (j === selfIdx) continue;
        const q = meta[j];
        if (q && rayHitsPolygon(ox, oy, oz, dx, dy, dz, q)) return true;
      }
    } else {
      stack[top++] = data[base + 7]! | 0;
      stack[top++] = data[base + 8]! | 0;
    }
  }
  return false;
}
