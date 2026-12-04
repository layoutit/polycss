import type { MeshResolution, Polygon, Vec3 } from "../../types";
import type { CoverPlanarPolygonsOptions } from "../coverPlanarPolygons";
import type { SeamOverlapDiagnostics } from "../seamRepair";
import type { SimplifyTriangleMeshPolygonsOptions } from "../simplifyTriangleMesh";

export interface LossyApproximateOptions {
  maxAngleDeg?: number;
  maxPlaneDisplacement?: number;
  maxBoundaryDisplacement?: number;
  isolatedPairs?: boolean;
}

export interface OptimizeMeshPolygonsOptions {
  /** Public quality/resolution intent. Defaults to "lossy". */
  meshResolution?: MeshResolution;
  /**
   * Return as soon as the optimizer finds a result with at most this many
   * polygons. Useful for candidate comparisons where the caller already knows
   * the maximum DOM leaf count it can accept.
   */
  stopAtPolygonCount?: number;
  /**
   * Run the planar cover pass as an exact candidate for untextured coplanar
   * regions. Defaults to true.
   */
  rectCover?: boolean | CoverPlanarPolygonsOptions;
}

export interface ResolvedGeometryNormalizeOptions {
  maxAngleDeg: number;
  maxPlaneDisplacement: number;
  maxBoundaryDisplacement: number;
  isolatedPairs: boolean;
}

export interface PlaneNormalizeMeta {
  polygon: Polygon;
  normal: Vec3;
  area: number;
  materialKey: string;
}

export interface PlaneFit {
  normal: Vec3;
  point: Vec3;
  boundaryVertexKeys?: Set<string>;
}

export interface PairCandidate {
  a: number;
  b: number;
  polygon: Polygon;
  vertexMoves: VertexPositionMove[];
  score: number;
}

export interface VertexPositionMove {
  key: string;
  target: Vec3;
}

export interface PairCandidateRank {
  degree: number;
  score: number;
  index: number;
}

export interface PlanePatchCandidate {
  indices: number[];
  source: Polygon[];
  projected: Polygon[];
  vertexMoves: VertexPositionMove[];
  score: number;
}

export interface PlaneGroupReplacements {
  polygons: Map<number, Polygon>;
  vertexMoves: VertexPositionMove[];
}

export interface TrianglePairSourceCache {
  polygons: Polygon[];
  metas: Array<PlaneNormalizeMeta | null>;
  edgeOwnerPairs: Array<[number, number]>;
  preparedCandidates?: PreparedPairCandidate[];
}

export interface PreparedPairCandidate {
  candidate: PairCandidate;
  normalDot: number;
  maxDistance: number;
}

export interface TopologySegment {
  index: number;
  key: string;
  polygon: number;
  edge: number;
  a: Vec3;
  b: Vec3;
  dir: Vec3;
  length: number;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface TopologyEdgeStats {
  boundaryKeys: Set<string>;
  internalKeys: Set<string>;
  boundarySegments: TopologySegment[];
  internalSegments: TopologySegment[];
  boundaryLength: number;
  internalIndex?: TopologySegmentIndex;
  internalIndexTolerance?: number;
}

export interface TopologySegmentIndex {
  cellSize: number;
  cells: Map<string, TopologySegment[]>;
}

export interface TopologyGapDiagnostics {
  tJunctionPairs: number;
  tJunctionLength: number;
}

export interface SegmentOverlapInfo {
  overlapLength: number;
  offset: number;
}

export interface BestSafetyDiagnostics {
  polygons: Polygon[];
  seam?: SeamOverlapDiagnostics;
  topologyEdges?: TopologyEdgeStats;
  topologySelf?: TopologyGapDiagnostics;
}

export interface PreprocessCache {
  skipInteriorCull?: boolean;
  reuseSnappedInteriorCull?: boolean;
  baseline?: Polygon[];
  deduped?: Polygon[];
  dedupedIndices?: IndexFilter;
  interior?: Polygon[];
  interiorIndices?: IndexFilter;
  snapped?: Polygon[];
  snappedInterior?: Polygon[];
  snappedInteriorIndices?: IndexFilter;
  snappedInteriorUsesBaselineFilter?: boolean;
  snappedInteriorExact?: Polygon[];
  snappedInteriorExactIndices?: IndexFilter;
  trianglePairSource?: TrianglePairSourceCache;
}

export interface OptimizeMeshPolygonsRunOptions {
  requiredMaxPolygonCount?: number;
  skipInteriorCull?: boolean;
  skipExactRectCover?: boolean;
  simplifiedCandidate?: boolean;
  captureVisiblePolygons?: boolean;
}

export interface OptimizeMeshPolygonsRunResult {
  polygons: Polygon[];
  visiblePolygons?: Polygon[];
}

export type MeshOptimizationStep =
  | { kind: "baselineCandidates" }
  | { kind: "initialLossyCandidates" }
  | { kind: "finalLossyCandidates" }
  | {
    kind: "staticSimplificationCandidates";
    options: OptimizeStaticSimplificationOptions;
    stopOnAccept: boolean;
  };

export interface MeshOptimizationPlan {
  steps: readonly MeshOptimizationStep[];
}

export type MeshCandidateAcceptanceMode = "cost" | "dom" | "seamSafe";

export interface MeshCandidateSubmission {
  mode: MeshCandidateAcceptanceMode;
  polygons: Polygon[];
  cost?: number;
  sourcePolygonCount?: number;
  maxPolygonCount?: number;
}

export interface OptimizeStaticSimplificationOptions {
  simplifyTriangleMeshOptions?: SimplifyTriangleMeshPolygonsOptions;
  earlyStopDropRatio?: number;
}

export interface OptimizeParseMeshPolygonsOptions extends OptimizeMeshPolygonsOptions {
  staticSimplification?: OptimizeStaticSimplificationOptions | false;
  useCandidateFirst?: boolean;
  skipInteriorCull?: boolean;
}

export interface StaticSimplificationPlan {
  source: Polygon[];
  vertexKeyMode?: "relaxed" | "source";
  precomputed?: Polygon[] | null;
  skipInteriorCull?: boolean;
}

export type IndexFilter = number[] | null;
