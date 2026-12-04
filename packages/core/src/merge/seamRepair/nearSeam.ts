import { boundsOverlap3D as edgeBoundsCouldOverlap } from "../../math/vec3";
import type { Polygon, Vec3 } from "../../types";
import type { SeamOverlapDiagnostics as OverlapDiagnostics } from "../seamRepairTypes";
import {
  buildEdgeRecords,
  buildPolygonMetas,
  compatibleRepairMaterials,
  dot,
  EPS,
  MAX_NEAR_SEAM_GAP_PX,
} from "./geometry";
import type { Edge, Near, Overlap, Repair } from "./geometry";

const MIN_RESIDUAL_PATCH_GAP_PX = 0.25;
const MIN_PARALLEL_DOT = 0.985;
const MIN_FACING_DOT = 0.5;
const NEAR_SEAM_SWEEP_RECORD_LIMIT = 10000;
const NEAR_SEAM_SWEEP_PAIR_LIMIT = 2_000_000;
const NEAR_SEAM_EXTENDED_SWEEP_PAIR_LIMIT = 25_000_000;
const NEAR_SEAM_GRID_AVG_CELLS_PER_RECORD_LIMIT = 256;
const NEAR_SEAM_GRID_MAX_CELLS_PER_RECORD_LIMIT = 8192;

function addEdgeRepair(
  repairs: Array<Map<number, Repair[]>>,
  record: Edge,
  start: number,
  end: number,
  amount: number,
) {
  const clippedStart = Math.max(0, Math.min(record.length, Math.min(start, end)));
  const clippedEnd = Math.max(0, Math.min(record.length, Math.max(start, end)));
  if (amount <= EPS || clippedEnd - clippedStart <= EPS) return;
  const current = repairs[record.polygon].get(record.edge);
  const segment = { start: clippedStart, end: clippedEnd, amount };
  if (current) current.push(segment);
  else repairs[record.polygon].set(record.edge, [segment]);
}

export function emptyDiagnostics() {
  return {
    exactPairs: 0,
    nearPairs: 0,
    patchedPolygons: 0,
    patchedEdges: 0,
    maxMeasuredGapPx: 0,
    maxAppliedAmountPx: 0,
    unclosedPairs: 0,
    maxResidualGapPx: 0,
  };
}

function finishDiagnostics(
  repairs: Array<Map<number, Repair[]>>,
  diagnostics: OverlapDiagnostics,
) {
  let maxAppliedAmountPx = 0;
  let patchedEdges = 0;
  let patchedPolygons = 0;
  for (const polygonRepairs of repairs) {
    if (polygonRepairs.size > 0) patchedPolygons += 1;
    patchedEdges += polygonRepairs.size;
    for (const segments of polygonRepairs.values()) {
      for (const segment of segments) {
        maxAppliedAmountPx = Math.max(maxAppliedAmountPx, segment.amount);
      }
    }
  }
  return {
    ...diagnostics,
    patchedPolygons,
    patchedEdges,
    maxAppliedAmountPx,
  };
}

export function buildSeamEdgeAmounts(
  polygons: Polygon[],
  options: Overlap,
  diagnosticsOnly = false,
) {
  const metas = buildPolygonMetas(polygons);
  const records = buildEdgeRecords(polygons, metas, options.capacityScale);
  const repairs = diagnosticsOnly ? [] : polygons.map(() => new Map<number, Repair[]>());
  const diagnostics = emptyDiagnostics();
  if (records.length === 0) {
    return { edgeRepairs: repairs, diagnostics };
  }

  const edgeOwners = new Map<string, Edge[]>();
  for (const record of records) {
    const owners = edgeOwners.get(record.key);
    if (owners) owners.push(record);
    else edgeOwners.set(record.key, [record]);
  }

  for (const owners of edgeOwners.values()) {
    if (owners.length < 2) continue;
    diagnostics.exactPairs += owners.length === 2 ? 1 : owners.length;
  }

  buildNearSeamEdgeAmounts(records, edgeOwners, repairs, diagnostics, options);
  return {
    edgeRepairs: repairs,
    diagnostics: diagnosticsOnly ? diagnostics : finishDiagnostics(repairs, diagnostics),
  };
}

