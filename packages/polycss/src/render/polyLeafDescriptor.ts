/**
 * Shared standalone `<Poly>` leaf-descriptor helpers.
 *
 * Used by `@layoutit/polycss-react` (`Poly.tsx`) and `@layoutit/polycss-vue`
 * (`Poly.ts`) so direct-texture UV positioning, SSR fallback style assembly,
 * wrapper transforms, and DOM leaf style/data-attr reflection live in one place.
 */
import type {
  PolyMaterial,
  PolyTextureImageRendering,
  Polygon,
  Vec2,
  Vec3,
} from "@layoutit/polycss-core";
import { formatCssLength } from "@layoutit/polycss-core";
import type { TextureAtlasPlan } from "./textureAtlas";

const DIRECT_TEXTURE_CSS_DECIMALS = 4;

export interface PolyUvRect {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

export function isAxisAlignedRectUVs(uvs: Vec2[]): PolyUvRect | null {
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

export function cssPropToCamel(prop: string): string {
  if (prop.startsWith("--")) return prop;
  if (prop.startsWith("-webkit-")) {
    return "Webkit" + prop.slice(7).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
  }
  return prop.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

export function readElementStyleRecord(
  el: HTMLElement,
  options?: { camelCase?: boolean },
): Record<string, string> {
  const camelCase = options?.camelCase ?? false;
  const out: Record<string, string> = {};
  const style = el.style;
  for (let i = 0; i < style.length; i += 1) {
    const prop = style[i]!;
    const val = style.getPropertyValue(prop);
    if (val) out[camelCase ? cssPropToCamel(prop) : prop] = val;
  }
  return out;
}

export function readElementDataAttrs(el: HTMLElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const attr of Array.from(el.attributes)) {
    if (attr.name.startsWith("data-")) {
      out[attr.name] = attr.value;
    }
  }
  return out;
}

export interface DirectMaterialLeafDescriptor {
  className: string | undefined;
  style: Record<string, string | undefined>;
  dataAttrs: Record<string, string | undefined>;
}

export function buildDirectMaterialLeafDescriptor(opts: {
  plan: TextureAtlasPlan;
  material: PolyMaterial;
  uvRect: PolyUvRect;
  className?: string;
  pointerEvents?: "auto" | "none";
  imageRendering?: PolyTextureImageRendering;
}): DirectMaterialLeafDescriptor {
  const { plan, material, uvRect, className, pointerEvents = "auto", imageRendering } = opts;
  const { u0, u1, v0, v1 } = uvRect;
  const du = u1 - u0;
  const dv = v1 - v0;
  const sourceW = 1 / du;
  const sourceH = 1 / dv;
  const vMax = Math.max(v0, v1);
  const offsetX = u0 / du;
  const offsetY = (1 - vMax) / dv;

  const style: Record<string, string | undefined> = {
    transform: `matrix3d(${plan.canonicalMatrix})`,
    backgroundImage: `url(${material.texture})`,
    backgroundSize: `${formatCssLength(sourceW, DIRECT_TEXTURE_CSS_DECIMALS)} ${formatCssLength(sourceH, DIRECT_TEXTURE_CSS_DECIMALS)}`,
    backgroundPosition: `${formatCssLength(-offsetX, DIRECT_TEXTURE_CSS_DECIMALS)} ${formatCssLength(-offsetY, DIRECT_TEXTURE_CSS_DECIMALS)}`,
    backgroundRepeat: "no-repeat",
    imageRendering: imageRendering === "pixelated" ? "pixelated" : undefined,
    pointerEvents: pointerEvents === "none" ? "none" : undefined,
  };

  const polygonDataAttrs = plan.polygon.data
    ? Object.fromEntries(
        Object.entries(plan.polygon.data).map(([k, v]) => [`data-${k}`, String(v)]),
      )
    : {};

  const dataAttrs: Record<string, string | undefined> = {
    "data-poly-index": String(plan.index),
    "data-polycss-leaf": "polygon",
    "data-polycss-texture-backend": "image",
    "data-polycss-texture-ready": "true",
    "data-polycss-texture-image-rendering": imageRendering ?? "auto",
    "data-polycss-texture-projection": "affine",
    "data-polycss-texture-lighting": "source",
    "data-polycss-double-sided": plan.polygon.doubleSided ? "true" : undefined,
    ...polygonDataAttrs,
  };

  return {
    className: className?.trim() || undefined,
    style,
    dataAttrs,
  };
}

export interface FallbackLeafDescriptor {
  tag: "b" | "s";
  className: string | undefined;
  style: Record<string, string | undefined>;
  dataAttrs: Record<string, string | undefined>;
}

export function buildFallbackLeafDescriptor(opts: {
  plan: TextureAtlasPlan;
  polygon: Polygon;
  isTextured: boolean;
  className?: string;
  pointerEvents?: "auto" | "none";
}): FallbackLeafDescriptor {
  const { plan, polygon, isTextured, className, pointerEvents } = opts;
  const tag = !isTextured && polygon.vertices.length === 4 ? "b" : "s";
  const style: Record<string, string | undefined> = {
    transform: `matrix3d(${plan.canonicalMatrix})`,
    ...(!isTextured ? { backgroundColor: plan.shadedColor } : {}),
    pointerEvents: pointerEvents === "none" ? "none" : undefined,
  };
  const dataAttrs: Record<string, string | undefined> = {
    "data-poly-index": "0",
    "data-polycss-leaf": "polygon",
    "data-polycss-double-sided": polygon.doubleSided ? "true" : undefined,
  };
  return {
    tag,
    className: className?.trim() || undefined,
    style,
    dataAttrs,
  };
}

export function buildPolyWrapperTransform(opts: {
  position?: Vec3;
  scale?: number | Vec3;
  rotation?: Vec3;
}): string | undefined {
  const { position, scale, rotation } = opts;
  const parts: string[] = [];
  if (position) {
    parts.push(`translate3d(${position[0]}px, ${position[1]}px, ${position[2]}px)`);
  }
  if (scale !== undefined) {
    if (typeof scale === "number") {
      if (scale !== 1) parts.push(`scale3d(${scale}, ${scale}, ${scale})`);
    } else {
      parts.push(`scale3d(${scale[0]}, ${scale[1]}, ${scale[2]})`);
    }
  }
  if (rotation) {
    if (rotation[0]) parts.push(`rotateX(${rotation[0]}deg)`);
    if (rotation[1]) parts.push(`rotateY(${rotation[1]}deg)`);
    if (rotation[2]) parts.push(`rotateZ(${rotation[2]}deg)`);
  }
  return parts.length > 0 ? parts.join(" ") : undefined;
}

/**
 * Re-apply raw engine cssText when a leaf uses CSS `border-shape`, which
 * frameworks and happy-dom can strip during style object syncing.
 */
export function syncLeafBorderShapeStyle(
  el: HTMLElement | null,
  rawBorderShape: string,
  rawLeafCssText: string,
  pointerEvents?: "auto" | "none",
  userStyle?: Record<string, unknown>,
): void {
  if (!el || !rawBorderShape) return;
  el.setAttribute("style", rawLeafCssText);
  if (pointerEvents === "none") el.style.pointerEvents = "none";
  if (userStyle && typeof userStyle === "object") {
    Object.assign(el.style, userStyle);
  }
}
