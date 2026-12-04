import { signedArea2D as signedArea } from "../../atlas/solidTriangle";
import { crossVec as cross } from "../../math/vec3";
import type { Polygon, Vec3 } from "../../types";
import type {
  SeamFacetSplitOptions as SplitOptions,
  SeamOverlapOptions as OverlapOptions,
} from "../seamRepairTypes";

export type Vec2 = [number, number];

export type Basis = { origin: Vec3; normal: Vec3; xAxis: Vec3; yAxis: Vec3; local: Vec2[]; area: number };

export type Meta = { basis: Basis | null; cssPoints: Vec3[]; capacities: number[]; patchable: boolean };

export type Edge = {
  index: number;
  polygon: number;
  edge: number;
  key: string;
  a: Vec3;
  b: Vec3;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  length: number;
  dir: Vec3;
  normal: Vec3;
  outward: Vec3;
  capacity: number;
  materialKey: string;
  color?: string;
};

export type Near = { gap: number; facingA: number; facingB: number; aStart: number; aEnd: number; bStart: number; bEnd: number };

export type Repair = { start: number; end: number; amount: number };

export type Split = { rotX: number; rotY: number; viewAware: boolean; passes: number; budget: number };

export type Overlap = { overlapPx: number; maxGapPx: number; capacityScale: number };

export const DEFAULT_TILE = 50;
export const MAX_NEAR_SEAM_GAP_PX = 14;
export const DEFAULT_SEAM_SPLIT_BUDGET = 40;
export const TRUE_GAP_OVERLAP_AMOUNT_RATIO = 0.175;
export const DEFAULT_TRUE_GAP_OVERLAP_PX = 1.25;
export const EPS = 1e-6;
export const TOPOLOGY_EPS = 1e-4;

