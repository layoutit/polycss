import type { PolyTextureLightingMode } from "@layoutit/polycss-core";
import {
  isFullRectSolid,
  isSolidTrianglePlan,
  isProjectiveQuadPlan,
  fullRectBounds,
  incrementCount,
  dominantCountKey,
  filterAtlasPlans as filterAtlasPlansCore,
  getSolidPaintDefaultsForPlansCore,
} from "@layoutit/polycss-core";
import type {
  TextureAtlasPlan,
  PolyRenderStrategy,
  PolyRenderStrategiesOption,
  PolyTextureBackend,
  PolyTextureImageRendering,
  PolyTextureProjection,
  SolidPaintDefaults,
  SolidTrianglePrimitive,
  RGB,
} from "@layoutit/polycss-core";
import {
  parseHex,
  rgbKey,
  PROJECTIVE_QUAD_BLEED,
  seamBleedPrimitiveRatio,
} from "@layoutit/polycss-core";
import {
  isFullRectBasis,
  computeTextureAtlasPlan,
  buildBasisHints,
  BORDER_SHAPE_CANONICAL_SIZE,
  SOLID_TRIANGLE_MEDIUM_CORNER_CANONICAL_SIZE,
  SOLID_TRIANGLE_LARGE_CORNER_CANONICAL_SIZE,
} from "@layoutit/polycss-core";
import { resolveProjectiveQuadGuards } from "./plan";
import { isMobileDocument } from "./packing";

// Pure predicates re-exported from core.
export {
  fullRectBounds,
  isFullRectSolid,
  isSolidTrianglePlan,
  isProjectiveQuadPlan,
  incrementCount,
  dominantCountKey,
};

function isWebKitFamily(userAgent: string): boolean {
  const isChromiumFamily = /\b(?:Chrome|HeadlessChrome|Chromium|Edg|OPR)\//.test(userAgent);
  const isSafariFamily = /\bVersion\/[\d.]+.*\bSafari\//.test(userAgent);
  const isApplePlatform = /\b(?:Macintosh|iPad|iPhone|iPod)\b/.test(userAgent);
  const isAppleWebKitFamily = isApplePlatform
    && /\bAppleWebKit\/[\d.]+/.test(userAgent);
  return (isSafariFamily || isAppleWebKitFamily) && !isChromiumFamily;
}

export function borderShapeSupported(doc: Document): boolean {
  const css = doc.defaultView?.CSS ?? (typeof CSS !== "undefined" ? CSS : undefined);
  const supportsBorderShape = !!css?.supports?.(
    "border-shape",
    "polygon(0 0, 100% 0, 0 100%) circle(0)",
  );
  if (!supportsBorderShape) return false;

  const win = doc.defaultView ?? (typeof window !== "undefined" ? window : undefined);
  const media = win?.matchMedia;
  if (!media) return true;

  return media("(pointer: fine)").matches && media("(hover: hover)").matches;
}

export function solidTriangleSupported(doc: Document): boolean {
  if (cornerTriangleSupported(doc)) return true;
  const win = doc.defaultView ?? (typeof window !== "undefined" ? window : undefined);
  const userAgent = win?.navigator?.userAgent ?? "";
  if (!userAgent) return true;

  // Pre-corner-shape WebKit/Safari skips CSS border triangles because
  // transformed border-width triangles composite inconsistently on older builds.
  return !isWebKitFamily(userAgent);
}

export function cornerShapeSupported(doc: Document): boolean {
  const css = doc.defaultView?.CSS ?? (typeof CSS !== "undefined" ? CSS : undefined);
  return !!css?.supports?.("corner-top-left-shape", "bevel") &&
    !!css.supports("corner-top-right-shape", "bevel") &&
    !!css.supports("corner-bottom-right-shape", "bevel") &&
    !!css.supports("corner-bottom-left-shape", "bevel");
}

export function cornerTriangleSupported(doc: Document): boolean {
  const css = doc.defaultView?.CSS ?? (typeof CSS !== "undefined" ? CSS : undefined);
  return !!css?.supports?.("corner-top-left-shape", "bevel") &&
    !!css.supports("corner-top-right-shape", "bevel");
}

function firefoxNeedsLargeBorderTriangle(doc: Document): boolean {
  const win = doc.defaultView ?? (typeof window !== "undefined" ? window : undefined);
  const userAgent = win?.navigator?.userAgent ?? "";
  return /\bFirefox\//.test(userAgent);
}

function safariVersionAtLeast26_4(userAgent: string): boolean {
  const match = /\bVersion\/(\d+)(?:\.(\d+))?.*\bSafari\//.exec(userAgent);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2] ?? 0);
  return major > 26 || (major === 26 && minor >= 4);
}

