import type { Polygon, Vec3 } from "../types";
import { crossVec } from "../math/vec3";
import {
  DEFAULT_TILE,
  ATLAS_CANONICAL_SIZE_EXPLICIT,
  resolveSeamBleedPx,
  seamBleedPrimitiveRatio,
} from "./constants";
import type {
  TextureAtlasPlan,
  TextureTrianglePlan,
  UvAffine,
  UvSampleRect,
  BasisHint,
  ProjectiveQuadGuardSettings,
  ProjectiveQuadGuardOverrides,
  SolidTrianglePlanOptions,
  InternalSolidTrianglePlanOptions,
  ComputeTextureAtlasPlanOptions,
} from "./types";
import { formatMatrix3dValues } from "./matrix";
import {
  cssPoints,
  computeSurfaceNormal,
  stableBasisFromPlan,
} from "./solidTriangle";
import {
  computePlanSeamBleedEdgeAmounts,
  computeSeamBleedInsets,
} from "./edgeRepair";
import { resolvePolyTextureUrl } from "./textureSource";
import {
  resolveProjectiveQuadGuards,
  computeProjectiveQuadCoefficients,
  computeProjectiveQuadMatrix,
} from "./plan/projectiveQuad";
import {
  dotVec,
  basisAxisKey,
  makeLocalBasis,
  chooseLocalBasis,
  isFullRectBasis,
} from "./plan/localBasis";
import {
  seamLightBrightness,
  computePointContribs,
  computePlanLighting,
} from "./plan/lighting";
import {
  isBasisOptimizable,
  getPolygonBasisInfo,
  compatibleSurface,
  compatibleBleedSurface,
  evaluateIslandAxis,
  chooseIslandXAxis,
  buildBasisHints,
} from "./plan/basisHints";
import {
  computeUvAffine,
  computeUvSampleRect,
  projectTextureTriangle,
} from "./plan/uv";

export {
  crossVec,
  resolveProjectiveQuadGuards,
  computeProjectiveQuadCoefficients,
  computeProjectiveQuadMatrix,
  dotVec,
  isBasisOptimizable,
  getPolygonBasisInfo,
  compatibleSurface,
  compatibleBleedSurface,
  seamLightBrightness,
  computePointContribs,
  basisAxisKey,
  makeLocalBasis,
  evaluateIslandAxis,
  chooseIslandXAxis,
  buildBasisHints,
  chooseLocalBasis,
  isFullRectBasis,
  computeUvAffine,
  computeUvSampleRect,
  projectTextureTriangle,
  // Re-export from solidTriangle so callers that import from plan continue to work.
  stableBasisFromPlan,
};

