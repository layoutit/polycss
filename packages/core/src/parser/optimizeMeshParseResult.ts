import {
  colorDistance,
  hsvFromColor,
  hueDistance,
  parsePureColor,
} from "../color/color";
import { optimizeParseMeshPolygons } from "../merge/optimizePolygons";
import type { SimplifyTriangleMeshPolygonsOptions } from "../merge/simplifyTriangleMesh";
import type { MeshResolution, Polygon } from "../types";
import type { ParseResult } from "./types";

interface RgbColor {
  rgb: [number, number, number];
  alpha: number;
}

export interface OptimizeMeshParseResultOptions {
  /** Render-cost optimization intent. Defaults to "lossy". */
  meshResolution?: MeshResolution;
  /** Parse result before solid texture baking, used to identify baked swatch faces. */
  source?: ParseResult;
  /** Merge near-identical baked swatch colors in lossy mode. Default 36. */
  bakedTextureColorMergeDistance?: number;
  /** Try static triangle simplification before final polygon optimization. Default true. */
  simplifyTriangleMeshes?: boolean;
  /** Options for the static triangle simplifier. */
  simplifyTriangleMeshOptions?: SimplifyTriangleMeshPolygonsOptions;
  /** Candidate optimizer early-stop drop target. Default 0.15. */
  simplifyEarlyStopDropRatio?: number;
}

const DEFAULT_BAKED_TEXTURE_COLOR_MERGE_DISTANCE = 36;
const DEFAULT_SIMPLIFY_EARLY_STOP_DROP_RATIO = 0.15;
const CANDIDATE_FIRST_EARLY_STOP_DROP_RATIO = 0.2;
const CANDIDATE_FIRST_MIN_SOURCE_POLYGONS = 650;
const CANDIDATE_FIRST_MAX_SOURCE_POLYGONS = 15000;
const MAX_STATIC_SIMPLIFY_TEXTURED_RATIO = 0.25;

function hasTexturePaint(polygon: Polygon): boolean {
  return Boolean(
    polygon.texture ||
    polygon.material?.texture ||
    polygon.uvs?.length ||
    polygon.textureTriangles?.length
  );
}

function colorKey(color: string): string {
  const parsed = parsePureColor(color);
  if (!parsed || parsed.alpha < 1) return color.trim().toLowerCase();
  return `#${parsed.rgb
    .map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, "0"))
    .join("")}`;
}

function parseRgbColor(color: string): RgbColor | null {
  const parsed = parsePureColor(color);
  if (!parsed) return null;
  return {
    rgb: [
      Math.max(0, Math.min(255, Math.round(parsed.rgb[0]))),
      Math.max(0, Math.min(255, Math.round(parsed.rgb[1]))),
      Math.max(0, Math.min(255, Math.round(parsed.rgb[2]))),
    ],
    alpha: parsed.alpha,
  };
}

function compatibleColors(a: RgbColor, b: RgbColor): boolean {
  if (a.alpha < 1 || b.alpha < 1) return false;
  const ah = hsvFromColor(a);
  const bh = hsvFromColor(b);
  const aNeutral = ah.saturation < 0.08;
  const bNeutral = bh.saturation < 0.08;
  if (aNeutral || bNeutral) return aNeutral === bNeutral;
  const tolerance = Math.min(ah.value, bh.value) < 0.18 ? 32 : 18;
  return hueDistance(ah.hue, bh.hue) <= tolerance;
}