function finiteOr(value: number | undefined, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function resolveSeamOverlapOptions(
  options?: number | OverlapOptions,
) {
  if (typeof options === "number") {
    return {
      overlapPx: Math.max(0, options) * TRUE_GAP_OVERLAP_AMOUNT_RATIO,
      maxGapPx: MAX_NEAR_SEAM_GAP_PX,
      capacityScale: 1,
    };
  }

  return {
    overlapPx: Math.max(0, finiteOr(options?.overlapPx, DEFAULT_TRUE_GAP_OVERLAP_PX)),
    maxGapPx: Math.max(0, finiteOr(options?.maxGapPx, MAX_NEAR_SEAM_GAP_PX)),
    capacityScale: Math.max(0, finiteOr(options?.capacityScale, 1)),
  };
}

export function seamOverlapEnabled(
  options: Overlap,
  rawOptions?: number | OverlapOptions,
) {
  return !(typeof rawOptions === "number" && rawOptions <= 0) && options.maxGapPx > EPS && options.capacityScale > EPS;
}

export function resolveSeamFacetSplitOptions(options?: SplitOptions) {
  return {
    rotX: finiteOr(options?.rotX, 65),
    rotY: finiteOr(options?.rotY, 45),
    viewAware: options?.viewAware !== false,
    passes: Math.max(1, Math.min(3, Math.round(finiteOr(options?.passes, 2)))),
    budget: Math.max(0, Math.min(256, Math.round(finiteOr(options?.budget, DEFAULT_SEAM_SPLIT_BUDGET)))),
  };
}

export function cssPoints(vertices: Vec3[]): Vec3[] {
  return vertices.map((v): Vec3 => [v[1] * DEFAULT_TILE, v[0] * DEFAULT_TILE, v[2] * DEFAULT_TILE]);
}

export function fromCssPoint(point: Vec3): Vec3 {
  return [point[1] / DEFAULT_TILE, point[0] / DEFAULT_TILE, point[2] / DEFAULT_TILE];
}

export function pointKey(point: Vec3) {
  return `${point[0]},${point[1]},${point[2]}`;
}

export function edgeKey(a: Vec3, b: Vec3) {
  const ak = pointKey(a);
  const bk = pointKey(b);
  return ak < bk ? `${ak}|${bk}` : `${bk}|${ak}`;
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function length(a: Vec3) {
  return Math.hypot(a[0], a[1], a[2]);
}

export function normalize(a: Vec3): Vec3 | null {
  const len = length(a);
  return len > EPS ? [a[0] / len, a[1] / len, a[2] / len] : null;
}

export function dot(a: Vec3, b: Vec3) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function surfaceNormal(points: Vec3[]): Vec3 | null {
  if (points.length < 3) return null;
  const origin = points[0];
  const normal: Vec3 = [0, 0, 0];
  for (let i = 1; i + 1 < points.length; i += 1) {
    const a = sub(points[i], origin);
    const b = sub(points[i + 1], origin);
    const n = cross(a, b);
    normal[0] -= n[0];
    normal[1] -= n[1];
    normal[2] -= n[2];
  }
  return normalize(normal);
}

export function localBasis(points: Vec3[]): Basis | null {
  const origin = points[0];
  const normal = surfaceNormal(points);
  if (!normal) return null;

  let rawXAxis: Vec3 | null = null;
  for (let i = 0; i < points.length; i += 1) {
    const edge = sub(points[(i + 1) % points.length], points[i]);
    if (length(edge) > EPS) {
      rawXAxis = edge;
      break;
    }
  }
  if (!rawXAxis) return null;

  const projected = dot(rawXAxis, normal);
  const xRaw: Vec3 = [
    rawXAxis[0] - projected * normal[0],
    rawXAxis[1] - projected * normal[1],
    rawXAxis[2] - projected * normal[2],
  ];
  const xAxis = normalize(xRaw);
  if (!xAxis) return null;
  const yAxis = normalize(cross(normal, xAxis));
  if (!yAxis) return null;

  const local = points.map((point): Vec2 => {
    const d = sub(point, origin);
    return [dot(d, xAxis), dot(d, yAxis)];
  });
  const area = signedArea(local);
  return Math.abs(area) > EPS ? { origin, normal, xAxis, yAxis, local, area } : null;
}

export function isWeaklyConvex(points: Vec2[]) {
  if (points.length < 3) return false;
  let sign = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const c = points[(i + 2) % points.length];
    const crossValue = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(crossValue) <= EPS) continue;
    const nextSign = Math.sign(crossValue);
    if (sign === 0) sign = nextSign;
    else if (nextSign !== sign) return false;
  }
  return true;
}

export function edgeOutward2D(points: Vec2[], area: number, edgeIndex: number): Vec2 | null {
  const a = points[edgeIndex];
  const b = points[(edgeIndex + 1) % points.length];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const edgeLength = Math.hypot(dx, dy);
  if (edgeLength <= EPS) return null;
  const outwardSign = area > 0 ? 1 : -1;
  return [
    outwardSign * (dy / edgeLength),
    outwardSign * (-dx / edgeLength),
  ];
}

export function edgeOutward3D(basis: Basis, edgeIndex: number): Vec3 | null {
  const outward = edgeOutward2D(basis.local, basis.area, edgeIndex);
  if (!outward) return null;
  return normalize([
    basis.xAxis[0] * outward[0] + basis.yAxis[0] * outward[1],
    basis.xAxis[1] * outward[0] + basis.yAxis[1] * outward[1],
    basis.xAxis[2] * outward[0] + basis.yAxis[2] * outward[1],
  ]);
}

