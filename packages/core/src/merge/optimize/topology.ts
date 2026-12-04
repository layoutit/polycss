import { boundsOverlap3D as topologySegmentBoundsOverlap } from "../../math/vec3";
import type { Polygon, Vec3 } from "../../types";
import { seamOverlapSafetyDiagnostics, type SeamOverlapDiagnostics } from "../seamRepair";
import { distanceVec, dotVec, edgeKey, subVec } from "./geometry";
import type {
  SegmentOverlapInfo,
  TopologyEdgeStats,
  TopologyGapDiagnostics,
  TopologySegment,
  TopologySegmentIndex,
} from "./types";

export const TOPOLOGY_GAP_TOLERANCE = 0.045;
const TOPOLOGY_MIN_PARALLEL_DOT = 0.999;
const TOPOLOGY_MIN_OVERLAP = 1e-5;

export function trySeamOverlapSafetyDiagnostics(polygons: Polygon[]): SeamOverlapDiagnostics | null {
  try {
    return seamOverlapSafetyDiagnostics(polygons);
  } catch (error) {
    if (error instanceof RangeError && error.message === "Set maximum size exceeded") return null;
    throw error;
  }
}

export function seamDiagnosticsWorse(
  candidate: SeamOverlapDiagnostics,
  baseline: SeamOverlapDiagnostics,
): boolean {
  return candidate.nearPairs > baseline.nearPairs ||
    candidate.unclosedPairs > baseline.unclosedPairs ||
    candidate.maxMeasuredGapPx > baseline.maxMeasuredGapPx + 1e-9 ||
    candidate.maxResidualGapPx > baseline.maxResidualGapPx + 1e-9;
}

export function topologyGapDiagnosticsWorse(
  referenceEdges: TopologyEdgeStats,
  referenceDiagnostics: TopologyGapDiagnostics,
  candidate: Polygon[],
): boolean {
  const candidateEdges = collectTopologyEdgeStats(candidate);
  if (topologyExposesReferenceInternalEdge(referenceEdges, candidateEdges, TOPOLOGY_GAP_TOLERANCE)) return true;
  return boundaryTJunctionDiagnosticsWorse(
    candidateEdges.boundarySegments,
    TOPOLOGY_GAP_TOLERANCE,
    referenceDiagnostics,
  );
}

function topologyExposesReferenceInternalEdge(
  referenceEdges: TopologyEdgeStats,
  candidateEdges: TopologyEdgeStats,
  tolerance: number,
): boolean {
  if (referenceEdges.internalSegments.length === 0) return false;
  const internalIndex = topologyInternalSegmentIndex(referenceEdges, tolerance);

  for (const segment of candidateEdges.boundarySegments) {
    if (referenceEdges.boundaryKeys.has(segment.key)) continue;
    if (referenceEdges.internalKeys.has(segment.key)) return true;
    if (hasOverlappingSegment(segment, internalIndex, tolerance)) return true;
  }

  return false;
}

function topologyInternalSegmentIndex(
  edges: TopologyEdgeStats,
  tolerance: number,
): TopologySegmentIndex {
  if (!edges.internalIndex || edges.internalIndexTolerance !== tolerance) {
    edges.internalIndex = buildTopologySegmentIndex(edges.internalSegments, tolerance);
    edges.internalIndexTolerance = tolerance;
  }
  return edges.internalIndex;
}

function boundaryTJunctionDiagnosticsWorse(
  boundarySegments: TopologySegment[],
  tolerance: number,
  referenceDiagnostics: TopologyGapDiagnostics,
): boolean {
  const boundaryIndex = buildTopologySegmentIndex(boundarySegments, tolerance);
  const seenPairs = new Set<number>();
  let pairStride = 0;
  let tJunctionPairs = 0;
  let tJunctionLength = 0;
  for (const segment of boundarySegments) pairStride = Math.max(pairStride, segment.index + 1);
  for (const segment of boundarySegments) {
    for (const other of overlappingSegmentCandidates(segment, boundaryIndex, tolerance)) {
      if (other === segment || other.polygon === segment.polygon || other.key === segment.key) continue;
      const pairKey = segment.index < other.index
        ? segment.index * pairStride + other.index
        : other.index * pairStride + segment.index;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
      const overlap = segmentOverlap(segment, other, tolerance);
      if (!overlap) continue;
      tJunctionPairs += 1;
      tJunctionLength += overlap.overlapLength;
      if (
        tJunctionPairs > referenceDiagnostics.tJunctionPairs ||
        tJunctionLength > referenceDiagnostics.tJunctionLength + 1e-9
      ) return true;
    }
  }
  return false;
}

