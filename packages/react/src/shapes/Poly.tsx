import { createElement, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import type { CSSProperties } from "react";
import type {
  PolyMaterial,
  PolyTextureImageRendering,
  Polygon,
  Vec2,
} from "@layoutit/polycss-core";
import { worldDirectionalLightToCss } from "@layoutit/polycss-core";
import {
  computeTextureAtlasPlanPublic,
  renderPolygonsWithTextureAtlas,
  type RenderTextureAtlasResult,
  type TextureAtlasPlan,
} from "@layoutit/polycss/runtime";
import type { PolyProps } from "./types";

const useIsomorphicLayoutEffect = typeof document !== "undefined" ? useLayoutEffect : useEffect;

const DIRECT_TEXTURE_CSS_DECIMALS = 4;

function formatCssLength(value: number, decimals = DIRECT_TEXTURE_CSS_DECIMALS): string {
  const next = value.toFixed(decimals).replace(/\.?0+$/, "");
  return Number(next) === 0 || Object.is(Number(next), -0) ? "0" : `${next}px`;
}

function isAxisAlignedRectUVs(
  uvs: Vec2[],
): { u0: number; u1: number; v0: number; v1: number } | null {
  if (uvs.length !== 4) return null;
  const us = [...new Set(uvs.map((uv) => uv[0]))].sort((a, b) => a - b);
  const vs = [...new Set(uvs.map((uv) => uv[1]))].sort((a, b) => a - b);
  if (us.length !== 2 || vs.length !== 2) return null;
  const corners = new Set([
    `${us[0]},${vs[0]}`,
    `${us[0]},${vs[1]}`,
    `${us[1]},${vs[0]}`,
    `${us[1]},${vs[1]}`,
  ]);
  for (const uv of uvs) {
    if (!corners.has(`${uv[0]},${uv[1]}`)) return null;
  }
  return { u0: us[0]!, u1: us[1]!, v0: vs[0]!, v1: vs[1]! };
}

function cssPropToCamel(prop: string): string {
  if (prop.startsWith("--")) return prop;
  if (prop.startsWith("-webkit-")) {
    return "Webkit" + prop.slice(8).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
  }
  return prop.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

function readElementStyle(el: HTMLElement): CSSProperties {
  const out: Record<string, string> = {};
  const style = el.style;
  for (let i = 0; i < style.length; i += 1) {
    const prop = style[i]!;
    const val = style.getPropertyValue(prop);
    if (val) out[cssPropToCamel(prop)] = val;
  }
  return out as CSSProperties;
}

function readElementDataAttrs(el: HTMLElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const attr of Array.from(el.attributes)) {
    if (attr.name.startsWith("data-")) {
      out[attr.name] = attr.value;
    }
  }
  return out;
}

function MaterialDirectPoly({
  plan,
  material,
  uvRect,
  className,
  style: styleProp,
  domAttrs,
  domEventHandlers,
  pointerEvents = "auto",
  imageRendering,
}: {
  plan: TextureAtlasPlan;
  material: PolyMaterial;
  uvRect: { u0: number; u1: number; v0: number; v1: number };
  className?: string;
  style?: CSSProperties;
  domAttrs?: Record<string, unknown>;
  domEventHandlers?: React.DOMAttributes<Element>;
  pointerEvents?: "auto" | "none";
  imageRendering?: PolyTextureImageRendering;
}) {
  const { u0, u1, v0, v1 } = uvRect;
  const du = u1 - u0;
  const dv = v1 - v0;
  const sourceW = 1 / du;
  const sourceH = 1 / dv;
  const vMax = Math.max(v0, v1);
  const offsetX = u0 / du;
  const offsetY = (1 - vMax) / dv;

  const style: CSSProperties = {
    transform: `matrix3d(${plan.canonicalMatrix})`,
    backgroundImage: `url(${material.texture})`,
    backgroundSize: `${formatCssLength(sourceW)} ${formatCssLength(sourceH)}`,
    backgroundPosition: `${formatCssLength(-offsetX)} ${formatCssLength(-offsetY)}`,
    backgroundRepeat: "no-repeat",
    imageRendering: imageRendering === "pixelated" ? "pixelated" : undefined,
    pointerEvents: pointerEvents === "none" ? "none" : undefined,
    ...styleProp,
  };

  const dataAttrs = plan.polygon.data
    ? Object.fromEntries(
        Object.entries(plan.polygon.data).map(([k, v]) => [`data-${k}`, String(v)]),
      )
    : {};
  const elementClassName = className?.trim() || undefined;

  return (
    <i
      className={elementClassName}
      style={style}
      data-poly-index={plan.index}
      data-polycss-leaf="polygon"
      data-polycss-texture-backend="image"
      data-polycss-texture-ready="true"
      data-polycss-texture-image-rendering={imageRendering ?? "auto"}
      data-polycss-texture-projection="affine"
      data-polycss-texture-lighting="source"
      data-polycss-double-sided={plan.polygon.doubleSided ? "true" : undefined}
      {...domEventHandlers}
      {...dataAttrs}
      {...domAttrs}
    />
  );
}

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

  // Solid polygons are 100% synchronous with zero blob URLs; textured polygons
  // manage their async canvas/blob atlas inside an effect so React StrictMode
  // double-invocation cleanly cancels and recreates without revoking live URLs.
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
    // Only atlas <s> leaves mutate their background asynchronously after pagesReady.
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

  // Pure-JS fallback plan for Node SSR (no `document`) and the initial pre-effect
  // frame of textured polygons so `<Poly>` always emits valid deterministic markup.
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

  const transformParts: string[] = [];
  if (position) {
    transformParts.push(
      `translate3d(${position[0]}px, ${position[1]}px, ${position[2]}px)`,
    );
  }
  if (scale !== undefined) {
    if (typeof scale === "number") {
      if (scale !== 1) transformParts.push(`scale3d(${scale}, ${scale}, ${scale})`);
    } else {
      transformParts.push(`scale3d(${scale[0]}, ${scale[1]}, ${scale[2]})`);
    }
  }
  if (rotation) {
    if (rotation[0]) transformParts.push(`rotateX(${rotation[0]}deg)`);
    if (rotation[1]) transformParts.push(`rotateY(${rotation[1]}deg)`);
    if (rotation[2]) transformParts.push(`rotateZ(${rotation[2]}deg)`);
  }
  const wrapperTransform = transformParts.length > 0 ? transformParts.join(" ") : undefined;

  const leafDomRef = useRef<HTMLElement | null>(null);
  const rawBorderShape = renderedResult?.rendered[0]?.element.style.getPropertyValue("border-shape") || "";
  const rawLeafCssText = renderedResult?.rendered[0]?.element.getAttribute("style") || "";
  useIsomorphicLayoutEffect(() => {
    const el = leafDomRef.current;
    if (!el || !rawBorderShape) return;
    // Preserve exact engine cssText order (transform; border-shape; color)
    // and ensure non-standard `border-shape` survives React/happy-dom style syncing.
    el.setAttribute("style", rawLeafCssText);
    if (pointerEventsProp === "none") el.style.pointerEvents = "none";
    if (styleProp) Object.assign(el.style, styleProp);
  }, [rawBorderShape, rawLeafCssText, pointerEventsProp, styleProp]);

  let front: React.ReactNode = null;

  if (materialUvRect && material && materialPlan) {
    front = (
      <MaterialDirectPoly
        plan={materialPlan}
        material={material}
        uvRect={materialUvRect}
        className={className}
        style={styleProp}
        domAttrs={domAttrs}
        domEventHandlers={domEventHandlers}
        pointerEvents={pointerEventsProp ?? "auto"}
        imageRendering={textureImageRendering}
      />
    );
  } else if (renderedResult?.rendered[0]) {
    const leafEl = renderedResult.rendered[0].element;
    const tag = leafEl.tagName.toLowerCase();
    const leafClass = leafEl.className.trim();
    const combinedClassName = [leafClass, className?.trim()].filter(Boolean).join(" ") || undefined;
    const leafStyle = readElementStyle(leafEl);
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
    const tag = !isTextured && polygon.vertices.length === 4 ? "b" : "s";
    const mergedStyle: CSSProperties = {
      transform: `matrix3d(${fallbackPlan.canonicalMatrix})`,
      ...(!isTextured ? { backgroundColor: fallbackPlan.shadedColor } : {}),
      pointerEvents: pointerEventsProp === "none" ? "none" : undefined,
      ...styleProp,
    };
    front = createElement(tag, {
      ref: leafDomRef,
      className: className?.trim() || undefined,
      style: mergedStyle,
      "data-poly-index": "0",
      "data-polycss-leaf": "polygon",
      "data-polycss-double-sided": polygon.doubleSided ? "true" : undefined,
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
