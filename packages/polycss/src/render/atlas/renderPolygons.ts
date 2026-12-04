import type { Polygon, SolidPaintDefaults } from "@layoutit/polycss-core";
import { buildBasisHints, computeTextureAtlasPlan } from "@layoutit/polycss-core";
import type {
  InternalRenderTextureAtlasOptions,
  RenderedPoly,
  RenderTextureAtlasOptions,
  RenderTextureAtlasResult,
} from "./types";
import { resolveProjectiveQuadGuards } from "./plan";
import { getSolidPaintDefaultsForPlans } from "./strategy";
import { packTextureAtlasPlansWithScale } from "./packing";
import {
  buildRenderSeamBleedEdges,
  classifyPolygonRenderPlans,
  projectiveQuadGuardDefaults,
  resolveAtlasRenderCapabilities,
  seamAtlasOptions,
} from "./render/planning";
import { attachAtlasPageHydration, emitPolygonLeaf } from "./render/emitLeaves";

export { renderPolygonsWithTextureAtlasAsync } from "./render/asyncRender";
export { updateStableTriangleFrame } from "./render/stableTriangleFrame";
export { updatePolygonsWithStableTopology } from "./render/stableTopologyUpdate";

export function getSolidPaintDefaults(
  polygons: Polygon[],
  options: RenderTextureAtlasOptions = {},
): SolidPaintDefaults {
  const doc = options.doc ?? (typeof document !== "undefined" ? document : null);
  if (!doc) return {};
  const basisHints = buildBasisHints(polygons, options);
  const projectiveQuadGuards = resolveProjectiveQuadGuards(doc, projectiveQuadGuardDefaults(options));
  const plans = polygons.map((polygon, index) =>
    computeTextureAtlasPlan(polygon, index, options, projectiveQuadGuards, basisHints[index])
  );
  return getSolidPaintDefaultsForPlans(
    plans,
    options.textureLighting ?? "baked",
    doc,
    options.strategies,
  );
}

export function renderPolygonsWithTextureAtlas(
  polygons: Polygon[],
  options: RenderTextureAtlasOptions = {},
): RenderTextureAtlasResult {
  const doc = options.doc ?? (typeof document !== "undefined" ? document : null);
  if (!doc) return { rendered: [], dispose: () => {} };

  const textureLighting = options.textureLighting ?? "baked";
  const internalOptions = options as InternalRenderTextureAtlasOptions;
  const skipDynamicNormalVars =
    textureLighting === "dynamic" && internalOptions.skipDynamicNormalVars === true;
  const capabilities = resolveAtlasRenderCapabilities(doc, options);
  const basisHints = buildBasisHints(polygons, options);
  const projectiveQuadGuards = resolveProjectiveQuadGuards(doc, projectiveQuadGuardDefaults(options));
  const seamBleedEdges = buildRenderSeamBleedEdges(polygons, options);
  const plans = polygons.map((polygon, index) =>
    computeTextureAtlasPlan(
      polygon,
      index,
      seamAtlasOptions(index, seamBleedEdges, options),
      projectiveQuadGuards,
      basisHints[index],
    )
  );
  const solidPaintDefaults = options.solidPaintDefaults ??
    (internalOptions.computeSolidPaintDefaults
      ? getSolidPaintDefaultsForPlans(plans, textureLighting, doc, options.strategies)
      : undefined);
  const triangleOptions = solidPaintDefaults
    ? { ...options, solidPaintDefaults }
    : options;
  const classifiedPlans = plans.map((plan) =>
    classifyPolygonRenderPlans(plan, capabilities, options, triangleOptions, projectiveQuadGuards)
  );
  const atlasPlans = classifiedPlans.map((classified) => classified.atlasPlan);
  const { packed, atlasScale } = packTextureAtlasPlansWithScale(
    atlasPlans,
    options.textureQuality,
    doc,
    options.textureLeafSizing,
  );
  const atlasElements = new Map<number, HTMLElement>();
  const rendered: RenderedPoly[] = [];
  const emitContext = {
    doc,
    textureLighting,
    skipDynamicNormalVars,
    textureImageRendering: options.textureImageRendering,
    solidPaintDefaults,
    capabilities,
    packed,
    atlasElements,
    rendered,
  };

  for (let i = 0; i < polygons.length; i++) {
    const plan = plans[i];
    if (!plan) continue;
    emitPolygonLeaf(i, plan, classifiedPlans[i], emitContext);
  }

  rendered.sort((a, b) => a.polygonIndex - b.polygonIndex);

  const { pagesReady, dispose } = attachAtlasPageHydration(
    packed,
    atlasScale,
    atlasElements,
    textureLighting,
    doc,
    options.textureImageRendering,
  );

  const result = {
    rendered,
    solidPaintDefaults: solidPaintDefaults ?? {},
    pagesReady,
    dispose,
  };
  return result;
}