export function computeTextureAtlasPlan(
  polygon: Polygon,
  index: number,
  options: SolidTrianglePlanOptions,
  projectiveQuadGuards: ProjectiveQuadGuardSettings,
  basisHint?: BasisHint,
): TextureAtlasPlan | null {
  const internalOptions = options as InternalSolidTrianglePlanOptions;
  const { vertices, uvs } = polygon;
  const texture = resolvePolyTextureUrl(polygon);
  if (!vertices || vertices.length < 3) return null;

  const tile = options.tileSize ?? DEFAULT_TILE;
  const elev = options.layerElevation ?? tile;
  const pts = cssPoints(vertices, tile, elev);
  const p0 = pts[0];
  const p1 = pts[1];

  const e1: Vec3 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const l01 = Math.hypot(e1[0], e1[1], e1[2]);
  if (l01 === 0) return null;

  const normal = computeSurfaceNormal(pts);
  if (!normal) return null;

  const firstEdgeBasis = chooseLocalBasis(pts, p0, normal, { optimize: false });
  const basis = texture
    ? firstEdgeBasis
    : firstEdgeBasis && isFullRectBasis(firstEdgeBasis)
      ? firstEdgeBasis
      : chooseLocalBasis(pts, p0, normal, {
          optimize: true,
          fixedXAxis: basisHint?.xAxis,
          boundsOrigin: basisHint?.boundsOrigin,
          snapBounds: Boolean(basisHint),
          seamEdges: basisHint?.seamEdges,
        });
  if (!basis) return null;
  const { xAxis, yAxis, local2D } = basis;
  const textureEdgeRepairEdges = texture && basisHint?.textureEdgeRepairEdges?.size
    ? basisHint.textureEdgeRepairEdges
    : null;
  const textureEdgeRepair = Boolean(texture && textureEdgeRepairEdges);
  const shiftX = basis.shiftX;
  const shiftY = basis.shiftY;
  const canvasW = basis.canvasW;
  const canvasH = basis.canvasH;

  const screenPts: number[] = [];
  for (const [x, y] of local2D) screenPts.push(x + shiftX, y + shiftY);

  const tx = p0[0] - shiftX * xAxis[0] - shiftY * yAxis[0];
  const ty = p0[1] - shiftX * xAxis[1] - shiftY * yAxis[1];
  const tz = p0[2] - shiftX * xAxis[2] - shiftY * yAxis[2];
  const matrix = formatMatrix3dValues([
    xAxis[0], xAxis[1], xAxis[2], 0,
    yAxis[0], yAxis[1], yAxis[2], 0,
    normal[0], normal[1], normal[2], 0,
    tx, ty, tz, 1,
  ]);
  const canonicalMatrix = formatMatrix3dValues([
    xAxis[0] * canvasW, xAxis[1] * canvasW, xAxis[2] * canvasW, 0,
    yAxis[0] * canvasH, yAxis[1] * canvasH, yAxis[2] * canvasH, 0,
    normal[0], normal[1], normal[2], 0,
    tx, ty, tz, 1,
  ]);
  const atlasMatrix = formatMatrix3dValues([
    xAxis[0] * canvasW / ATLAS_CANONICAL_SIZE_EXPLICIT,
    xAxis[1] * canvasW / ATLAS_CANONICAL_SIZE_EXPLICIT,
    xAxis[2] * canvasW / ATLAS_CANONICAL_SIZE_EXPLICIT,
    0,
    yAxis[0] * canvasH / ATLAS_CANONICAL_SIZE_EXPLICIT,
    yAxis[1] * canvasH / ATLAS_CANONICAL_SIZE_EXPLICIT,
    yAxis[2] * canvasH / ATLAS_CANONICAL_SIZE_EXPLICIT,
    0,
    normal[0], normal[1], normal[2], 0,
    tx, ty, tz, 1,
  ]);
  const seamBleedRequest = resolveSeamBleedPx(internalOptions.seamBleed);
  const seamBleedEdgeAmounts = computePlanSeamBleedEdgeAmounts(
    screenPts,
    internalOptions.seamEdges ?? basisHint?.seamEdges,
    seamBleedRequest,
  );
  const seamBleedEdges = seamBleedEdgeAmounts
    ? new Set(seamBleedEdgeAmounts.keys())
    : undefined;
  const seamBleed = seamBleedEdgeAmounts
    ? Math.max(...seamBleedEdgeAmounts.values())
    : undefined;
  const seamBleedInsets = computeSeamBleedInsets(screenPts, seamBleedEdgeAmounts);
  const projectiveMatrix = !texture && vertices.length === 4
    ? computeProjectiveQuadMatrix(
        screenPts,
        xAxis,
        yAxis,
        normal,
        tx,
        ty,
        tz,
        projectiveQuadGuards,
        seamBleedEdgeAmounts,
      )
    : null;

  const { textureTint, shadedColor } = computePlanLighting(
    polygon,
    index,
    pts,
    normal,
    tile,
    elev,
    options,
  );

  let uvAffine: UvAffine | null = null;
  let uvSampleRect: UvSampleRect | null = null;
  if (texture && uvs && uvs.length >= 3 && uvs.length === vertices.length) {
    uvSampleRect = computeUvSampleRect(uvs);
    uvAffine = computeUvAffine(
      local2D.map(([x, y]) => [x + shiftX, y + shiftY]),
      uvs,
    );
  }
  const textureTriangles = texture && polygon.textureTriangles?.length
    ? polygon.textureTriangles
        .map((triangle) =>
          projectTextureTriangle(triangle, tile, elev, p0, xAxis, yAxis, shiftX, shiftY)
        )
        .filter((triangle): triangle is TextureTrianglePlan => !!triangle)
    : null;

  return {
    index,
    polygon,
    texture,
    tileSize: tile,
    layerElevation: elev,
    matrix,
    canonicalMatrix,
    atlasMatrix,
    projectiveMatrix,
    canvasW,
    canvasH,
    screenPts,
    uvAffine,
    uvSampleRect,
    textureTriangles,
    textureEdgeRepairEdges,
    textureEdgeRepair,
    seamBleed,
    seamBleedEdges,
    seamBleedEdgeAmounts,
    seamBleedInsets,
    // Stamp the resolved per-strategy bleed ratio onto the plan so
    // downstream emitters (borderShape, projective-quad, atlas-edge
    // expand, etc.) all read the same value from the plan instead of
    // each having to thread `options.seamBleed` through their own
    // function-parameter chains.
    bleedRatio: seamBleedPrimitiveRatio(internalOptions.seamBleed),
    normal,
    textureTint,
    shadedColor,
  };
}