function webkitNeedsLargeCornerTriangle(doc: Document): boolean {
  const win = doc.defaultView ?? (typeof window !== "undefined" ? window : undefined);
  const userAgent = win?.navigator?.userAgent ?? "";
  return !!userAgent && isWebKitFamily(userAgent);
}

function webkitUsesMediumCornerSize(doc: Document): boolean {
  if (isMobileDocument(doc)) return true;
  const win = doc.defaultView ?? (typeof window !== "undefined" ? window : undefined);
  const dpr = win?.devicePixelRatio ?? 1;
  // CoreAnimation rasterizes corner-shape at cssSize * devicePixelRatio; on
  // 2x+ Retina displays 64px CSS already produces 128px+ physical pixels at
  // 1/4 the backing-store VRAM of 128px CSS.
  return dpr >= 2;
}

export function resolveCornerShapeCanonicalSize(doc: Document): number {
  if (!webkitNeedsLargeCornerTriangle(doc)) return BORDER_SHAPE_CANONICAL_SIZE;
  return webkitUsesMediumCornerSize(doc)
    ? SOLID_TRIANGLE_MEDIUM_CORNER_CANONICAL_SIZE
    : SOLID_TRIANGLE_LARGE_CORNER_CANONICAL_SIZE;
}

export function resolveSolidTrianglePrimitive(
  doc: Document,
  strategies?: PolyRenderStrategiesOption,
): SolidTrianglePrimitive | null {
  if (strategies?.disable?.includes("u")) return null;
  if (cornerTriangleSupported(doc)) {
    // WebKit rasterizes corner-shape: bevel at cssSize * devicePixelRatio
    // before GPU-scaling via matrix3d; 64px on Retina/mobile and 128px on 1x
    // desktop keeps bevel edges crisp (~128px physical) without shifting
    // Chromium's 32px subpixel output or blowing up Retina/iOS VRAM.
    if (webkitNeedsLargeCornerTriangle(doc)) {
      return webkitUsesMediumCornerSize(doc) ? "corner-bevel-medium" : "corner-bevel-large";
    }
    return "corner-bevel";
  }
  if (!solidTriangleSupported(doc)) return null;
  return firefoxNeedsLargeBorderTriangle(doc) ? "border-large" : "border";
}

export function projectiveQuadSupported(doc: Document): boolean {
  const win = doc.defaultView ?? (typeof window !== "undefined" ? window : undefined);
  const userAgent = win?.navigator?.userAgent ?? "";
  if (!userAgent || !isWebKitFamily(userAgent)) return true;
  // Projective quads were verified clean on WebKit 2287 (Safari 26.4) and
  // WebKit 2405 (Safari 27.2, with corner-shape). Gate on corner-shape support
  // (covers Safari 27.2+ and iOS CriOS/WKWebView) or Safari Version >= 26.4
  // anchored to Safari/ so unmeasured Safari 17–18 / iOS 17–18 builds keep
  // the safe atlas fallback.
  if (cornerTriangleSupported(doc)) return true;
  return safariVersionAtLeast26_4(userAgent);
}

function isProjectiveQuadSupported(doc?: Document | null): boolean {
  const d = doc ?? (typeof document !== "undefined" ? document : null);
  if (!d) {
    const css = typeof CSS !== "undefined" ? CSS : undefined;
    if (
      !!css?.supports?.("corner-top-left-shape", "bevel") &&
      !!css.supports("corner-top-right-shape", "bevel")
    ) return true;
    const userAgent = (typeof navigator !== "undefined" ? navigator : globalThis.navigator)?.userAgent ?? "";
    if (!userAgent || !isWebKitFamily(userAgent)) return true;
    return safariVersionAtLeast26_4(userAgent);
  }
  return projectiveQuadSupported(d);
}

export function getSolidPaintDefaultsForPlans(
  plans: Array<TextureAtlasPlan | null>,
  textureLighting: PolyTextureLightingMode,
  doc: Document,
  strategies?: PolyRenderStrategiesOption,
  cornerShapeGeometryForPlanFn?: (plan: TextureAtlasPlan) => unknown,
): SolidPaintDefaults {
  const disabled = new Set(strategies?.disable ?? []);
  return getSolidPaintDefaultsForPlansCore(
    plans,
    textureLighting,
    disabled,
    {
      solidTriangleSupported: solidTriangleSupported(doc),
      projectiveQuadSupported: projectiveQuadSupported(doc),
      cornerShapeSupported: cornerShapeSupported(doc),
      borderShapeSupported: borderShapeSupported(doc),
    },
    parseHex,
    rgbKey,
    cornerShapeGeometryForPlanFn,
  );
}

/**
 * Compute the dominant paint defaults from an already-computed array of plans.
 *
 * React and Vue compute plans first (to drive the atlas packing), then pass
 * the plan array here so they don't need access to the raw polygon list.
 * Requires access to a Document to check browser support for solid-triangle
 * and border-shape strategies.
 */