function buildNearSeamEdgeAmounts(
  records: Edge[],
  edgeOwners: ReadonlyMap<string, Edge[]>,
  repairs: Array<Map<number, Repair[]>>,
  diagnostics: OverlapDiagnostics,
  options: Overlap,
) {
  const maxGap = options.maxGapPx;
  const exactSharedKeys = new Set<string>();
  for (const [key, owners] of edgeOwners) {
    if (owners.length > 1) exactSharedKeys.add(key);
  }

  const measurePair = (first: Edge, second: Edge) => {
    const record = first.index < second.index ? first : second;
    const candidate = first.index < second.index ? second : first;
    if (candidate.polygon === record.polygon) return;
    if (record.key === candidate.key && exactSharedKeys.has(record.key)) return;
    if (!compatibleRepairMaterials(record, candidate)) return;
    if (!edgeBoundsCouldOverlap(record, candidate, maxGap)) return;
    if (Math.abs(dot(record.dir, candidate.dir)) < MIN_PARALLEL_DOT) return;

    const info = nearSeamInfo(record, candidate, maxGap);
    if (!info) return;
    const targetClosure = info.gap + options.overlapPx;

    let remainingClosure = targetClosure;
    if (remainingClosure <= MIN_RESIDUAL_PATCH_GAP_PX) return;

    const maxClosureA = record.capacity * info.facingA;
    const maxClosureB = candidate.capacity * info.facingB;
    let closureA = Math.min(maxClosureA, remainingClosure / 2);
    let closureB = Math.min(maxClosureB, remainingClosure / 2);
    remainingClosure -= closureA + closureB;
    if (remainingClosure > EPS) {
      const extraA = Math.min(maxClosureA - closureA, remainingClosure);
      closureA += extraA;
      remainingClosure -= extraA;
    }
    if (remainingClosure > EPS) {
      const extraB = Math.min(maxClosureB - closureB, remainingClosure);
      closureB += extraB;
      remainingClosure -= extraB;
    }

    if (repairs.length > 0 && closureA > EPS) {
      addEdgeRepair(repairs, record, info.aStart, info.aEnd, closureA / info.facingA);
    }
    if (repairs.length > 0 && closureB > EPS) {
      addEdgeRepair(repairs, candidate, info.bStart, info.bEnd, closureB / info.facingB);
    }
    diagnostics.nearPairs += 1;
    diagnostics.maxMeasuredGapPx = Math.max(diagnostics.maxMeasuredGapPx, info.gap);
    if (remainingClosure > MIN_RESIDUAL_PATCH_GAP_PX) {
      diagnostics.unclosedPairs += 1;
      diagnostics.maxResidualGapPx = Math.max(diagnostics.maxResidualGapPx, remainingClosure);
    }
  };

  const cellSize = Math.max(MAX_NEAR_SEAM_GAP_PX * 2, maxGap * 2);

  if (records.length <= NEAR_SEAM_SWEEP_RECORD_LIMIT) {
    const sorted = [...records].sort((a, b) => a.minX - b.minX);
    const sweepEnds = new Int32Array(sorted.length);
    let sweepPairCount = 0;
    for (let i = 0; i + 1 < sorted.length; i += 1) {
      const record = sorted[i];
      const maxX = record.maxX + maxGap;
      let end = i + 1;
      while (end < sorted.length && sorted[end].minX <= maxX) end += 1;
      sweepEnds[i] = end;
      sweepPairCount += end - i - 1;
      if (sweepPairCount > NEAR_SEAM_EXTENDED_SWEEP_PAIR_LIMIT) break;
    }
    if (
      sweepPairCount <= NEAR_SEAM_SWEEP_PAIR_LIMIT ||
      (
        sweepPairCount <= NEAR_SEAM_EXTENDED_SWEEP_PAIR_LIMIT &&
        shouldUseExtendedSweep(records, cellSize, maxGap)
      )
    ) {
      for (let i = 0; i + 1 < sorted.length; i += 1) {
        for (let j = i + 1; j < sweepEnds[i]; j += 1) {
          measurePair(sorted[i], sorted[j]);
        }
      }
      return;
    }
  }

  const cells = new Map<string, Edge[]>();
  for (const record of records) {
    addRecordToSegmentCells(cells, record, cellSize, maxGap);
  }

  const seenPairs = new Set<number>();
  const recordCount = records.length;
  for (const bucket of cells.values()) {
    for (let i = 0; i + 1 < bucket.length; i += 1) {
      for (let j = i + 1; j < bucket.length; j += 1) {
        const first = bucket[i];
        const second = bucket[j];
        const record = first.index < second.index ? first : second;
        const candidate = first.index < second.index ? second : first;
        const pairKey = record.index * recordCount + candidate.index;
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);
        measurePair(record, candidate);
      }
    }
  }
}

function cellCoords(point: Vec3, cellSize: number): [number, number, number] {
  return [
    Math.floor(point[0] / cellSize),
    Math.floor(point[1] / cellSize),
    Math.floor(point[2] / cellSize),
  ];
}

function addRecordToSegmentCells(
  cells: Map<string, Edge[]>,
  record: Edge,
  cellSize: number,
  padding: number,
) {
  const [minCx, minCy, minCz, maxCx, maxCy, maxCz] = recordSegmentCellBounds(record, cellSize, padding);
  for (let x = minCx; x <= maxCx; x += 1) {
    for (let y = minCy; y <= maxCy; y += 1) {
      for (let z = minCz; z <= maxCz; z += 1) {
        const key = `${x},${y},${z}`;
        const bucket = cells.get(key);
        if (bucket) bucket.push(record);
        else cells.set(key, [record]);
      }
    }
  }
}