export function topologySelfDiagnostics(edges: TopologyEdgeStats, tolerance: number): TopologyGapDiagnostics {
  const diagnostics: TopologyGapDiagnostics = {
    tJunctionPairs: 0,
    tJunctionLength: 0,
  };
  addBoundaryTJunctionDiagnostics(diagnostics, edges.boundarySegments, tolerance);
  return diagnostics;
}

function addBoundaryTJunctionDiagnostics(
  diagnostics: TopologyGapDiagnostics,
  boundarySegments: TopologySegment[],
  tolerance: number,
): void {
  const boundaryIndex = buildTopologySegmentIndex(boundarySegments, tolerance);
  const seenPairs = new Set<number>();
  let pairStride = 0;
  for (const segment of boundarySegments) pairStride = Math.max(pairStride, segment.index + 1);
  for (const segment of boundarySegments) {
    for (const other of overlappingSegmentCandidates(segment, boundaryIndex, tolerance)) {
      if (other === segment || other.polygon === segment.polygon || other.key === segment.key) continue;
      const pairKey = segment.index < other.index
        ? segment.index * pairStride + other.index
        : other.index * pairStride + segment.index;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
      const overlap = segmentOverlap(segment, other, tolerance);
      if (!overlap) continue;
      diagnostics.tJunctionPairs += 1;
      diagnostics.tJunctionLength += overlap.overlapLength;
    }
  }
}

export function collectTopologyEdgeStats(polygons: Polygon[]): TopologyEdgeStats {
  const edges = new Map<string, { count: number; segment: TopologySegment }>();
  for (let polygonIndex = 0; polygonIndex < polygons.length; polygonIndex += 1) {
    const vertices = polygons[polygonIndex].vertices;
    for (let edgeIndex = 0; edgeIndex < vertices.length; edgeIndex += 1) {
      const a = vertices[edgeIndex];
      const b = vertices[(edgeIndex + 1) % vertices.length];
      const segment = topologySegment(edgeKey(a, b), polygonIndex, edgeIndex, a, b);
      if (!segment) continue;
      const current = edges.get(segment.key);
      if (current) current.count += 1;
      else edges.set(segment.key, { count: 1, segment });
    }
  }

  const boundaryKeys = new Set<string>();
  const internalKeys = new Set<string>();
  const boundarySegments: TopologySegment[] = [];
  const internalSegments: TopologySegment[] = [];
  let boundaryLength = 0;
  let index = 0;
  for (const edge of edges.values()) {
    const segment = { ...edge.segment, index };
    index += 1;
    if (edge.count === 1) {
      boundaryKeys.add(segment.key);
      boundarySegments.push(segment);
      boundaryLength += segment.length;
    } else {
      internalKeys.add(segment.key);
      internalSegments.push(segment);
    }
  }
  return { boundaryKeys, internalKeys, boundarySegments, internalSegments, boundaryLength };
}

function topologySegment(
  key: string,
  polygon: number,
  edge: number,
  a: Vec3,
  b: Vec3,
): TopologySegment | null {
  const delta = subVec(b, a);
  const length = Math.hypot(delta[0], delta[1], delta[2]);
  if (length <= 1e-10) return null;
  const dir: Vec3 = [delta[0] / length, delta[1] / length, delta[2] / length];
  return {
    index: -1,
    key,
    polygon,
    edge,
    a,
    b,
    dir,
    length,
    minX: Math.min(a[0], b[0]),
    minY: Math.min(a[1], b[1]),
    minZ: Math.min(a[2], b[2]),
    maxX: Math.max(a[0], b[0]),
    maxY: Math.max(a[1], b[1]),
    maxZ: Math.max(a[2], b[2]),
  };
}

function buildTopologySegmentIndex(segments: TopologySegment[], tolerance: number): TopologySegmentIndex {
  const cellSize = Math.max(tolerance * 8, 0.5);
  const cells = new Map<string, TopologySegment[]>();
  for (const segment of segments) {
    addTopologySegmentToCells(cells, segment, cellSize, tolerance);
  }
  return { cellSize, cells };
}

