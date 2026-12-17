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

const SYNCED_SHAPE_PROP_RE = /^(?:border-shape|(?:corner|border)-(?:top|bottom)-(?:left|right)-(?:shape|radius))$/;
const SYNCED_SHAPE_PROPS = new WeakMap<HTMLElement, Set<string>>();

function parseSyncedShapeDeclarations(rawCssText: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!rawCssText) return out;
  for (const part of rawCssText.split(";")) {
    const colon = part.indexOf(":");
    if (colon <= 0) continue;
    const prop = part.slice(0, colon).trim().toLowerCase();
    if (!SYNCED_SHAPE_PROP_RE.test(prop)) continue;
    const val = part.slice(colon + 1).trim();
    if (val) out.set(prop, val);
  }
  return out;
}

function userOverridesStyleProp(userStyle: unknown, prop: string): boolean {
  if (!userStyle) return false;
  if (typeof userStyle === "string") {
    for (const part of userStyle.split(";")) {
      const colon = part.indexOf(":");
      if (colon > 0 && part.slice(0, colon).trim().toLowerCase() === prop) return true;
    }
    return false;
  }
  if (Array.isArray(userStyle)) {
    return userStyle.some((entry) => userOverridesStyleProp(entry, prop));
  }
  if (typeof userStyle === "object") {
    const record = userStyle as Record<string, unknown>;
    return record[prop] !== undefined || record[cssPropToCamel(prop)] !== undefined;
  }
  return false;
}

function stripInlineStyleProps(styleAttr: string, props: ReadonlySet<string>): string {
  const kept: string[] = [];
  for (const part of styleAttr.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(":");
    if (colon > 0 && props.has(trimmed.slice(0, colon).trim().toLowerCase())) {
      continue;
    }
    kept.push(trimmed);
  }
  return kept.join(";");
}

function applyUserStyleFallback(el: HTMLElement, userStyle: unknown): void {
  if (!userStyle) return;
  if (typeof userStyle === "string") {
    for (const part of userStyle.split(";")) {
      const colon = part.indexOf(":");
      if (colon <= 0) continue;
      const prop = part.slice(0, colon).trim();
      const val = part.slice(colon + 1).trim();
      if (prop && val) el.style.setProperty(prop, val);
    }
    return;
  }
  if (Array.isArray(userStyle)) {
    for (const entry of userStyle) applyUserStyleFallback(el, entry);
    return;
  }
  if (typeof userStyle === "object") {
    for (const [key, value] of Object.entries(userStyle as Record<string, unknown>)) {
      if (value === undefined || value === null) continue;
      if (key.startsWith("--") || key.includes("-")) {
        el.style.setProperty(key, String(value));
      } else {
        (el.style as unknown as Record<string, unknown>)[key] = value;
      }
    }
  }
}

/**
 * Sync raw CSS shape declarations (`border-shape`, `corner-*-shape`, and
 * 2-value `%` `border-*-radius`) that frameworks or happy-dom can drop during
 * style object reconciliation, preserving user/framework styles (including
 * CSS custom properties and Vue string/array/kebab styles) and cleaning up
 * out-of-band shape properties if the reused element switches strategy.
 */
export function syncLeafBorderShapeStyle(
  el: HTMLElement | null,
  rawBorderShape: string,
  rawLeafCssText: string,
  pointerEvents?: "auto" | "none",
  userStyle?: unknown,
): void {
  if (!el) return;
  const prevSynced = SYNCED_SHAPE_PROPS.get(el);
  const nextDecls = rawBorderShape
    ? parseSyncedShapeDeclarations(rawLeafCssText)
    : new Map<string, string>();

  const toRemove = new Set<string>();
  if (prevSynced) {
    for (const prop of prevSynced) {
      if (!nextDecls.has(prop) && !userOverridesStyleProp(userStyle, prop)) {
        el.style.removeProperty(prop);
        toRemove.add(prop);
      }
    }
  }

  if (!rawBorderShape) {
    if (toRemove.size > 0) {
      const currentAttr = el.getAttribute("style") ?? "";
      const stripped = stripInlineStyleProps(currentAttr, toRemove);
      if (stripped !== currentAttr) {
        if (stripped) el.setAttribute("style", stripped);
        else el.removeAttribute("style");
      }
    }
    SYNCED_SHAPE_PROPS.delete(el);
    return;
  }

  if (rawBorderShape !== "corner-shape") {
    // `border-shape` leaves keep the exact canonical rawLeafCssText order
    // (transform;border-shape;color) while preserving framework-resolved user
    // styles (e.g. React unitless px values, custom properties, Vue strings).
    const existingAttr = el.getAttribute("style") ?? "";
    const preservedUserDecls: Array<[string, string]> = [];
    if (userStyle && existingAttr) {
      for (const part of existingAttr.split(";")) {
        const colon = part.indexOf(":");
        if (colon <= 0) continue;
        const prop = part.slice(0, colon).trim().toLowerCase();
        const val = part.slice(colon + 1).trim();
        if (prop && val && userOverridesStyleProp(userStyle, prop)) {
          preservedUserDecls.push([prop, val]);
        }
      }
    }
    el.setAttribute("style", rawLeafCssText);
    if (pointerEvents === "none") el.style.pointerEvents = "none";
    if (preservedUserDecls.length > 0) {
      for (const [prop, val] of preservedUserDecls) {
        el.style.setProperty(prop, val);
      }
    } else {
      applyUserStyleFallback(el, userStyle);
    }
    const applied = new Set<string>(nextDecls.keys());
    applied.add("border-shape");
    SYNCED_SHAPE_PROPS.set(el, applied);
    return;
  }

  const applied = new Set<string>();
  const rawFallback: Array<[string, string]> = [];
  for (const [prop, val] of nextDecls) {
    if (userOverridesStyleProp(userStyle, prop)) continue;
    applied.add(prop);
    if (el.style.getPropertyValue(prop).trim() !== val) {
      el.style.setProperty(prop, val);
    }
    if (el.style.getPropertyValue(prop).trim() !== val) {
      rawFallback.push([prop, val]);
    }
  }

  if (toRemove.size > 0 || rawFallback.length > 0) {
    const stripSet = new Set<string>(toRemove);
    for (const [prop] of rawFallback) stripSet.add(prop);
    const currentAttr = el.getAttribute("style") ?? "";
    const stripped = stripInlineStyleProps(currentAttr, stripSet);
    const additions = rawFallback.map(([prop, val]) => `${prop}:${val}`).join(";");
    const nextAttr = stripped && additions
      ? `${stripped};${additions}`
      : stripped || additions;
    if (nextAttr !== currentAttr) {
      if (nextAttr) {
        el.setAttribute("style", nextAttr);
      } else {
        el.removeAttribute("style");
      }
    }
  }

  if (pointerEvents === "none" && el.style.pointerEvents !== "none") {
    el.style.pointerEvents = "none";
  }

  if (applied.size > 0) {
    SYNCED_SHAPE_PROPS.set(el, applied);
  } else {
    SYNCED_SHAPE_PROPS.delete(el);
  }
}