function recordSegmentCellBounds(record: Edge, cellSize: number, padding: number): [number, number, number, number, number, number] {
  const [minCx, minCy, minCz] = cellCoords([record.minX - padding, record.minY - padding, record.minZ - padding], cellSize);
  const [maxCx, maxCy, maxCz] = cellCoords([record.maxX + padding, record.maxY + padding, record.maxZ + padding], cellSize);
  return [minCx, minCy, minCz, maxCx, maxCy, maxCz];
}

function recordSegmentCellCount(record: Edge, cellSize: number, padding: number) {
  const [minCx, minCy, minCz, maxCx, maxCy, maxCz] = recordSegmentCellBounds(record, cellSize, padding);
  return (maxCx - minCx + 1) * (maxCy - minCy + 1) * (maxCz - minCz + 1);
}

function shouldUseExtendedSweep(
  records: Edge[],
  cellSize: number,
  padding: number,
) {
  let totalCells = 0;
  let maxCells = 0;
  for (const record of records) {
    const cells = recordSegmentCellCount(record, cellSize, padding);
    totalCells += cells;
    if (cells > maxCells) maxCells = cells;
    if (maxCells > NEAR_SEAM_GRID_MAX_CELLS_PER_RECORD_LIMIT) return true;
  }
  return totalCells / Math.max(1, records.length) > NEAR_SEAM_GRID_AVG_CELLS_PER_RECORD_LIMIT;
}

function dotFromPointToEdge(point: Vec3, edgeOrigin: Vec3, edgeDir: Vec3) {
  return (
    (point[0] - edgeOrigin[0]) * edgeDir[0] +
    (point[1] - edgeOrigin[1]) * edgeDir[1] +
    (point[2] - edgeOrigin[2]) * edgeDir[2]
  );
}

function dotEdgePointToEdge(source: Edge, distance: number, target: Edge) {
  return (
    (source.a[0] + source.dir[0] * distance - target.a[0]) * target.dir[0] +
    (source.a[1] + source.dir[1] * distance - target.a[1]) * target.dir[1] +
    (source.a[2] + source.dir[2] * distance - target.a[2]) * target.dir[2]
  );
}

function nearSeamInfo(a: Edge, b: Edge, maxGap: number) {
  const bStart = dotFromPointToEdge(b.a, a.a, a.dir);
  const bEnd = dotFromPointToEdge(b.b, a.a, a.dir);
  const overlapStart = Math.max(0, Math.min(bStart, bEnd));
  const overlapEnd = Math.min(a.length, Math.max(bStart, bEnd));
  const overlap = overlapEnd - overlapStart;
  const minLength = Math.min(a.length, b.length);
  if (overlap < Math.max(0.75, minLength * 0.12)) return null;

  const aMidT = (overlapStart + overlapEnd) / 2;
  const aMidX = a.a[0] + a.dir[0] * aMidT;
  const aMidY = a.a[1] + a.dir[1] * aMidT;
  const aMidZ = a.a[2] + a.dir[2] * aMidT;
  const bT = Math.max(0, Math.min(
    b.length,
    (aMidX - b.a[0]) * b.dir[0] +
      (aMidY - b.a[1]) * b.dir[1] +
      (aMidZ - b.a[2]) * b.dir[2],
  ));
  const gapX = b.a[0] + b.dir[0] * bT - aMidX;
  const gapY = b.a[1] + b.dir[1] * bT - aMidY;
  const gapZ = b.a[2] + b.dir[2] * bT - aMidZ;
  const gap = Math.hypot(gapX, gapY, gapZ);
  if (gap <= EPS) return null;
  if (gap > maxGap) return null;
  if (gap > Math.min(maxGap, Math.max(4, minLength * 0.28))) return null;

  const invGap = 1 / gap;
  const gapDirX = gapX * invGap;
  const gapDirY = gapY * invGap;
  const gapDirZ = gapZ * invGap;
  const facingA = a.outward[0] * gapDirX + a.outward[1] * gapDirY + a.outward[2] * gapDirZ;
  const facingB = -(b.outward[0] * gapDirX + b.outward[1] * gapDirY + b.outward[2] * gapDirZ);
  if (facingA < MIN_FACING_DOT || facingB < MIN_FACING_DOT) return null;
  const b0T = Math.max(0, Math.min(b.length, dotEdgePointToEdge(a, overlapStart, b)));
  const b1T = Math.max(0, Math.min(b.length, dotEdgePointToEdge(a, overlapEnd, b)));
  return {
    gap,
    facingA,
    facingB,
    aStart: overlapStart,
    aEnd: overlapEnd,
    bStart: Math.min(b0T, b1T),
    bEnd: Math.max(b0T, b1T),
  };
}
