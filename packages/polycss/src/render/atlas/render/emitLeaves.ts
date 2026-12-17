import type {
  PackedAtlas,
  PolyTextureImageRendering,
  PolyTextureLightingMode,
  SolidPaintDefaults,
  TextureAtlasPlan,
} from "@layoutit/polycss-core";
import type { RenderedPoly } from "../types";
import { isFullRectSolid, isProjectiveQuadPlan, resolveCornerShapeCanonicalSize } from "../strategy";
import { buildAtlasPages } from "../rasterise";
import {
  applyAtlasBackground,
  createAtlasElement,
  createBorderShapeSolidElement,
  createCornerShapeSolidElement,
  createProjectiveSolidElement,
  createSolidElement,
  createTextureImageElement,
} from "../emit";
import { setInlineStyleProperty } from "../paintDefaults";
import { createSolidTriangleElement } from "../stableTriangle";
import type { AtlasRenderCapabilities, ClassifiedPolygonPlans } from "./planning";

export interface EmitPolygonLeafContext {
  doc: Document;
  textureLighting: PolyTextureLightingMode;
  skipDynamicNormalVars: boolean;
  textureImageRendering: PolyTextureImageRendering | undefined;
  solidPaintDefaults: SolidPaintDefaults | undefined;
  capabilities: AtlasRenderCapabilities;
  packed: PackedAtlas;
  atlasElements: Map<number, HTMLElement>;
  rendered: RenderedPoly[];
}

export function emitPolygonLeaf(
  index: number,
  plan: TextureAtlasPlan,
  classified: ClassifiedPolygonPlans,
  context: EmitPolygonLeafContext,
): void {
  const {
    doc,
    textureLighting,
    skipDynamicNormalVars,
    textureImageRendering,
    solidPaintDefaults,
    capabilities,
    packed,
    atlasElements,
    rendered,
  } = context;
  const { useFullRectSolid, useProjectiveQuad, useBorderShape } = capabilities;
  const { trianglePlan, cornerShapePlan, imagePlan } = classified;

  const entry = packed.entries[index];
  if (entry) {
    const element = createAtlasElement(entry, textureLighting, doc, skipDynamicNormalVars, textureImageRendering);
    atlasElements.set(index, element);
    rendered.push({ polygonIndex: index, element, kind: "atlas", plan: entry, dispose: () => {} });
  } else if (imagePlan) {
    const element = createTextureImageElement(plan, imagePlan, doc, skipDynamicNormalVars);
    rendered.push({ polygonIndex: index, element, kind: "image", plan, dispose: () => {} });
  } else if (!plan.texture && useFullRectSolid && isFullRectSolid(plan)) {
    const element = createSolidElement(plan, textureLighting, doc, solidPaintDefaults, skipDynamicNormalVars);
    rendered.push({ polygonIndex: index, element, kind: "solid", plan, dispose: () => {} });
  } else if (!plan.texture && trianglePlan) {
    const element = createSolidTriangleElement(trianglePlan, doc);
    rendered.push({ polygonIndex: index, element, kind: "triangle", plan, dispose: () => {} });
  } else if (!plan.texture && useProjectiveQuad && isProjectiveQuadPlan(plan)) {
    const element = createProjectiveSolidElement(plan, textureLighting, doc, solidPaintDefaults, skipDynamicNormalVars);
    rendered.push({ polygonIndex: index, element, kind: "solid", plan, dispose: () => {} });
  } else if (!plan.texture && cornerShapePlan) {
    const element = createCornerShapeSolidElement(
      plan,
      cornerShapePlan,
      textureLighting,
      doc,
      solidPaintDefaults,
      skipDynamicNormalVars,
      resolveCornerShapeCanonicalSize(doc),
    );
    rendered.push({ polygonIndex: index, element, kind: "corner", plan, dispose: () => {} });
  } else if (!plan.texture && useBorderShape) {
    const element = createBorderShapeSolidElement(plan, textureLighting, doc, solidPaintDefaults, skipDynamicNormalVars);
    rendered.push({ polygonIndex: index, element, kind: "border", plan, dispose: () => {} });
  }
}

export function attachAtlasPageHydration(
  packed: PackedAtlas,
  atlasScale: number,
  atlasElements: Map<number, HTMLElement>,
  textureLighting: PolyTextureLightingMode,
  doc: Document,
  textureImageRendering: PolyTextureImageRendering | undefined,
  shouldCancel?: () => boolean,
): { pagesReady: Promise<void>; dispose: () => void } {
  let cancelled = false;
  let urls: string[] = [];
  const isCancelled = () => cancelled || (shouldCancel ? shouldCancel() : false);

  const pagesReady = buildAtlasPages(packed.pages, textureLighting, doc, atlasScale, isCancelled)
    .then((pages) => {
      if (isCancelled()) {
        for (const page of pages) {
          if (page.url?.startsWith("blob:")) URL.revokeObjectURL(page.url);
        }
        return;
      }
      urls = pages.flatMap((page) => page.url?.startsWith("blob:") ? [page.url] : []);
      for (let pageIndex = 0; pageIndex < packed.pages.length; pageIndex++) {
        const page = packed.pages[pageIndex];
        const built = pages[pageIndex];
        if (!built) continue;
        for (const entry of page.entries) {
          const el = atlasElements.get(entry.index);
          if (!el || !built.url) continue;
          // preserveDynamicNormalVars is always true here: this callback fires
          // after syncMountedRendered has restored inline normals on solo polys.
          applyAtlasBackground(el, built, textureLighting, entry, true, textureImageRendering);
        }
      }
    })
    .catch(() => {
      if (isCancelled()) return;
      for (const element of atlasElements.values()) {
        setInlineStyleProperty(element, "opacity", "0.5");
        setInlineStyleProperty(element, "outline", "1px dashed rgba(255, 0, 0, 0.6)");
      }
    });

  return {
    pagesReady,
    dispose() {
      cancelled = true;
      for (const url of urls) URL.revokeObjectURL(url);
      urls = [];
    },
  };
}
