import type { Polygon, TextureAtlasPlan } from "@layoutit/polycss-core";
import {
  ASYNC_RENDER_BUDGET_MS,
  buildBasisHints,
  computeTextureAtlasPlan,
} from "@layoutit/polycss-core";
import type {
  InternalRenderTextureAtlasOptions,
  RenderedPoly,
  RenderTextureAtlasAsyncResult,
  RenderTextureAtlasOptions,
} from "../types";
import { resolveProjectiveQuadGuards } from "../plan";
import { getSolidPaintDefaultsForPlans } from "../strategy";
import { packTextureAtlasPlansWithScale } from "../packing";
import {
  buildRenderSeamBleedEdges,
  classifyPolygonRenderPlans,
  projectiveQuadGuardDefaults,
  resolveAtlasRenderCapabilities,
  seamAtlasOptions,
  type ClassifiedPolygonPlans,
} from "./planning";
import { attachAtlasPageHydration, emitPolygonLeaf } from "./emitLeaves";

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function yieldIfOverBudget(started: number): Promise<number> {
  if (performance.now() - started < ASYNC_RENDER_BUDGET_MS) return started;
  await yieldToMainThread();
  return performance.now();
}

export async function renderPolygonsWithTextureAtlasAsync(
  polygons: Polygon[],
  options: RenderTextureAtlasOptions = {},
  shouldCancel: () => boolean = () => false,
): Promise<RenderTextureAtlasAsyncResult> {
  const doc = options.doc ?? (typeof document !== "undefined" ? document : null);
  if (!doc || shouldCancel()) {
    return { rendered: [], solidPaintDefaults: {}, dispose: () => {} };
  }

  const textureLighting = options.textureLighting ?? "baked";
  const internalOptions = options as InternalRenderTextureAtlasOptions;
  const skipDynamicNormalVars =
    textureLighting === "dynamic" && internalOptions.skipDynamicNormalVars === true;
  const capabilities = resolveAtlasRenderCapabilities(doc, options);
  await yieldToMainThread();
  if (shouldCancel()) return { rendered: [], solidPaintDefaults: {}, dispose: () => {} };

  const basisHints = buildBasisHints(polygons, options);
  const projectiveQuadGuards = resolveProjectiveQuadGuards(doc, projectiveQuadGuardDefaults(options));
  const seamBleedEdges = buildRenderSeamBleedEdges(polygons, options);
  let batchStarted = performance.now();
  const plans: Array<TextureAtlasPlan | null> = new Array(polygons.length);
  for (let i = 0; i < polygons.length; i++) {
    plans[i] = computeTextureAtlasPlan(
      polygons[i],
      i,
      seamAtlasOptions(i, seamBleedEdges, options),
      projectiveQuadGuards,
      basisHints[i],
    );
    batchStarted = await yieldIfOverBudget(batchStarted);
    if (shouldCancel()) return { rendered: [], solidPaintDefaults: {}, dispose: () => {} };
  }

  const solidPaintDefaults = options.solidPaintDefaults ??
    getSolidPaintDefaultsForPlans(plans, textureLighting, doc, options.strategies);
  const triangleOptions = { ...options, solidPaintDefaults };
  const classifiedPlans: ClassifiedPolygonPlans[] = new Array(plans.length);
  const atlasPlans: Array<TextureAtlasPlan | null> = new Array(plans.length);
  for (let i = 0; i < plans.length; i++) {
    const classified = classifyPolygonRenderPlans(
      plans[i],
      capabilities,
      options,
      triangleOptions,
      projectiveQuadGuards,
    );
    classifiedPlans[i] = classified;
    atlasPlans[i] = classified.atlasPlan;
    batchStarted = await yieldIfOverBudget(batchStarted);
    if (shouldCancel()) return { rendered: [], solidPaintDefaults, dispose: () => {} };
  }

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
    batchStarted = await yieldIfOverBudget(batchStarted);
    if (shouldCancel()) {
      for (const item of rendered) item.dispose();
      return { rendered: [], solidPaintDefaults, dispose: () => {} };
    }
  }

  rendered.sort((a, b) => a.polygonIndex - b.polygonIndex);

  const { pagesReady, dispose } = attachAtlasPageHydration(
    packed,
    atlasScale,
    atlasElements,
    textureLighting,
    doc,
    options.textureImageRendering,
    shouldCancel,
  );

  return {
    rendered,
    solidPaintDefaults,
    pagesReady,
    dispose,
  };
}
