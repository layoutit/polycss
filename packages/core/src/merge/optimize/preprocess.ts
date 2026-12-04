import { cullInteriorPolygons } from "../../cull/cullInteriorPolygons";
import type { Polygon } from "../../types";
import { coverPlanarPolygons, type CoverPlanarPolygonsOptions } from "../coverPlanarPolygons";
import { findOverlappingPolygonDuplicates } from "../dedupeOverlappingPolygons";
import { mergePolygons } from "../mergePolygons";
import { simplifyTriangleMeshPolygons } from "../simplifyTriangleMesh";
import { edgeKey, snappedPolygonsForMerge } from "./geometry";
import { mergeIsolatedTrianglePairs } from "./pairMerge";
import { normalizeGeometryForMerge } from "./planeNormalize";
import type {
  IndexFilter,
  LossyApproximateOptions,
  OptimizeMeshPolygonsOptions,
  OptimizeStaticSimplificationOptions,
  PreprocessCache,
  ResolvedGeometryNormalizeOptions,
  StaticSimplificationPlan,
} from "./types";

const NORMALIZE_MAX_ANGLE_DEG = 3;
const NORMALIZE_MAX_PLANE_DISPLACEMENT = 0.03;
const NORMALIZE_MAX_BOUNDARY_DISPLACEMENT = 0.02;

const DEFAULT_NORMALIZE_OPTIONS: ResolvedGeometryNormalizeOptions = {
  maxAngleDeg: NORMALIZE_MAX_ANGLE_DEG,
  maxPlaneDisplacement: NORMALIZE_MAX_PLANE_DISPLACEMENT,
  maxBoundaryDisplacement: NORMALIZE_MAX_BOUNDARY_DISPLACEMENT,
  isolatedPairs: false,
};

const AUTOMATIC_RECT_COVER_MAX_POLYGONS = 1800;
const AUTOMATIC_RECT_COVER_MIN_TRIANGLE_RATIO = 0.65;
const LARGE_LOSSY_RECT_COVER_MIN_POLYGONS = 1000;
const LARGE_LOSSY_RECT_COVER_MAX_POLYGONS = 2200;
const LARGE_LOSSY_RECT_COVER_MAX_BOUNDARY_EDGES = 350;
const WIDE_LOSSY_VARIANT_MAX_SOURCE_POLYGONS = 700;
const DEFAULT_STATIC_SIMPLIFY_EARLY_STOP_DROP_RATIO = 0.15;
const MIN_STATIC_SIMPLIFY_BASELINE_SOURCE_RATIO = 0.23;
const DEFAULT_RECT_COVER_SMALL_AUTOMATIC_SKIP_MIN_POLYGONS = 24;
const DEFAULT_RECT_COVER_SMALL_AUTOMATIC_SKIP_MAX_POLYGONS = 50;
const DEFAULT_RECT_COVER_MAX_AUTOMATIC_POLYGONS = 1000;
const DEFAULT_RECT_COVER_MAX_BOUNDARY_EDGES = 1000;

export const DEFAULT_RECT_COVER_OPTIONS: CoverPlanarPolygonsOptions = {
  minGroupPolygons: 2,
  maxCandidateAxes: 24,
};

const AUTOMATIC_LOSSY_RECT_COVER_OPTIONS: CoverPlanarPolygonsOptions = {
  ...DEFAULT_RECT_COVER_OPTIONS,
  maxCandidateAxes: 1,
};

const LARGE_LOSSY_RECT_COVER_OPTIONS: CoverPlanarPolygonsOptions = {
  ...DEFAULT_RECT_COVER_OPTIONS,
  maxCandidateAxes: 2,
};

export function staticSimplificationEarlyStopTarget(
  count: number,
  options: OptimizeStaticSimplificationOptions,
): number {
  const ratio = Number.isFinite(options.earlyStopDropRatio)
    ? Math.max(0, options.earlyStopDropRatio!)
    : DEFAULT_STATIC_SIMPLIFY_EARLY_STOP_DROP_RATIO;
  return Math.max(0, count - Math.max(1, Math.ceil(count * ratio)));
}

export function hasSourceVertexKeys(polygons: Polygon[]): boolean {
  return polygons.some((polygon) => polygon.simplifySourceVertexKeys?.length === polygon.vertices.length);
}