/**
 * Compute the per-polygon layout plan for one polygon in isolation.
 *
 * This is the public single-polygon variant used by React and Vue components.
 * It does not run the cross-polygon basis-optimisation or seam-detection that
 * the full `renderPolygonsWithTextureAtlas` pipeline performs, but the
 * strategy selection (projective-quad, rect, etc.) is identical to the
 * canonical renderer.
 *
 * The `projectiveQuadOverrides` parameter is the pre-resolved override bag
 * formerly obtained from `doc.defaultView.__polycssProjectiveQuadGuards`.
 * Callers that have a Document should extract it before calling; callers in
 * browser-free environments can pass `undefined` for the default guards.
 */
export function computeTextureAtlasPlanPublic(
  polygon: Polygon,
  index: number,
  options: ComputeTextureAtlasPlanOptions = {},
  projectiveQuadOverrides?: ProjectiveQuadGuardOverrides,
  /** Cross-polygon basis hint pre-computed via {@link buildBasisHints} on
   *  the full polygon array. When supplied, it overrides the per-polygon
   *  textureEdgeRepairEdges fallback below. Vanilla's renderer always passes
   *  this from {@link buildBasisHints}; React/Vue mirror that path. */
  basisHintOverride?: BasisHint,
): TextureAtlasPlan | null {
  const projectiveQuadGuards = resolveProjectiveQuadGuards(projectiveQuadOverrides);
  const internalOptions = options as ComputeTextureAtlasPlanOptions & InternalSolidTrianglePlanOptions;
  // Only auto-construct a basisHint when textureEdgeRepairEdges is provided
  // — that field is read ONLY off the basisHint inside computeTextureAtlasPlan,
  // so single-polygon callers passing it via options need this bridge.
  // DO NOT also auto-forward options.seamEdges to basisHint.seamEdges — those
  // two fields are read by different code paths (bleed amount vs basis edge-
  // candidate restriction), and forwarding them here makes React/Vue pick a
  // different basis for any polygon with a seam-bleed edge, breaking parity
  // with vanilla's renderer which never reconstructs such a hint.
  const basisHint: BasisHint | undefined = basisHintOverride
    ?? (options.textureEdgeRepairEdges?.size
      ? {
          seamEdges: new Set<number>(),
          textureEdgeRepairEdges: options.textureEdgeRepairEdges,
        }
      : undefined);
  return computeTextureAtlasPlan(polygon, index, internalOptions, projectiveQuadGuards, basisHint);
}
