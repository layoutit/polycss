import { createElement, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import type { CSSProperties } from "react";
import type { Polygon } from "@layoutit/polycss-core";
import { worldDirectionalLightToCss } from "@layoutit/polycss-core";
import {
  buildDirectMaterialLeafDescriptor,
  buildFallbackLeafDescriptor,
  buildPolyWrapperTransform,
  isAxisAlignedRectUVs,
  readElementDataAttrs,
  readElementStyleRecord,
  syncLeafBorderShapeStyle,
} from "@layoutit/polycss/internal";
import {
  computeTextureAtlasPlanPublic,
  renderPolygonsWithTextureAtlas,
  type RenderTextureAtlasResult,
} from "@layoutit/polycss/runtime";
import type { PolyProps } from "./types";

const useIsomorphicLayoutEffect = typeof document !== "undefined" ? useLayoutEffect : useEffect;

/**
 * Poly — renders one polygon as a render-strategy DOM leaf via
 * `@layoutit/polycss/runtime`.
 */
function PolyInner({
  vertices,
  color,
  texture,
  textureImageSource,
  texturePresentation,
  uvs,
  data,
  doubleSided,
  material,
  position,
  scale,
  rotation,
  className,
  style: styleProp,
  id,
  onClick,
  onDoubleClick,
  onMouseEnter,
  onMouseLeave,
  onMouseMove,
  onPointerDown,
  onPointerUp,
  onPointerEnter,
  onPointerLeave,
  onFocus,
  onBlur,
  onKeyDown,
  tabIndex,
  role,
  "aria-label": ariaLabel,
  "aria-hidden": ariaHidden,
  pointerEvents: pointerEventsProp,
  context,
  textureLighting: textureLightingProp,
  textureQuality: textureQualityProp,
  textureLeafSizing: textureLeafSizingProp,
  textureImageRendering: textureImageRenderingProp,
  textureBackend: textureBackendProp,
  textureProjection: textureProjectionProp,
  baseColor: baseColorProp,
  ...dataAttrs
}: PolyProps) {
  const tileSize = context?.tileSize ?? 50;
  const layerElevation = context?.layerElevation ?? tileSize;
  const textureLighting = textureLightingProp ?? context?.textureLighting ?? "baked";
  const textureQuality = textureQualityProp ?? context?.textureQuality;
  const textureLeafSizing = textureLeafSizingProp ?? context?.textureLeafSizing;
  const textureImageRendering = textureImageRenderingProp ?? context?.textureImageRendering;
  const textureBackend = textureBackendProp ?? context?.textureBackend;
  const textureProjection = textureProjectionProp ?? context?.textureProjection;
  const polygonColor = baseColorProp ?? color;
  const effectiveTexture = material?.texture ?? texture;

  const polygon = useMemo<Polygon>(
    () => ({
      vertices,
      color: polygonColor,
      texture: effectiveTexture,
      textureImageSource,
      texturePresentation,
      uvs,
      data,
      doubleSided,
      material,
    }),
    [
      vertices,
      polygonColor,
      effectiveTexture,
      textureImageSource,
      texturePresentation,
      uvs,
      data,
      doubleSided,
      material,
    ],
  );

  const materialUvRect = useMemo(
    () => (material && uvs ? isAxisAlignedRectUVs(uvs) : null),
    [material, uvs],
  );

  const materialPlan = useMemo(
    () =>
      materialUvRect
        ? computeTextureAtlasPlanPublic(polygon, 0, {
            tileSize,
            layerElevation,
            directionalLight: context?.directionalLight,
          })
        : null,
    [materialUvRect, polygon, tileSize, layerElevation, context?.directionalLight],
  );

  const isTextured = Boolean(effectiveTexture || textureImageSource);
  const hasDom = typeof document !== "undefined";

  // Solid polygons are synchronous with zero blob URLs; textured polygons
  // manage async canvas/blob atlases in a layout effect for StrictMode safety.
  const solidRenderedResult = useMemo(() => {
    if (materialUvRect || isTextured || !hasDom) return null;
    return renderPolygonsWithTextureAtlas([polygon], {
      tileSize,
      layerElevation,
      directionalLight:
        textureLighting === "dynamic"
          ? undefined
          : worldDirectionalLightToCss(context?.directionalLight),
      textureLighting,
      textureQuality,
      textureLeafSizing,
      textureImageRendering,
      textureBackend,
      textureProjection,
    });
  }, [
    materialUvRect,
    isTextured,
    hasDom,
    polygon,
    tileSize,
    layerElevation,
    context?.directionalLight,
    textureLighting,
    textureQuality,
    textureLeafSizing,
    textureImageRendering,
    textureBackend,
    textureProjection,
  ]);

  const [texturedState, setTexturedState] = useState<{
    result: RenderTextureAtlasResult;
    tick: number;
  } | null>(null);

  useIsomorphicLayoutEffect(() => {
    if (materialUvRect || !isTextured || typeof document === "undefined") {
      setTexturedState(null);
      return;
    }
    let alive = true;
    const next = renderPolygonsWithTextureAtlas([polygon], {
      tileSize,
      layerElevation,
      directionalLight:
        textureLighting === "dynamic"
          ? undefined
          : worldDirectionalLightToCss(context?.directionalLight),
      textureLighting,
      textureQuality,
      textureLeafSizing,
      textureImageRendering,
      textureBackend,
      textureProjection,
    });
    setTexturedState({ result: next, tick: 0 });
    const leaf = next.rendered[0]?.element;
    if (leaf && leaf.tagName.toLowerCase() === "s") {
      next.pagesReady?.then(() => {
        if (alive) {
          setTexturedState((prev) =>
            prev && prev.result === next ? { result: next, tick: prev.tick + 1 } : prev,
          );
        }
      });
    }
    return () => {
      alive = false;
      next.dispose();
    };
  }, [
    materialUvRect,
    isTextured,
    polygon,
    tileSize,
    layerElevation,
    context?.directionalLight,
    textureLighting,
    textureQuality,
    textureLeafSizing,
    textureImageRendering,
    textureBackend,
    textureProjection,
  ]);

  const renderedResult = isTextured ? texturedState?.result ?? null : solidRenderedResult;

  // Pure-JS fallback plan for Node SSR and pre-effect textured initial frame.
  const fallbackPlan = useMemo(
    () =>
      !materialUvRect && !renderedResult?.rendered[0]
        ? computeTextureAtlasPlanPublic(polygon, 0, {
            tileSize,
            layerElevation,
            directionalLight:
              textureLighting === "dynamic"
                ? undefined
                : worldDirectionalLightToCss(context?.directionalLight),
          })
        : null,
    [
      materialUvRect,
      renderedResult,
      polygon,
      tileSize,
      layerElevation,
      textureLighting,
      context?.directionalLight,
    ],
  );

  const domEventHandlers: React.DOMAttributes<Element> = {
    onClick: onClick as React.MouseEventHandler<Element> | undefined,
    onDoubleClick: onDoubleClick as React.MouseEventHandler<Element> | undefined,
    onMouseEnter: onMouseEnter as React.MouseEventHandler<Element> | undefined,
    onMouseLeave: onMouseLeave as React.MouseEventHandler<Element> | undefined,
    onMouseMove: onMouseMove as React.MouseEventHandler<Element> | undefined,
    onPointerDown: onPointerDown as React.PointerEventHandler<Element> | undefined,
    onPointerUp: onPointerUp as React.PointerEventHandler<Element> | undefined,
    onPointerEnter: onPointerEnter as React.PointerEventHandler<Element> | undefined,
    onPointerLeave: onPointerLeave as React.PointerEventHandler<Element> | undefined,
    onFocus: onFocus as React.FocusEventHandler<Element> | undefined,
    onBlur: onBlur as React.FocusEventHandler<Element> | undefined,
    onKeyDown: onKeyDown as React.KeyboardEventHandler<Element> | undefined,
  };

  const domAttrs = {
    id,
    tabIndex,
    role,
    "aria-label": ariaLabel,
    "aria-hidden": ariaHidden,
    ...Object.fromEntries(
      Object.entries(dataAttrs).filter(([k]) => k.startsWith("data-")),
    ),
    ...(data
      ? Object.fromEntries(
          Object.entries(data).map(([k, v]) => [`data-${k}`, String(v)]),
        )
      : {}),
  };

  const wrapperTransform = buildPolyWrapperTransform({ position, scale, rotation });

  const leafDomRef = useRef<HTMLElement | null>(null);
  const rawBorderShape =
    renderedResult?.rendered[0]?.element.style.getPropertyValue("border-shape") || "";
  const rawLeafCssText = renderedResult?.rendered[0]?.element.getAttribute("style") || "";
  useIsomorphicLayoutEffect(() => {
    syncLeafBorderShapeStyle(
      leafDomRef.current,
      rawBorderShape,
      rawLeafCssText,
      pointerEventsProp,
      styleProp as Record<string, unknown> | undefined,
    );
  }, [rawBorderShape, rawLeafCssText, pointerEventsProp, styleProp]);

  let front: React.ReactNode = null;

  if (materialUvRect && material && materialPlan) {
    const desc = buildDirectMaterialLeafDescriptor({
      plan: materialPlan,
      material,
      uvRect: materialUvRect,
      className,
      pointerEvents: pointerEventsProp ?? "auto",
      imageRendering: textureImageRendering,
    });
    front = (
      <i
        className={desc.className}
        style={{ ...(desc.style as CSSProperties), ...styleProp }}
        {...domEventHandlers}
        {...desc.dataAttrs}
        {...domAttrs}
      />
    );
  } else if (renderedResult?.rendered[0]) {
    const leafEl = renderedResult.rendered[0].element;
    const tag = leafEl.tagName.toLowerCase();
    const leafClass = leafEl.className.trim();
    const combinedClassName = [leafClass, className?.trim()].filter(Boolean).join(" ") || undefined;
    const leafStyle = readElementStyleRecord(leafEl, { camelCase: true }) as CSSProperties;
    const mergedStyle: CSSProperties = {
      ...leafStyle,
      pointerEvents: pointerEventsProp === "none" ? "none" : leafStyle.pointerEvents,
      ...styleProp,
    };
    const leafDataAttrs = readElementDataAttrs(leafEl);
    front = createElement(tag, {
      ref: leafDomRef,
      className: combinedClassName,
      style: mergedStyle,
      ...leafDataAttrs,
      ...domEventHandlers,
      ...domAttrs,
    });
  } else if (fallbackPlan) {
    const desc = buildFallbackLeafDescriptor({
      plan: fallbackPlan,
      polygon,
      isTextured,
      className,
      pointerEvents: pointerEventsProp,
    });
    front = createElement(desc.tag, {
      ref: leafDomRef,
      className: desc.className,
      style: { ...(desc.style as CSSProperties), ...styleProp },
      ...desc.dataAttrs,
      ...domEventHandlers,
      ...domAttrs,
    });
  }

  if (!front) return null;
  if (!wrapperTransform) return front;

  return (
    <div
      className="polycss-poly-wrapper"
      style={{
        transform: wrapperTransform,
        position: "absolute",
        transformStyle: "preserve-3d",
      }}
    >
      {front}
    </div>
  );
}

export const Poly = memo(PolyInner);