export function shouldTryStaticSimplification(polygons: Polygon[], baselineOptimized: Polygon[]): boolean {
  return polygons.length === 0 ||
    baselineOptimized.length / polygons.length > MIN_STATIC_SIMPLIFY_BASELINE_SOURCE_RATIO;
}

export function simplifyTriangleMeshCandidate(
  source: Polygon[],
  options: OptimizeStaticSimplificationOptions,
  vertexKeyMode?: "relaxed" | "source",
): Polygon[] | null {
  const candidate = simplifyTriangleMeshPolygons(source, {
    ...options.simplifyTriangleMeshOptions,
    ...(vertexKeyMode ? { vertexKeyMode } : {}),
  });
  if (candidate === source || candidate.length >= source.length) return null;
  return candidate;
}

export function resolveStaticSimplificationPlan(
  plan: StaticSimplificationPlan,
  options: OptimizeStaticSimplificationOptions,
): Polygon[] | null {
  if (plan.precomputed !== undefined) return plan.precomputed;
  return simplifyTriangleMeshCandidate(plan.source, options, plan.vertexKeyMode);
}

export function applyRectCoverCandidate(
  polygons: Polygon[],
  setting: OptimizeMeshPolygonsOptions["rectCover"],
): Polygon[] {
  if (setting === false) return polygons;
  const options = resolveRectCoverOptions(polygons, setting);
  if (!options) return polygons;
  const covered = coverPlanarPolygons(polygons, options);
  return covered.length < polygons.length ? covered : polygons;
}

function resolveRectCoverOptions(
  polygons: Polygon[],
  setting: OptimizeMeshPolygonsOptions["rectCover"],
): CoverPlanarPolygonsOptions | null {
  if (setting && setting !== true) return setting;

  const explicit = setting === true;
  const polygonCount = polygons.length;
  if (polygonCount > 2200) return null;
  if (
    !explicit &&
    polygonCount >= DEFAULT_RECT_COVER_SMALL_AUTOMATIC_SKIP_MIN_POLYGONS &&
    polygonCount < DEFAULT_RECT_COVER_SMALL_AUTOMATIC_SKIP_MAX_POLYGONS
  ) return null;
  if (!explicit && polygonCount > DEFAULT_RECT_COVER_MAX_AUTOMATIC_POLYGONS) return null;
  if (!explicit && polygonCount <= 300) {
    return {
      ...DEFAULT_RECT_COVER_OPTIONS,
      maxCandidateAxes: 1,
    };
  }
  if (polygonCount > 300) {
    if (!explicit) {
      if (maxPolygonVertexCount(polygons) > 12) return null;
      if (polygonBoundaryEdgeCount(polygons) > DEFAULT_RECT_COVER_MAX_BOUNDARY_EDGES) return null;
    }
    return {
      ...DEFAULT_RECT_COVER_OPTIONS,
      maxCandidateAxes: Math.min(DEFAULT_RECT_COVER_OPTIONS.maxCandidateAxes ?? 24, 2),
    };
  }
  return DEFAULT_RECT_COVER_OPTIONS;
}

export function automaticLossyRectCoverOptions(polygons: Polygon[]): CoverPlanarPolygonsOptions | false {
  if (polygons.length > AUTOMATIC_RECT_COVER_MAX_POLYGONS) return false;
  if (polygons.length === 0) return false;
  if (polygonTriangleCount(polygons) / polygons.length < AUTOMATIC_RECT_COVER_MIN_TRIANGLE_RATIO) {
    return false;
  }
  return AUTOMATIC_LOSSY_RECT_COVER_OPTIONS;
}

export function automaticLargeLossyRectCoverCandidate(polygons: Polygon[]): CoverPlanarPolygonsOptions | false {
  if (polygons.length < LARGE_LOSSY_RECT_COVER_MIN_POLYGONS) return false;
  if (polygons.length > LARGE_LOSSY_RECT_COVER_MAX_POLYGONS) return false;
  if (maxPolygonVertexCount(polygons) <= 12) return false;
  if (polygonBoundaryEdgeCount(polygons) > LARGE_LOSSY_RECT_COVER_MAX_BOUNDARY_EDGES) return false;
  return LARGE_LOSSY_RECT_COVER_OPTIONS;
}