export function edgeSafeCapacity(points: Vec2[], edgeIndex: number) {
  const count = points.length;
  const a = points[edgeIndex];
  const b = points[(edgeIndex + 1) % count];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const edgeLength = Math.hypot(dx, dy);
  if (edgeLength <= EPS) return 0;

  const limits = [edgeLength * 0.24];
  let oppositeClearance = Infinity;
  for (let i = 0; i < count; i += 1) {
    if (i === edgeIndex || i === (edgeIndex + 1) % count) continue;
    const p = points[i];
    const distance = Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / edgeLength;
    if (distance > EPS) oppositeClearance = Math.min(oppositeClearance, distance);
  }
  if (Number.isFinite(oppositeClearance)) limits.push(oppositeClearance * 0.32);

  const adjacentChecks: Array<{ origin: Vec2; point: Vec2 }> = [
    { origin: a, point: points[(edgeIndex + count - 1) % count] },
    { origin: b, point: points[(edgeIndex + 2) % count] },
  ];
  for (const adjacent of adjacentChecks) {
    const adx = adjacent.point[0] - adjacent.origin[0];
    const ady = adjacent.point[1] - adjacent.origin[1];
    const adjacentLength = Math.hypot(adx, ady);
    if (adjacentLength <= EPS) continue;
    const sin = Math.abs(dx * ady - dy * adx) / (edgeLength * adjacentLength);
    if (sin > EPS) limits.push(adjacentLength * sin * 0.32);
  }

  return Math.min(...limits);
}

export function buildPolygonMetas(polygons: Polygon[]) {
  return polygons.map((polygon): Meta => {
    const css = cssPoints(polygon.vertices);
    const basis = localBasis(css);
    const patchable = !hasTexture(polygon) && !!basis && isWeaklyConvex(basis.local);
    const capacities = patchable
      ? basis!.local.map((_, edgeIndex) => edgeSafeCapacity(basis!.local, edgeIndex))
      : [];
    return {
      basis,
      cssPoints: css,
      capacities,
      patchable,
    };
  });
}

export function hasTexture(polygon: Polygon) {
  return !!(polygon.texture || polygon.material?.texture || polygon.textureTriangles?.length);
}

export function materialKey(polygon: Polygon) {
  return polygon.material?.key ?? polygon.color ?? "";
}

export function buildEdgeRecords(
  polygons: Polygon[],
  metas: Meta[],
  capacityScale: number,
) {
  const records: Edge[] = [];
  for (let polygonIndex = 0; polygonIndex < metas.length; polygonIndex += 1) {
    const meta = metas[polygonIndex];
    if (!meta.patchable || !meta.basis) continue;
    for (let edgeIndex = 0; edgeIndex < meta.cssPoints.length; edgeIndex += 1) {
      const a = meta.cssPoints[edgeIndex];
      const b = meta.cssPoints[(edgeIndex + 1) % meta.cssPoints.length];
      const edge = sub(b, a);
      const edgeLength = length(edge);
      const dir = normalize(edge);
      const outward = edgeOutward3D(meta.basis, edgeIndex);
      const capacity = (meta.capacities[edgeIndex] ?? 0) * capacityScale;
      if (!dir || !outward || capacity <= EPS || edgeLength <= EPS) continue;
      records.push({
        index: records.length,
        polygon: polygonIndex,
        edge: edgeIndex,
        key: edgeKey(a, b),
        a,
        b,
        minX: Math.min(a[0], b[0]),
        minY: Math.min(a[1], b[1]),
        minZ: Math.min(a[2], b[2]),
        maxX: Math.max(a[0], b[0]),
        maxY: Math.max(a[1], b[1]),
        maxZ: Math.max(a[2], b[2]),
        length: edgeLength,
        dir,
        normal: meta.basis.normal,
        outward,
        capacity,
        materialKey: materialKey(polygons[polygonIndex]),
        color: polygons[polygonIndex].color,
      });
    }
  }
  return records;
}

export function compatibleRepairMaterials(a: Edge, b: Edge) {
  return a.materialKey === b.materialKey && a.color === b.color;
}

export function sameTopologyPoint(a: Vec3, b: Vec3) {
  return length(sub(a, b)) <= TOPOLOGY_EPS;
}

export function edgeRecordsTouch(a: Edge, b: Edge) {
  return sameTopologyPoint(a.a, b.a) ||
    sameTopologyPoint(a.a, b.b) ||
    sameTopologyPoint(a.b, b.a) ||
    sameTopologyPoint(a.b, b.b);
}
