import { signedArea2D as signedArea } from "../../atlas/solidTriangle";
import { crossVec as cross } from "../../math/vec3";
import type { Polygon, Vec3 } from "../../types";
import {
  cssPoints,
  EPS,
  fromCssPoint,
  hasTexture,
  length,
  localBasis,
  sub,
} from "./geometry";
import type { Basis, Meta, Vec2 } from "./geometry";

const SEAM_SPLIT_INTERNAL_OVERLAP_PX = 1.25;
const SEAM_SPLIT_EDGE_OVERLAP_PX = 0.75;

export function isRefinableSeamQuad(polygon: Polygon) {
  return polygon.vertices.length === 4 && !hasTexture(polygon);
}

export function quadShapeRisk(meta: Meta) {
  const local = meta.basis?.local;
  if (!local || local.length !== 4) return 1;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of local) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const bboxArea = Math.max(EPS, (maxX - minX) * (maxY - minY));
  const fillRatio = Math.max(0, Math.min(1, Math.abs(meta.basis!.area) / bboxArea));
  return 0.75 + (1 - fillRatio) * 2.5;
}

function cssDistance(a: Vec3, b: Vec3) {
  return length(sub(cssPoints([a])[0], cssPoints([b])[0]));
}

function triangleQuality(a: Vec3, b: Vec3, c: Vec3) {
  const ab = cssDistance(a, b);
  const bc = cssDistance(b, c);
  const ca = cssDistance(c, a);
  const longest = Math.max(ab, bc, ca);
  if (longest <= EPS) return 0;
  const area = length(cross(sub(cssPoints([b])[0], cssPoints([a])[0]), sub(cssPoints([c])[0], cssPoints([a])[0]))) * 0.5;
  return area / (longest * longest);
}

function intersectLocalLines(a0: Vec2, a1: Vec2, b0: Vec2, b1: Vec2): Vec2 | null {
  const rx = a1[0] - a0[0];
  const ry = a1[1] - a0[1];
  const sx = b1[0] - b0[0];
  const sy = b1[1] - b0[1];
  const det = rx * sy - ry * sx;
  if (Math.abs(det) <= EPS) return null;
  const qpx = b0[0] - a0[0];
  const qpy = b0[1] - a0[1];
  const t = (qpx * sy - qpy * sx) / det;
  return [a0[0] + t * rx, a0[1] + t * ry];
}

function offsetLocalConvexPointsByEdgeAmounts(points: Vec2[], amounts: number[]) {
  if (points.length < 3 || points.length !== amounts.length) return null;
  const maxAmount = Math.max(0, ...amounts);
  if (maxAmount <= EPS) return points;
  const area = signedArea(points);
  if (Math.abs(area) <= EPS) return null;
  const outwardSign = area > 0 ? 1 : -1;
  const offsetLines: Array<{ a: Vec2; b: Vec2 }> = [];
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const edgeLength = Math.hypot(dx, dy);
    if (edgeLength <= EPS) return null;
    const amount = Math.max(0, amounts[i]);
    const ox = outwardSign * (dy / edgeLength) * amount;
    const oy = outwardSign * (-dx / edgeLength) * amount;
    offsetLines.push({
      a: [a[0] + ox, a[1] + oy],
      b: [b[0] + ox, b[1] + oy],
    });
  }

  const expanded: Vec2[] = [];
  const maxMiter = Math.max(2, maxAmount * 4);
  for (let i = 0; i < points.length; i += 1) {
    const prev = offsetLines[(i + points.length - 1) % points.length];
    const next = offsetLines[i];
    const intersection = intersectLocalLines(prev.a, prev.b, next.a, next.b);
    if (!intersection) return null;
    const original = points[i];
    const dx = intersection[0] - original[0];
    const dy = intersection[1] - original[1];
    const miter = Math.hypot(dx, dy);
    expanded.push(
      miter > maxMiter
        ? [original[0] + (dx / miter) * maxMiter, original[1] + (dy / miter) * maxMiter]
        : intersection,
    );
  }
  return expanded;
}

function cssPointFromLocal(basis: Basis, point: Vec2): Vec3 {
  return [
    basis.origin[0] + basis.xAxis[0] * point[0] + basis.yAxis[0] * point[1],
    basis.origin[1] + basis.xAxis[1] * point[0] + basis.yAxis[1] * point[1],
    basis.origin[2] + basis.xAxis[2] * point[0] + basis.yAxis[2] * point[1],
  ];
}

function offsetTriangleVertices(vertices: Vec3[], amounts: [number, number, number]) {
  const basis = localBasis(cssPoints(vertices));
  if (!basis) return vertices;
  const expanded = offsetLocalConvexPointsByEdgeAmounts(basis.local, amounts);
  return expanded
    ? expanded.map((point) => fromCssPoint(cssPointFromLocal(basis, point)))
    : vertices;
}

export function splitQuadIntoTriangles(polygon: Polygon, edges: ReadonlySet<number>) {
  const solid: Polygon = { ...polygon, uvs: undefined, textureTriangles: undefined };
  const [a, b, c, d] = polygon.vertices;
  const acQuality = Math.min(triangleQuality(a, b, c), triangleQuality(a, c, d));
  const bdQuality = Math.min(triangleQuality(a, b, d), triangleQuality(b, c, d));
  const seamAmount = (edge: number) => edges.has(edge) ? SEAM_SPLIT_EDGE_OVERLAP_PX : 0;
  return acQuality >= bdQuality
    ? [
        { ...solid, vertices: offsetTriangleVertices([a, b, c], [seamAmount(0), seamAmount(1), SEAM_SPLIT_INTERNAL_OVERLAP_PX]) },
        { ...solid, vertices: offsetTriangleVertices([a, c, d], [SEAM_SPLIT_INTERNAL_OVERLAP_PX, seamAmount(2), seamAmount(3)]) },
      ]
    : [
        { ...solid, vertices: offsetTriangleVertices([a, b, d], [seamAmount(0), SEAM_SPLIT_INTERNAL_OVERLAP_PX, seamAmount(3)]) },
        { ...solid, vertices: offsetTriangleVertices([b, c, d], [seamAmount(1), seamAmount(2), SEAM_SPLIT_INTERNAL_OVERLAP_PX]) },
      ];
}