function addTopologySegmentToCells(
  cells: Map<string, TopologySegment[]>,
  segment: TopologySegment,
  cellSize: number,
  padding: number,
) {
  const [minX, minY, minZ] = topologyCellCoords(
    [segment.minX - padding, segment.minY - padding, segment.minZ - padding],
    cellSize,
  );
  const [maxX, maxY, maxZ] = topologyCellCoords(
    [segment.maxX + padding, segment.maxY + padding, segment.maxZ + padding],
    cellSize,
  );
  for (let x = minX; x <= maxX; x += 1) {
    for (let y = minY; y <= maxY; y += 1) {
      for (let z = minZ; z <= maxZ; z += 1) {
        const key = `${x},${y},${z}`;
        const bucket = cells.get(key);
        if (bucket) bucket.push(segment);
        else cells.set(key, [segment]);
      }
    }
  }
}

function topologyCellCoords(point: Vec3, cellSize: number): [number, number, number] {
  return [
    Math.floor(point[0] / cellSize),
    Math.floor(point[1] / cellSize),
    Math.floor(point[2] / cellSize),
  ];
}

function overlappingSegmentCandidates(
  segment: TopologySegment,
  index: ReturnType<typeof buildTopologySegmentIndex>,
  tolerance: number,
): TopologySegment[] {
  const out: TopologySegment[] = [];
  const seen = new Set<TopologySegment>();
  const [minX, minY, minZ] = topologyCellCoords(
    [segment.minX - tolerance, segment.minY - tolerance, segment.minZ - tolerance],
    index.cellSize,
  );
  const [maxX, maxY, maxZ] = topologyCellCoords(
    [segment.maxX + tolerance, segment.maxY + tolerance, segment.maxZ + tolerance],
    index.cellSize,
  );
  for (let x = minX; x <= maxX; x += 1) {
    for (let y = minY; y <= maxY; y += 1) {
      for (let z = minZ; z <= maxZ; z += 1) {
        const bucket = index.cells.get(`${x},${y},${z}`);
        if (!bucket) continue;
        for (const candidate of bucket) {
          if (seen.has(candidate)) continue;
          seen.add(candidate);
          out.push(candidate);
        }
      }
    }
  }
  return out;
}

function hasOverlappingSegment(
  segment: TopologySegment,
  index: ReturnType<typeof buildTopologySegmentIndex>,
  tolerance: number,
): boolean {
  for (const candidate of overlappingSegmentCandidates(segment, index, tolerance)) {
    const overlap = segmentOverlap(segment, candidate, tolerance);
    if (overlap) return true;
  }
  return false;
}

function segmentOverlap(
  a: TopologySegment,
  b: TopologySegment,
  tolerance: number,
): SegmentOverlapInfo | null {
  if (!topologySegmentBoundsOverlap(a, b, tolerance)) return null;
  if (Math.abs(dotVec(a.dir, b.dir)) < TOPOLOGY_MIN_PARALLEL_DOT) return null;

  const bStart = dotVec(subVec(b.a, a.a), a.dir);
  const bEnd = dotVec(subVec(b.b, a.a), a.dir);
  const overlapStart = Math.max(0, Math.min(bStart, bEnd));
  const overlapEnd = Math.min(a.length, Math.max(bStart, bEnd));
  const overlapLength = overlapEnd - overlapStart;
  if (overlapLength <= Math.max(TOPOLOGY_MIN_OVERLAP, Math.min(a.length, b.length) * 1e-4)) {
    return null;
  }

  const mid = [
    a.a[0] + a.dir[0] * ((overlapStart + overlapEnd) / 2),
    a.a[1] + a.dir[1] * ((overlapStart + overlapEnd) / 2),
    a.a[2] + a.dir[2] * ((overlapStart + overlapEnd) / 2),
  ] as Vec3;
  const projected = Math.max(0, Math.min(b.length, dotVec(subVec(mid, b.a), b.dir)));
  const closest: Vec3 = [
    b.a[0] + b.dir[0] * projected,
    b.a[1] + b.dir[1] * projected,
    b.a[2] + b.dir[2] * projected,
  ];
  const offset = distanceVec(mid, closest);
  return offset <= tolerance ? { overlapLength, offset } : null;
}
