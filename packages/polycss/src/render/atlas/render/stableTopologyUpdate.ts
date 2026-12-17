import type {
  Polygon,
  SolidTriangleColorPlan,
  SolidTrianglePlan,
  TextureAtlasPlan,
} from "@layoutit/polycss-core";
import {
  computeSolidTriangleColorPlan,
  computeTextureAtlasPlan,
  cornerShapeGeometryForPlan,
  PROJECTIVE_QUAD_BLEED,
  PROJECTIVE_QUAD_DENOM_EPS,
  PROJECTIVE_QUAD_MAX_WEIGHT_RATIO,
  seamBleedPrimitiveRatio,
  stableTriangleMatrixDecimals,
} from "@layoutit/polycss-core";
import type {
  InternalRenderTextureAtlasOptions,
  RenderedPoly,
  RenderTextureAtlasOptions,
  SolidTriangleElement,
} from "../types";
import { resolveProjectiveQuadGuards } from "../plan";
import {
  isFullRectSolid,
  isProjectiveQuadPlan,
  isSolidTrianglePlan,
  resolveCornerShapeCanonicalSize,
} from "../strategy";
import {
  updateAtlasElementWithStablePlan,
  updateBorderShapeElementWithStablePlan,
  updateCornerShapeElementWithStablePlan,
  updateSolidElementWithStablePlan,
} from "../emit";
import { computeSolidTrianglePlan } from "../solidTrianglePlan";
import {
  applySolidTriangleElement,
  applySolidTriangleElementColorOnly,
  applySolidTriangleElementFast,
  applySolidTriangleElementTransformOnly,
  hideSolidTriangleElement,
  selectAdaptiveTriangleColorUpdates,
  shouldComputeStableTriangleColor,
  stableTriangleColorState,
  updateStableTriangleElementsStreaming,
} from "../stableTriangle";
import { resolveAtlasRenderCapabilities } from "./planning";