export function getSolidPaintDefaultsFromPlans(
  plans: Array<TextureAtlasPlan | null>,
  textureLighting: PolyTextureLightingMode,
  disabled: ReadonlySet<PolyRenderStrategy> = new Set(),
  doc?: Document | null,
): SolidPaintDefaults {
  const resolvedDoc = doc ?? (typeof document !== "undefined" ? document : null);
  if (!resolvedDoc) return {};
  const strategies: PolyRenderStrategiesOption | undefined =
    disabled.size > 0 ? { disable: Array.from(disabled) as PolyRenderStrategy[] } : undefined;
  return getSolidPaintDefaultsForPlans(plans, textureLighting, resolvedDoc, strategies);
}

/**
 * Returns true when the browser supports the `border-shape` CSS property and
 * the pointer/hover media queries indicate a fine-pointer device (desktop-class).
 * Falls back to a globalThis-based check when no Document is available.
 */
export function isBorderShapeSupported(doc?: Document | null): boolean {
  const d = doc ?? (typeof document !== "undefined" ? document : null);
  if (!d) {
    const css = typeof CSS !== "undefined" ? CSS : undefined;
    const supportsBorderShape = !!css?.supports?.("border-shape", "polygon(0 0, 100% 0, 0 100%) circle(0)");
    if (!supportsBorderShape) return false;
    const media = typeof matchMedia !== "undefined" ? matchMedia : undefined;
    if (!media) return true;
    return media("(pointer: fine)").matches && media("(hover: hover)").matches;
  }
  return borderShapeSupported(d);
}

/**
 * Returns true when the browser renders CSS border-trick triangles correctly.
 * WebKit/Safari renders them incorrectly when transformed — this check gates
 * the `<u>` strategy path.
 */
export function isSolidTriangleSupported(doc?: Document | null): boolean {
  const d = doc ?? (typeof document !== "undefined" ? document : null);
  if (!d) {
    const css = typeof CSS !== "undefined" ? CSS : undefined;
    if (
      !!css?.supports?.("corner-top-left-shape", "bevel") &&
      !!css.supports("corner-top-right-shape", "bevel")
    ) return true;
    const userAgent = (typeof navigator !== "undefined" ? navigator : globalThis.navigator)?.userAgent ?? "";
    if (!userAgent) return true;
    return !isWebKitFamily(userAgent);
  }
  return solidTriangleSupported(d);
}

/**
 * Filter a plan array to the subset that needs atlas packing, given the active
 * render strategies and texture-lighting mode. Plans excluded from the atlas
 * will be rendered via `<b>`, `<i>`, or `<u>` by the framework components.
 */
export function filterAtlasPlans(
  plans: Array<TextureAtlasPlan | null>,
  textureLighting: PolyTextureLightingMode,
  disabled: ReadonlySet<PolyRenderStrategy>,
  doc?: Document | null,
  textureBackend?: PolyTextureBackend,
  textureImageRendering?: PolyTextureImageRendering,
  textureProjection?: PolyTextureProjection,
): Array<TextureAtlasPlan | null> {
  const resolvedDoc = doc ?? (typeof document !== "undefined" ? document : null);
  return filterAtlasPlansCore(plans, textureLighting, disabled, {
    solidTriangleSupported: isSolidTriangleSupported(doc),
    projectiveQuadSupported: isProjectiveQuadSupported(doc),
    borderShapeSupported: isBorderShapeSupported(doc),
    cornerShapeSupported: resolvedDoc ? cornerShapeSupported(resolvedDoc) : false,
    textureBackend,
    textureImageRendering,
    textureProjection,
  });
}

export function getSolidPaintDefaults(
  polygons: import("@layoutit/polycss-core").Polygon[],
  options: import("./types.ts").RenderTextureAtlasOptions,
  cornerShapeGeometryForPlanFn?: (plan: TextureAtlasPlan) => unknown,
): SolidPaintDefaults {
  const doc = options.doc ?? (typeof document !== "undefined" ? document : null);
  if (!doc) return {};
  const basisHints = buildBasisHints(polygons, options);
  const projectiveQuadGuards = resolveProjectiveQuadGuards(doc, {
    bleed: PROJECTIVE_QUAD_BLEED * seamBleedPrimitiveRatio(
      (options as import("./types.ts").InternalRenderTextureAtlasOptions).seamBleed,
    ),
  });
  const plans = polygons.map((polygon, index) =>
    computeTextureAtlasPlan(polygon, index, options, projectiveQuadGuards, basisHints[index])
  );
  return getSolidPaintDefaultsForPlans(
    plans,
    options.textureLighting ?? "baked",
    doc,
    options.strategies,
    cornerShapeGeometryForPlanFn,
  );
}
