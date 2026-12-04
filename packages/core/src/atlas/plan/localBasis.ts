import type { Vec2, Vec3 } from "../../types";
import { BASIS_EPS, RECT_EPS } from "../constants";
import type { BasisOptions, LocalBasis } from "../types";

export function dotVec(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function pointKey(point: Vec3): string {
  return `${point[0]},${point[1]},${point[2]}`;
}

export function canonicalEdgeVector(a: Vec3, b: Vec3): Vec3 {
  return pointKey(a) < pointKey(b)
    ? [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    : [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function edgeKey(a: Vec3, b: Vec3): string {
  const ak = pointKey(a);
  const bk = pointKey(b);
  return ak < bk ? `${ak}|${bk}` : `${bk}|${ak}`;
}

export function basisAxisKey(axis: Vec3): string {
  const canonical: Vec3 = [...axis] as Vec3;
  const first = Math.abs(canonical[0]) > BASIS_EPS
    ? 0
    : Math.abs(canonical[1]) > BASIS_EPS
      ? 1
      : 2;
  if (canonical[first] < 0) {
    canonical[0] *= -1;
    canonical[1] *= -1;
    canonical[2] *= -1;
  }
  return `${canonical[0].toFixed(6)},${canonical[1].toFixed(6)},${canonical[2].toFixed(6)}`;
}

export function makeLocalBasis(
  pts: Vec3[],
  origin: Vec3,
  normal: Vec3,
  rawXAxis: Vec3,
  options: { boundsOrigin?: Vec3; snapBounds?: boolean } = {},
): LocalBasis | null {
  const dot = dotVec(rawXAxis, normal);
  const planeX: Vec3 = [
    rawXAxis[0] - dot * normal[0],
    rawXAxis[1] - dot * normal[1],
    rawXAxis[2] - dot * normal[2],
  ];
  const xLength = Math.hypot(planeX[0], planeX[1], planeX[2]);
  if (xLength <= BASIS_EPS) return null;

  const xAxis: Vec3 = [
    planeX[0] / xLength,
    planeX[1] / xLength,
    planeX[2] / xLength,
  ];
  const yAxisRaw: Vec3 = [
    normal[1] * xAxis[2] - normal[2] * xAxis[1],
    normal[2] * xAxis[0] - normal[0] * xAxis[2],
    normal[0] * xAxis[1] - normal[1] * xAxis[0],
  ];
  const yLength = Math.hypot(yAxisRaw[0], yAxisRaw[1], yAxisRaw[2]);
  if (yLength <= BASIS_EPS) return null;
  const yAxis: Vec3 = [
    yAxisRaw[0] / yLength,
    yAxisRaw[1] / yLength,
    yAxisRaw[2] / yLength,
  ];

  const local2D = pts.map((p): Vec2 => {
    const dx = p[0] - origin[0], dy = p[1] - origin[1], dz = p[2] - origin[2];
    return [
      dx * xAxis[0] + dy * xAxis[1] + dz * xAxis[2],
      dx * yAxis[0] + dy * yAxis[1] + dz * yAxis[2],
    ];
  });

  const boundsOrigin = options.boundsOrigin ?? origin;
  const odx = origin[0] - boundsOrigin[0];
  const ody = origin[1] - boundsOrigin[1];
  const odz = origin[2] - boundsOrigin[2];
  const originOffsetX = odx * xAxis[0] + ody * xAxis[1] + odz * xAxis[2];
  const originOffsetY = odx * yAxis[0] + ody * yAxis[1] + odz * yAxis[2];
  let xMin = Infinity, yMin = Infinity, xMax = -Infinity, yMax = -Infinity;
  for (const [x, y] of local2D) {
    const boundsX = x + originOffsetX;
    const boundsY = y + originOffsetY;
    if (boundsX < xMin) xMin = boundsX; if (boundsX > xMax) xMax = boundsX;
    if (boundsY < yMin) yMin = boundsY; if (boundsY > yMax) yMax = boundsY;
  }

  const w = xMax - xMin;
  const h = yMax - yMin;
  if (!Number.isFinite(w) || !Number.isFinite(h)) return null;

  const boxMinX = options.snapBounds ? Math.floor(xMin + RECT_EPS) : xMin;
  const boxMinY = options.snapBounds ? Math.floor(yMin + RECT_EPS) : yMin;
  const boxMaxX = options.snapBounds ? Math.ceil(xMax - RECT_EPS) : xMax;
  const boxMaxY = options.snapBounds ? Math.ceil(yMax - RECT_EPS) : yMax;
  const canvasW = Math.max(1, options.snapBounds ? boxMaxX - boxMinX : Math.ceil(w));
  const canvasH = Math.max(1, options.snapBounds ? boxMaxY - boxMinY : Math.ceil(h));
  return {
    xAxis,
    yAxis,
    local2D,
    shiftX: originOffsetX - boxMinX,
    shiftY: originOffsetY - boxMinY,
    canvasW,
    canvasH,
    pixelArea: canvasW * canvasH,
    rawArea: w * h,
  };
}

export function chooseLocalBasis(
  pts: Vec3[],
  origin: Vec3,
  normal: Vec3,
  options: BasisOptions,
): LocalBasis | null {
  if (options.optimize && options.fixedXAxis) {
    return makeLocalBasis(pts, origin, normal, options.fixedXAxis, {
      boundsOrigin: options.boundsOrigin,
      snapBounds: options.snapBounds,
    });
  }

  let best: LocalBasis | null = null;
  const seamCandidates = options.optimize && options.seamEdges && options.seamEdges.size > 0
    ? Array.from(options.seamEdges)
    : null;
  const candidateEdges = seamCandidates ?? (
    options.optimize
      ? pts.map((_, edgeIndex) => edgeIndex)
      : [0]
  );

  for (const i of candidateEdges) {
    const next = (i + 1) % pts.length;
    const edge = seamCandidates
      ? canonicalEdgeVector(pts[i], pts[next])
      : [
          pts[next][0] - pts[i][0],
          pts[next][1] - pts[i][1],
          pts[next][2] - pts[i][2],
        ] as Vec3;
    const candidate = makeLocalBasis(pts, origin, normal, edge, {
      boundsOrigin: options.boundsOrigin,
      snapBounds: options.snapBounds,
    });
    if (!candidate) continue;

    if (
      !best ||
      candidate.pixelArea < best.pixelArea ||
      (candidate.pixelArea === best.pixelArea && candidate.rawArea < best.rawArea - RECT_EPS)
    ) {
      best = candidate;
    }
  }

  return best;
}

export function isFullRectBasis(basis: LocalBasis): boolean {
  if (basis.local2D.length !== 4) return false;

  const xs: number[] = [];
  const ys: number[] = [];
  const addUnique = (list: number[], value: number): void => {
    for (const existing of list) {
      if (Math.abs(existing - value) <= RECT_EPS) return;
    }
    list.push(value);
  };

  for (const [x, y] of basis.local2D) {
    addUnique(xs, x + basis.shiftX);
    addUnique(ys, y + basis.shiftY);
  }
  if (xs.length !== 2 || ys.length !== 2) return false;

  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);
  if (
    Math.abs(xs[0]) > RECT_EPS ||
    Math.abs(ys[0]) > RECT_EPS ||
    xs[1] - xs[0] <= RECT_EPS ||
    ys[1] - ys[0] <= RECT_EPS
  ) {
    return false;
  }

  for (const [rawX, rawY] of basis.local2D) {
    const x = rawX + basis.shiftX;
    const y = rawY + basis.shiftY;
    const onX = Math.abs(x - xs[0]) <= RECT_EPS || Math.abs(x - xs[1]) <= RECT_EPS;
    const onY = Math.abs(y - ys[0]) <= RECT_EPS || Math.abs(y - ys[1]) <= RECT_EPS;
    if (!onX || !onY) return false;
  }
  return true;
}