export function automaticWideLossyVariantCandidate(polygons: Polygon[]): boolean {
  return polygons.length <= WIDE_LOSSY_VARIANT_MAX_SOURCE_POLYGONS;
}

function polygonTriangleCount(polygons: Polygon[]): number {
  let triangles = 0;
  for (const polygon of polygons) {
    if (polygon.vertices.length === 3) triangles += 1;
  }
  return triangles;
}

function maxPolygonVertexCount(polygons: Polygon[]): number {
  let max = 0;
  for (const polygon of polygons) {
    max = Math.max(max, polygon.vertices.length);
  }
  return max;
}

function polygonBoundaryEdgeCount(polygons: Polygon[]): number {
  const edges = new Map<string, number>();
  for (const polygon of polygons) {
    for (let i = 0; i < polygon.vertices.length; i++) {
      const a = polygon.vertices[i];
      const b = polygon.vertices[(i + 1) % polygon.vertices.length];
      const key = edgeKey(a, b);
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  let boundary = 0;
  for (const count of edges.values()) {
    if (count === 1) boundary += 1;
  }
  return boundary;
}

function applyIndexFilter(polygons: Polygon[], filter: IndexFilter | undefined): Polygon[] {
  if (filter === undefined || filter === null) return polygons;
  return filter.map((index) => polygons[index]).filter((polygon): polygon is Polygon => !!polygon);
}

function keptIndexFilter(input: Polygon[], kept: Polygon[]): IndexFilter {
  if (kept === input) return null;
  if (kept.length === input.length && kept.every((polygon, index) => polygon === input[index])) {
    return null;
  }
  const keptSet = new Set(kept);
  const indices: number[] = [];
  for (let i = 0; i < input.length; i++) {
    if (keptSet.has(input[i])) indices.push(i);
  }
  return indices.length === input.length ? null : indices;
}

function dedupedPolygonsForMerge(polygons: Polygon[], cache?: PreprocessCache): Polygon[] {
  if (cache?.deduped) return cache.deduped;
  let filter = cache?.dedupedIndices;
  if (filter === undefined) {
    const dropped = findOverlappingPolygonDuplicates(polygons);
    if (dropped.size === 0) {
      filter = null;
    } else {
      filter = [];
      for (let i = 0; i < polygons.length; i++) {
        if (!dropped.has(i)) filter.push(i);
      }
    }
    if (cache) cache.dedupedIndices = filter;
  }
  const deduped = applyIndexFilter(polygons, filter);
  if (cache) cache.deduped = deduped;
  return deduped;
}

function interiorPolygonsForMerge(polygons: Polygon[], cache?: PreprocessCache): Polygon[] {
  if (cache?.skipInteriorCull) return polygons;
  if (cache?.interior) return cache.interior;
  let filter = cache?.interiorIndices;
  if (filter === undefined) {
    const kept = cullInteriorPolygons(polygons);
    filter = keptIndexFilter(polygons, kept);
    if (cache) cache.interiorIndices = filter;
  }
  const interior = applyIndexFilter(polygons, filter);
  if (cache) cache.interior = interior;
  return interior;
}

export function preprocessModelPolygons(
  polygons: Polygon[],
  normalizeGeometry: boolean | LossyApproximateOptions,
  cache?: PreprocessCache,
): Polygon[] {
  // Dedup runs FIRST — catches inner/outer shell duplicates and coincident
  // doubled-up faces that importers emit as artifacts. Doing it before
  // cull + merge means everything downstream operates on the leaner set
  // and gets a free speedup as a bonus. Light-independent, runs once.
  const deduped = dedupedPolygonsForMerge(polygons, cache);
  const interior = interiorPolygonsForMerge(deduped, cache);
  const baseline = cache?.baseline ?? mergePolygons(interior);
  if (cache && !cache.baseline) cache.baseline = baseline;
  if (!normalizeGeometry) return baseline;

  const options = normalizeGeometry === true
    ? DEFAULT_NORMALIZE_OPTIONS
    : resolveNormalizeOptions(normalizeGeometry);
  if (options.isolatedPairs) {
    const paired = mergeIsolatedTrianglePairs(snappedInteriorPolygonsForMerge(deduped, cache), options, cache);
    let mergedPaired = mergePolygons(paired);
    if (
      cache?.snappedInteriorUsesBaselineFilter &&
      shouldRecheckSnappedInteriorCull(baseline, mergedPaired)
    ) {
      const exactPaired = mergeIsolatedTrianglePairs(
        snappedInteriorPolygonsForMerge(deduped, cache, true),
        options,
        cache,
      );
      const exactMergedPaired = mergePolygons(exactPaired);
      if (exactMergedPaired.length < mergedPaired.length) mergedPaired = exactMergedPaired;
    }
    return mergedPaired.length < baseline.length ? mergedPaired : baseline;
  }
  const normalizedGeometry = normalizeGeometryForMerge(deduped, options, cache);
  const normalizedInterior = cullInteriorPolygons(normalizedGeometry);
  const normalized = mergePolygons(normalizedInterior);
  return normalized.length < baseline.length ? normalized : baseline;
}

function snappedInteriorPolygonsForMerge(
  polygons: Polygon[],
  cache?: PreprocessCache,
  exactCull = false,
): Polygon[] {
  if (!cache) return cullInteriorPolygons(snappedPolygonsForMerge(polygons));
  if (exactCull && cache.snappedInteriorExact) return cache.snappedInteriorExact;
  if (!exactCull && cache.snappedInterior) return cache.snappedInterior;

  const snapped = snappedPolygonsForMerge(polygons, cache);
  if (exactCull) {
    if (snapped === polygons && cache.deduped === polygons && cache.interior) {
      cache.snappedInteriorExactIndices = cache.interiorIndices;
      cache.snappedInteriorExact = cache.interior;
      return cache.snappedInteriorExact;
    }
    const kept = cullInteriorPolygons(snapped);
    cache.snappedInteriorExactIndices = keptIndexFilter(snapped, kept);
    cache.snappedInteriorExact = kept;
    return cache.snappedInteriorExact;
  }

  if (!cache.snappedInterior) {
    if (snapped === polygons && cache.deduped === polygons && cache.interior) {
      cache.snappedInteriorIndices = cache.interiorIndices;
      cache.snappedInterior = cache.interior;
      cache.snappedInteriorUsesBaselineFilter = false;
      return cache.snappedInterior;
    }
    if (cache.reuseSnappedInteriorCull !== false && cache.interiorIndices !== undefined) {
      cache.snappedInteriorIndices = cache.interiorIndices;
      cache.snappedInterior = applyIndexFilter(snapped, cache.snappedInteriorIndices);
      cache.snappedInteriorUsesBaselineFilter = true;
      return cache.snappedInterior;
    }
    if (cache.snappedInteriorIndices === undefined) {
      const kept = cullInteriorPolygons(snapped);
      cache.snappedInteriorIndices = keptIndexFilter(snapped, kept);
      cache.snappedInterior = kept;
      cache.snappedInteriorExactIndices = cache.snappedInteriorIndices;
      cache.snappedInteriorExact = kept;
      cache.snappedInteriorUsesBaselineFilter = false;
    } else {
      cache.snappedInterior = applyIndexFilter(snapped, cache.snappedInteriorIndices);
    }
  }
  return cache.snappedInterior;
}

function shouldRecheckSnappedInteriorCull(baseline: Polygon[], candidate: Polygon[]): boolean {
  return candidate.length >= baseline.length;
}

function resolveNormalizeOptions(options: LossyApproximateOptions): ResolvedGeometryNormalizeOptions {
  return {
    maxAngleDeg: options.maxAngleDeg ?? DEFAULT_NORMALIZE_OPTIONS.maxAngleDeg,
    maxPlaneDisplacement: options.maxPlaneDisplacement ?? DEFAULT_NORMALIZE_OPTIONS.maxPlaneDisplacement,
    maxBoundaryDisplacement: options.maxBoundaryDisplacement ?? DEFAULT_NORMALIZE_OPTIONS.maxBoundaryDisplacement,
    isolatedPairs: options.isolatedPairs ?? DEFAULT_NORMALIZE_OPTIONS.isolatedPairs,
  };
}
