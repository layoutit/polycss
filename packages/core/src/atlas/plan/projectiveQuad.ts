import type { Vec2, Vec3 } from "../../types";
import {
  BASIS_EPS,
  PROJECTIVE_QUAD_DENOM_EPS,
  PROJECTIVE_QUAD_MAX_WEIGHT_RATIO,
  PROJECTIVE_QUAD_BLEED,
  SOLID_QUAD_CANONICAL_SIZE,
} from "../constants";
import type {
  ProjectiveQuadGuardSettings,
  ProjectiveQuadGuardOverrides,
  ProjectiveQuadCoefficients,
} from "../types";
import { formatMatrix3dValues } from "../matrix";
import {
  isConvexPolygonPoints,
  offsetConvexPolygonPoints,
  offsetConvexPolygonPointsByEdgeAmounts,
} from "../solidTriangle";
import { seamBleedAmountArray } from "../edgeRepair";

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function resolveProjectiveQuadGuards(
  overrides: ProjectiveQuadGuardOverrides | undefined,
): ProjectiveQuadGuardSettings {
  const overrideMaxWeightRatio = overrides?.maxWeightRatio;
  const denomEps = Math.max(
    0,
    finiteNumber(overrides?.denomEps, PROJECTIVE_QUAD_DENOM_EPS),
  );
  const maxWeightRatio = typeof overrideMaxWeightRatio === "number" &&
    Number.isFinite(overrideMaxWeightRatio) &&
    overrideMaxWeightRatio > 0
    ? Math.max(1, overrideMaxWeightRatio)
    : PROJECTIVE_QUAD_MAX_WEIGHT_RATIO;
  const bleed = Math.max(
    0,
    finiteNumber(overrides?.bleed, PROJECTIVE_QUAD_BLEED),
  );

  return {
    denomEps,
    maxWeightRatio,
    bleed,
    disableGuards: overrides?.disableGuards === true,
  };
}

export function computeProjectiveQuadCoefficients(
  q: Array<[number, number]>,
  guards: ProjectiveQuadGuardSettings,
): ProjectiveQuadCoefficients | null {
  if (q.length !== 4 || !isConvexPolygonPoints(q)) return null;

  const [q0, q1, q2, q3] = q;
  const sx = q0[0] - q1[0] + q2[0] - q3[0];
  const sy = q0[1] - q1[1] + q2[1] - q3[1];
  const dx1 = q1[0] - q2[0];
  const dx2 = q3[0] - q2[0];
  const dy1 = q1[1] - q2[1];
  const dy2 = q3[1] - q2[1];
  const det = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(det) <= BASIS_EPS) return null;

  const g = (sx * dy2 - sy * dx2) / det;
  const h = (dx1 * sy - dy1 * sx) / det;
  const weights = [1, 1 + g, 1 + g + h, 1 + h];
  if (weights.some((weight) => !Number.isFinite(weight))) {
    return null;
  }

  const minWeight = Math.min(...weights);
  const maxWeight = Math.max(...weights);
  if (!guards.disableGuards) {
    if (minWeight <= guards.denomEps) return null;
    // Very large homogeneous-weight variation means the rectangle's vanishing
    // line is too close to the primitive. Chrome can then tessellate the leaf
    // visibly wrong; the clipped polygon path is steadier for those quads.
    if (maxWeight / minWeight > guards.maxWeightRatio) return null;
  }

  return {
    g,
    h,
    w1: 1 + g,
    w3: 1 + h,
  };
}

export function computeProjectiveQuadMatrix(
  screenPts: number[],
  xAxis: Vec3,
  yAxis: Vec3,
  normal: Vec3,
  tx: number,
  ty: number,
  tz: number,
  guards: ProjectiveQuadGuardSettings,
  seamBleedEdgeAmounts?: ReadonlyMap<number, number>,
): string | null {
  if (screenPts.length !== 8) return null;
  const rawQ: Array<[number, number]> = [
    [screenPts[0], screenPts[1]],
    [screenPts[2], screenPts[3]],
    [screenPts[4], screenPts[5]],
    [screenPts[6], screenPts[7]],
  ];
  if (!computeProjectiveQuadCoefficients(rawQ, guards)) return null;

  const edgeAmounts = seamBleedAmountArray(4, seamBleedEdgeAmounts);
  const expandedPts = edgeAmounts
    ? offsetConvexPolygonPointsByEdgeAmounts(screenPts, edgeAmounts)
    : offsetConvexPolygonPoints(screenPts, guards.bleed);
  const q: Array<[number, number]> = [
    [expandedPts[0], expandedPts[1]],
    [expandedPts[2], expandedPts[3]],
    [expandedPts[4], expandedPts[5]],
    [expandedPts[6], expandedPts[7]],
  ];
  const coeffs = computeProjectiveQuadCoefficients(q, guards);
  if (!coeffs) return null;
  const { g, h, w1, w3 } = coeffs;
  const [q0, q1, , q3] = q;

  const p0: Vec3 = [
    tx + q0[0] * xAxis[0] + q0[1] * yAxis[0],
    ty + q0[0] * xAxis[1] + q0[1] * yAxis[1],
    tz + q0[0] * xAxis[2] + q0[1] * yAxis[2],
  ];
  const projectiveColumn = ([x, y]: Vec2, weight: number): Vec3 => [
    (weight - 1) * tx + (weight * x - q0[0]) * xAxis[0] + (weight * y - q0[1]) * yAxis[0],
    (weight - 1) * ty + (weight * x - q0[0]) * xAxis[1] + (weight * y - q0[1]) * yAxis[1],
    (weight - 1) * tz + (weight * x - q0[0]) * xAxis[2] + (weight * y - q0[1]) * yAxis[2],
  ];

  const values = [
    ...projectiveColumn(q1, w1), g,
    ...projectiveColumn(q3, w3), h,
    normal[0], normal[1], normal[2], 0,
    p0[0], p0[1], p0[2], 1,
  ];
  for (let i = 0; i < 8; i += 1) values[i] /= SOLID_QUAD_CANONICAL_SIZE;
  return formatMatrix3dValues(values, 6);
}