function buildColorMergeMap(colors: Map<string, number>, distance: number): Map<string, string> {
  const parsed = new Map<string, RgbColor>();
  for (const color of colors.keys()) {
    const value = parseRgbColor(color);
    if (value) parsed.set(color, value);
  }

  const representatives: Array<{ color: string; parsed: RgbColor }> = [];
  const remap = new Map<string, string>();
  const entries = Array.from(colors.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  for (const [color] of entries) {
    const value = parsed.get(color);
    if (!value) {
      remap.set(color, color);
      continue;
    }

    let best: { color: string; distance: number } | null = null;
    for (const representative of representatives) {
      if (!compatibleColors(value, representative.parsed)) continue;
      const candidateDistance = colorDistance(value, representative.parsed);
      if (candidateDistance > distance) continue;
      if (!best || candidateDistance < best.distance) {
        best = { color: representative.color, distance: candidateDistance };
      }
    }
    if (best) {
      remap.set(color, best.color);
    } else {
      representatives.push({ color, parsed: value });
      remap.set(color, color);
    }
  }

  return remap;
}

function cleanupLossyBakedTextureColors(
  result: ParseResult,
  options: OptimizeMeshParseResultOptions,
  meshResolution: MeshResolution,
): ParseResult {
  if (meshResolution !== "lossy" || result.animation) return result;
  const source = options.source;
  if (!source || source.polygons === result.polygons) return result;
  const distance = options.bakedTextureColorMergeDistance ?? DEFAULT_BAKED_TEXTURE_COLOR_MERGE_DISTANCE;
  if (!Number.isFinite(distance) || distance <= 0) return result;

  const candidateColors = new Map<string, number>();
  const candidateIndices: number[] = [];
  for (let index = 0; index < result.polygons.length; index += 1) {
    const before = source.polygons[index];
    const after = result.polygons[index];
    if (!before || !after || before === after || !after.color) continue;
    if (!hasTexturePaint(before) || hasTexturePaint(after)) continue;
    const key = colorKey(after.color);
    candidateIndices.push(index);
    candidateColors.set(key, (candidateColors.get(key) ?? 0) + 1);
  }

  if (candidateColors.size < 2) return result;
  const remap = buildColorMergeMap(candidateColors, distance);
  let changed = false;
  const polygons = result.polygons.slice();
  for (const index of candidateIndices) {
    const polygon = polygons[index]!;
    const sourceColor = colorKey(polygon.color!);
    const nextColor = remap.get(sourceColor) ?? sourceColor;
    if (nextColor === sourceColor) continue;
    polygons[index] = { ...polygon, color: nextColor };
    changed = true;
  }

  return changed ? { ...result, polygons } : result;
}

function staticSimplificationTextureEligible(polygons: Polygon[]): boolean {
  let textured = 0;
  for (const polygon of polygons) {
    if (hasTexturePaint(polygon)) textured += 1;
  }
  return polygons.length === 0 || textured / polygons.length <= MAX_STATIC_SIMPLIFY_TEXTURED_RATIO;
}

function hasStlTopology(result: ParseResult): boolean {
  return Boolean(result.metadata?.stlTopology);
}

function staticSimplificationEarlyStopDropRatio(
  options: OptimizeMeshParseResultOptions,
  useCandidateFirst: boolean,
): number | undefined {
  if (!useCandidateFirst) return options.simplifyEarlyStopDropRatio;
  return Math.max(
    options.simplifyEarlyStopDropRatio ?? DEFAULT_SIMPLIFY_EARLY_STOP_DROP_RATIO,
    CANDIDATE_FIRST_EARLY_STOP_DROP_RATIO,
  );
}

export function optimizeMeshParseResult(
  result: ParseResult,
  options: OptimizeMeshParseResultOptions = {},
): ParseResult {
  return new ParseOptimizationContext(result, options).optimize();
}

class ParseOptimizationContext {
  private readonly result: ParseResult;
  private readonly options: OptimizeMeshParseResultOptions;
  private readonly meshResolution: MeshResolution;

  constructor(result: ParseResult, options: OptimizeMeshParseResultOptions) {
    this.result = result;
    this.options = options;
    this.meshResolution = options.meshResolution ?? "lossy";
  }

  optimize(): ParseResult {
    if (this.result.voxelSource || this.result.animation) return this.result;
    const cleaned = cleanupLossyBakedTextureColors(this.result, this.options, this.meshResolution);
    const stlTopology = hasStlTopology(cleaned);
    const optimizerMeshResolution = stlTopology ? "lossless" : this.meshResolution;
    const canSimplify = this.canSimplify(cleaned.polygons, optimizerMeshResolution);
    const useCandidateFirst = canSimplify &&
      cleaned.polygons.length >= CANDIDATE_FIRST_MIN_SOURCE_POLYGONS &&
      cleaned.polygons.length <= CANDIDATE_FIRST_MAX_SOURCE_POLYGONS;
    const polygons = optimizeParseMeshPolygons(cleaned.polygons, {
      meshResolution: optimizerMeshResolution,
      useCandidateFirst,
      staticSimplification: canSimplify
        ? {
          simplifyTriangleMeshOptions: this.options.simplifyTriangleMeshOptions,
          earlyStopDropRatio: staticSimplificationEarlyStopDropRatio(this.options, useCandidateFirst),
        }
        : false,
      skipInteriorCull: stlTopology,
    });
    return polygons === cleaned.polygons ? cleaned : { ...cleaned, polygons };
  }

  private canSimplify(polygons: Polygon[], meshResolution: MeshResolution): boolean {
    return meshResolution === "lossy" &&
      this.options.simplifyTriangleMeshes !== false &&
      staticSimplificationTextureEligible(polygons);
  }
}