export function updatePolygonsWithStableTopology(
  rendered: RenderedPoly[],
  polygons: Polygon[],
  options: RenderTextureAtlasOptions = {},
): boolean {
  if (rendered.length !== polygons.length) return false;
  const internalOptions = options as InternalRenderTextureAtlasOptions;
  const doc = options.doc ?? (typeof document !== "undefined" ? document : null);
  const textureLighting = options.textureLighting ?? "baked";
  const {
    useFullRectSolid,
    useProjectiveQuad,
    solidTrianglePrimitive: resolvedSolidTrianglePrimitive,
    useCornerShapeSolid,
    useBorderShape,
  } = resolveAtlasRenderCapabilities(doc, options);
  // Resolve the per-strategy ratio once so projective-quad / corner-shape
  // checks below all read from the same value as the plan stamping.
  const bleedRatio = seamBleedPrimitiveRatio(internalOptions.seamBleed);
  // Pass the resolved bleed as an explicit override so resolveProjectiveQuadGuards
  // (which has its own fallback path) returns the scaled value too.
  const projectiveQuadGuards = doc
    ? resolveProjectiveQuadGuards(doc, { bleed: PROJECTIVE_QUAD_BLEED * bleedRatio })
    : {
        denomEps: PROJECTIVE_QUAD_DENOM_EPS,
        maxWeightRatio: PROJECTIVE_QUAD_MAX_WEIGHT_RATIO,
        bleed: PROJECTIVE_QUAD_BLEED * bleedRatio,
        disableGuards: false,
      };
  const optimizeTriangleStyle =
    internalOptions.optimizeStableTriangleStyle === true &&
    textureLighting === "baked";
  const stableTriangleDebug = internalOptions.stableTriangleDebug;
  const stableTriangleUpdateMode = internalOptions.stableTriangleUpdateMode ??
    (stableTriangleDebug === "plan-only" || stableTriangleDebug === "transform-only"
      ? stableTriangleDebug
      : "full");
  const colorOnly = optimizeTriangleStyle && stableTriangleUpdateMode === "color-only";
  const colorState = stableTriangleColorState(internalOptions);
  const matrixDecimals = stableTriangleMatrixDecimals(internalOptions.stableTriangleMatrixDecimals);
  const solidTrianglePrimitive = resolvedSolidTrianglePrimitive ?? "border";
  if (
    updateStableTriangleElementsStreaming(
      rendered,
      polygons,
      options,
      optimizeTriangleStyle,
      stableTriangleUpdateMode,
      colorState,
    )
  ) {
    return true;
  }
  const nextTrianglePlans: Array<SolidTrianglePlan | null> = [];
  const nextTriangleColorPlans: Array<SolidTriangleColorPlan | null> = [];
  const nextTexturePlans: Array<TextureAtlasPlan | null> = [];

  for (let i = 0; i < rendered.length; i++) {
    const item = rendered[i];
    if (item.polygonIndex !== i) return false;
    const polygon = polygons[i];
    if (!polygon) return false;
    if (colorOnly && item.kind !== "triangle") return false;
    if (item.kind === "atlas") {
      if (
        !item.plan ||
        !updateAtlasElementWithStablePlan(item.element, item.plan, polygon, textureLighting)
      ) {
        return false;
      }
      continue;
    }
    if (item.kind === "triangle") {
      const element = item.element as SolidTriangleElement;
      if (colorOnly) {
        const shouldComputeColor = internalOptions.stableTriangleColorPolicy === "adaptive" ||
          shouldComputeStableTriangleColor(
            element,
            i,
            optimizeTriangleStyle,
            stableTriangleDebug,
            internalOptions.stableTriangleColorPolicy,
            colorState,
          );
        nextTriangleColorPlans[i] = shouldComputeColor
          ? computeSolidTriangleColorPlan(polygon, i, options)
          : null;
        continue;
      }
      const plan = computeSolidTrianglePlan(polygon, i, options, {
        basis: element.__polycssSolidTriangleBasis,
        matrixDecimals,
        primitive: element.__polycssSolidTrianglePrimitive ?? solidTrianglePrimitive,
        includeColor: stableTriangleUpdateMode !== "plan-only" &&
          stableTriangleUpdateMode !== "transform-only" &&
          shouldComputeStableTriangleColor(
            element,
            i,
            optimizeTriangleStyle,
            stableTriangleDebug,
            internalOptions.stableTriangleColorPolicy,
            colorState,
          ),
      });
      if (!plan) {
        nextTrianglePlans[i] = null;
        continue;
      }
      nextTrianglePlans[i] = plan;
      continue;
    }
    if (item.kind === "solid") {
      if (!item.plan || polygon.texture || polygon.vertices.length !== item.plan.polygon.vertices.length) return false;
      nextTexturePlans[i] = item.plan;
      continue;
    }
    if (item.kind === "border") {
      const plan = computeTextureAtlasPlan(polygon, i, options, projectiveQuadGuards);
      if (
        !plan ||
        plan.texture ||
        !useBorderShape ||
        (useFullRectSolid && isFullRectSolid(plan)) ||
        (useProjectiveQuad && isProjectiveQuadPlan(plan)) ||
        (useCornerShapeSolid && !!cornerShapeGeometryForPlan(plan))
      ) {
        return false;
      }
      nextTexturePlans[i] = plan;
      continue;
    }
    if (item.kind === "corner") {
      const plan = computeTextureAtlasPlan(polygon, i, options, projectiveQuadGuards);
      if (
        !plan ||
        plan.texture ||
        !useCornerShapeSolid ||
        isSolidTrianglePlan(plan) ||
        (useFullRectSolid && isFullRectSolid(plan)) ||
        (useProjectiveQuad && isProjectiveQuadPlan(plan)) ||
        !cornerShapeGeometryForPlan(plan)
      ) {
        return false;
      }
      nextTexturePlans[i] = plan;
      continue;
    }
    return false;
  }

  const adaptiveColorUpdates = optimizeTriangleStyle && stableTriangleUpdateMode !== "plan-only" &&
      stableTriangleUpdateMode !== "transform-only"
    ? selectAdaptiveTriangleColorUpdates(
        rendered,
        colorOnly ? nextTriangleColorPlans : nextTrianglePlans,
        internalOptions,
      )
    : null;

  for (let i = 0; i < rendered.length; i++) {
    const item = rendered[i];
    if (item.kind === "triangle") {
      if (colorOnly) {
        const plan = nextTriangleColorPlans[i];
        if (plan) {
          applySolidTriangleElementColorOnly(
            item.element,
            plan,
            colorState,
            adaptiveColorUpdates?.has(i),
          );
        }
        continue;
      }
      const plan = nextTrianglePlans[i];
      if (!plan) {
        hideSolidTriangleElement(item.element);
        continue;
      }
      if (optimizeTriangleStyle && stableTriangleUpdateMode === "plan-only") {
        continue;
      } else if (optimizeTriangleStyle && stableTriangleUpdateMode === "transform-only") {
        applySolidTriangleElementTransformOnly(item.element, plan);
      } else if (optimizeTriangleStyle) {
        applySolidTriangleElementFast(
          item.element,
          plan,
          colorState,
          adaptiveColorUpdates?.has(i),
        );
      } else {
        applySolidTriangleElement(item.element, plan);
      }
    } else if (item.kind === "solid") {
      const plan = nextTexturePlans[i];
      if (!plan) return false;
      if (
        !updateSolidElementWithStablePlan(
          item.element,
          plan,
          polygons[i],
          textureLighting,
          options,
          projectiveQuadGuards,
          internalOptions.solidPaintDefaults,
        )
      ) {
        return false;
      }
    } else if (item.kind === "border") {
      const plan = nextTexturePlans[i];
      if (!plan) return false;
      updateBorderShapeElementWithStablePlan(item.element, plan, textureLighting, internalOptions.solidPaintDefaults);
    } else if (item.kind === "corner") {
      const plan = nextTexturePlans[i];
      const geometry = plan ? cornerShapeGeometryForPlan(plan) : null;
      if (!plan || !geometry) return false;
      updateCornerShapeElementWithStablePlan(
        item.element,
        plan,
        geometry,
        textureLighting,
        internalOptions.solidPaintDefaults,
        doc ? resolveCornerShapeCanonicalSize(doc) : undefined,
      );
    }
  }

  return true;
}
