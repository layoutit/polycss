import type {
  CornerShapeGeometry,
  Polygon,
  PolySeamBleed,
  ProjectiveQuadGuardSettings,
  SolidTrianglePlan,
  SolidTrianglePrimitive,
  TextureAtlasPlan,
} from "@layoutit/polycss-core";
import {
  buildSeamBleedPolygonEdges,
  cornerShapeGeometryForPlan,
  PROJECTIVE_QUAD_BLEED,
  resolvePolyTextureLeafGeometry,
  resolveSeamBleedPx,
  seamBleedPrimitiveRatio,
} from "@layoutit/polycss-core";
import type { RenderTextureAtlasOptions } from "../types";
import {
  borderShapeSupported,
  cornerShapeSupported,
  isFullRectSolid,
  isProjectiveQuadPlan,
  isSolidTrianglePlan,
  projectiveQuadSupported,
  resolveSolidTrianglePrimitive,
} from "../strategy";
import { computeSolidTrianglePlan } from "../solidTrianglePlan";

// `options.seamBleed` is the raw public option (`number | "auto" |
// undefined`) and passes straight through to core plan construction,
// which owns the resolution: `resolveSeamBleedPx` yields the absolute
// shared-edge overscan in CSS px (default 1.5) and
// `seamBleedPrimitiveRatio` scales the per-strategy primitive bleeds
// (SOLID_TRIANGLE_BLEED, BORDER_SHAPE_BLEED, TEXTURE_TRIANGLE_BLEED,
// PROJECTIVE_QUAD_BLEED). The helpers below only attach the detected
// per-polygon seam-edge sets.

export type RenderTextureAtlasOptionsWithSeams = RenderTextureAtlasOptions & {
  seamBleed?: PolySeamBleed;
  seamEdges?: Set<number>;
};

export interface AtlasRenderCapabilities {
  useFullRectSolid: boolean;
  useProjectiveQuad: boolean;
  solidTrianglePrimitive: SolidTrianglePrimitive | null;
  useStableTriangle: boolean;
  useCornerShapeSolid: boolean;
  useBorderShape: boolean;
}

export interface ClassifiedPolygonPlans {
  trianglePlan: SolidTrianglePlan | null;
  cornerShapePlan: CornerShapeGeometry | null;
  imagePlan: ReturnType<typeof resolvePolyTextureLeafGeometry>;
  atlasPlan: TextureAtlasPlan | null;
}

export function resolveAtlasRenderCapabilities(
  doc: Document | null,
  options: RenderTextureAtlasOptions,
): AtlasRenderCapabilities {
  const disabled = new Set(options.strategies?.disable ?? []);
  const useFullRectSolid = !disabled.has("b");
  const useProjectiveQuad = !!doc && useFullRectSolid && projectiveQuadSupported(doc);
  const solidTrianglePrimitive = doc
    ? resolveSolidTrianglePrimitive(doc, options.strategies)
    : null;
  const useStableTriangle = solidTrianglePrimitive !== null;
  const useCornerShapeSolid = !!doc && !disabled.has("i") && cornerShapeSupported(doc);
  const useBorderShape = !!doc && !disabled.has("i") && borderShapeSupported(doc);
  return {
    useFullRectSolid,
    useProjectiveQuad,
    solidTrianglePrimitive,
    useStableTriangle,
    useCornerShapeSolid,
    useBorderShape,
  };
}

export function seamTriangleOptions(
  plan: TextureAtlasPlan,
  options: RenderTextureAtlasOptionsWithSeams,
): RenderTextureAtlasOptionsWithSeams {
  // Raw `options.seamBleed` passes through — core resolves it. Only the
  // seam-edge set detected on the atlas plan is attached here.
  return plan.seamBleedEdges?.size
    ? { ...options, seamEdges: plan.seamBleedEdges }
    : { ...options, seamEdges: undefined };
}

export function buildRenderSeamBleedEdges(
  polygons: Polygon[],
  options: RenderTextureAtlasOptionsWithSeams,
): Map<number, Set<number>> | null {
  // A resolved overscan of 0 disables the shared-edge bleed entirely, so
  // skip the O(edges) seam-map build (mirrors React/Vue).
  if (resolveSeamBleedPx(options.seamBleed) <= 0) return null;
  return buildSeamBleedPolygonEdges(polygons, {
    tileSize: options.tileSize,
    layerElevation: options.layerElevation,
    directionalLight: options.directionalLight,
    ambientLight: options.ambientLight,
  });
}

export function seamAtlasOptions(
  index: number,
  seamBleedEdges: Map<number, Set<number>> | null,
  options: RenderTextureAtlasOptionsWithSeams,
): RenderTextureAtlasOptionsWithSeams {
  return seamBleedEdges
    ? { ...options, seamEdges: seamBleedEdges.get(index) }
    : options;
}

// Default projective-quad guard bleed, scaled by the seamBleed-derived
// primitive ratio. resolveProjectiveQuadGuards merges these UNDER the
// `window.__polycssProjectiveQuadGuards` debug override.
export function projectiveQuadGuardDefaults(
  options: RenderTextureAtlasOptionsWithSeams,
): { bleed: number } {
  return { bleed: PROJECTIVE_QUAD_BLEED * seamBleedPrimitiveRatio(options.seamBleed) };
}

export function classifyPolygonRenderPlans(
  plan: TextureAtlasPlan | null,
  capabilities: AtlasRenderCapabilities,
  options: RenderTextureAtlasOptionsWithSeams,
  triangleOptions: RenderTextureAtlasOptionsWithSeams,
  projectiveQuadGuards: ProjectiveQuadGuardSettings,
): ClassifiedPolygonPlans {
  const {
    useFullRectSolid,
    useProjectiveQuad,
    solidTrianglePrimitive,
    useStableTriangle,
    useCornerShapeSolid,
    useBorderShape,
  } = capabilities;
  const trianglePlan = plan && useStableTriangle && isSolidTrianglePlan(plan)
    ? computeSolidTrianglePlan(plan.polygon, plan.index, seamTriangleOptions(plan, triangleOptions), {
        primitive: solidTrianglePrimitive ?? undefined,
      })
    : null;
  const cornerShapePlan = plan &&
      useCornerShapeSolid &&
      !isSolidTrianglePlan(plan) &&
      !(useFullRectSolid && isFullRectSolid(plan)) &&
      !(useProjectiveQuad && isProjectiveQuadPlan(plan))
    ? cornerShapeGeometryForPlan(plan)
    : null;
  const imagePlan = plan
    ? resolvePolyTextureLeafGeometry(plan, {
        imageRendering: options.textureImageRendering,
        backend: options.textureBackend,
        projection: options.textureProjection,
        allowProjective: useProjectiveQuad,
        projectiveQuadGuards,
      })
    : null;
  const atlasPlan = imagePlan
    ? null
    : plan &&
      (plan.texture
        ? plan
        : (!(useFullRectSolid && isFullRectSolid(plan)) && !trianglePlan && !(useProjectiveQuad && isProjectiveQuadPlan(plan)) && !cornerShapePlan && !useBorderShape) ? plan : null);
  return {
    trianglePlan,
    cornerShapePlan,
    imagePlan,
    atlasPlan,
  };
}
