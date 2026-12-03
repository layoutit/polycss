/**
 * Poly — Vue 3 single-polygon component powered by `@layoutit/polycss/runtime`.
 */
import {
  computed,
  defineComponent,
  h,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  ref,
  watch,
} from "vue";
import type { CSSProperties, PropType } from "vue";
import type {
  PolyDirectionalLight,
  PolyMaterial,
  PolyTextureBackend,
  PolyTextureImageRendering,
  PolyTextureImageSource,
  PolyTextureLeafSizing,
  PolyTextureLightingMode,
  PolyTexturePresentation,
  PolyTextureProjection,
  Polygon,
  Vec2,
  Vec3,
} from "@layoutit/polycss-core";
import { worldDirectionalLightToCss } from "@layoutit/polycss-core";
import {
  computeTextureAtlasPlanPublic,
  renderPolygonsWithTextureAtlas,
  type RenderTextureAtlasResult,
  type TextureAtlasPlan,
  type TextureQuality,
} from "@layoutit/polycss/runtime";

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

function readElementStyleRecord(el: HTMLElement): Record<string, string> {
  const out: Record<string, string> = {};
  const style = el.style;
  for (let i = 0; i < style.length; i += 1) {
    const prop = style[i]!;
    const val = style.getPropertyValue(prop);
    if (val) out[prop] = val;
  }
  return out;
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

function renderMaterialDirectPoly({
  plan,
  material,
  uvRect,
  className,
  style: styleProp,
  domAttrs,
  pointerEvents = "auto",
  imageRendering,
}: {
  plan: TextureAtlasPlan;
  material: PolyMaterial;
  uvRect: { u0: number; u1: number; v0: number; v1: number };
  className?: string;
  style?: CSSProperties;
  domAttrs?: Record<string, unknown>;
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

  return h("i", {
    class: elementClassName,
    style,
    "data-poly-index": String(plan.index),
    "data-polycss-leaf": "polygon",
    "data-polycss-texture-backend": "image",
    "data-polycss-texture-ready": "true",
    "data-polycss-texture-image-rendering": imageRendering ?? "auto",
    "data-polycss-texture-projection": "affine",
    "data-polycss-texture-lighting": "source",
    "data-polycss-double-sided": plan.polygon.doubleSided ? "true" : undefined,
    ...dataAttrs,
    ...domAttrs,
  });
}

export interface PolyContext {
  tileSize?: number;
  layerElevation?: number;
  directionalLight?: PolyDirectionalLight;
  textureLighting?: PolyTextureLightingMode;
  textureQuality?: TextureQuality;
  textureLeafSizing?: PolyTextureLeafSizing;
  textureImageRendering?: PolyTextureImageRendering;
  textureBackend?: PolyTextureBackend;
  textureProjection?: PolyTextureProjection;
  [key: string]: unknown;
}

export interface PolyProps {
  vertices: Vec3[];
  color?: string;
  texture?: string;
  textureImageSource?: PolyTextureImageSource;
  texturePresentation?: PolyTexturePresentation;
  uvs?: Vec2[];
  data?: Record<string, string | number | boolean>;
  doubleSided?: boolean;
  material?: PolyMaterial;
  position?: Vec3;
  scale?: number | Vec3;
  rotation?: Vec3;
  context?: PolyContext;
  textureLighting?: PolyTextureLightingMode;
  textureQuality?: TextureQuality;
  textureLeafSizing?: PolyTextureLeafSizing;
  textureImageRendering?: PolyTextureImageRendering;
  textureBackend?: PolyTextureBackend;
  textureProjection?: PolyTextureProjection;
  baseColor?: string;
  pointerEvents?: "auto" | "none";
}

export const Poly = defineComponent({
  name: "Poly",
  inheritAttrs: false,
  props: {
    vertices: { type: Array as PropType<Vec3[]>, required: true },
    color: { type: String },
    texture: { type: String },
    textureImageSource: { type: Object as PropType<PolyTextureImageSource>, default: undefined },
    texturePresentation: { type: Object as PropType<PolyTexturePresentation>, default: undefined },
    uvs: { type: Array as PropType<Vec2[]>, default: undefined },
    data: { type: Object as PropType<Record<string, string | number | boolean>>, default: undefined },
    doubleSided: { type: Boolean, default: undefined },
    material: { type: Object as PropType<PolyMaterial>, default: undefined },
    position: { type: Array as unknown as PropType<Vec3>, default: undefined },
    scale: { type: [Number, Array] as unknown as PropType<number | Vec3>, default: undefined },
    rotation: { type: Array as unknown as PropType<Vec3>, default: undefined },
    textureLighting: { type: String as PropType<PolyTextureLightingMode>, default: undefined },
    textureQuality: { type: [Number, String] as PropType<TextureQuality>, default: undefined },
    textureLeafSizing: { type: String as PropType<PolyTextureLeafSizing>, default: undefined },
    textureImageRendering: { type: String as PropType<PolyTextureImageRendering>, default: undefined },
    textureBackend: { type: String as PropType<PolyTextureBackend>, default: undefined },
    textureProjection: { type: String as PropType<PolyTextureProjection>, default: undefined },
    context: { type: Object as PropType<PolyContext>, default: undefined },
    baseColor: { type: String },
    pointerEvents: { type: String as PropType<"auto" | "none">, default: "auto" },
  },
  setup(props, { attrs }) {
    const atlasTextureLighting = computed<PolyTextureLightingMode>(
      () => props.textureLighting ?? props.context?.textureLighting ?? "baked",
    );
    const atlasTextureQuality = computed(() => props.textureQuality ?? props.context?.textureQuality);
    const atlasTextureLeafSizing = computed(() => props.textureLeafSizing ?? props.context?.textureLeafSizing);
    const atlasTextureImageRendering = computed(() => props.textureImageRendering ?? props.context?.textureImageRendering);
    const atlasTextureBackend = computed(() => props.textureBackend ?? props.context?.textureBackend);
    const atlasTextureProjection = computed(() => props.textureProjection ?? props.context?.textureProjection);
    const effectiveTexture = computed(() => props.material?.texture ?? props.texture);

    const materialUvRect = computed(() =>
      props.material && props.uvs ? isAxisAlignedRectUVs(props.uvs) : null,
    );

    const polygon = computed<Polygon>(() => ({
      vertices: props.vertices,
      color: props.baseColor ?? props.color,
      texture: effectiveTexture.value,
      textureImageSource: props.textureImageSource,
      texturePresentation: props.texturePresentation,
      uvs: props.uvs,
      data: props.data,
      doubleSided: props.doubleSided,
      material: props.material,
    }));

    const materialPlan = computed<TextureAtlasPlan | null>(() => {
      if (!materialUvRect.value) return null;
      const tileSize = props.context?.tileSize ?? 50;
      return computeTextureAtlasPlanPublic(polygon.value, 0, {
        tileSize,
        layerElevation: props.context?.layerElevation ?? tileSize,
        directionalLight: props.context?.directionalLight,
      });
    });

    const atlasTick = ref(0);
    let currentResult: RenderTextureAtlasResult | null = null;
    const leafDomRef = ref<HTMLElement | null>(null);

    const renderedResult = computed<RenderTextureAtlasResult | null>(() => {
      if (materialUvRect.value) return null;
      const tileSize = props.context?.tileSize ?? 50;
      return renderPolygonsWithTextureAtlas([polygon.value], {
        tileSize,
        layerElevation: props.context?.layerElevation ?? tileSize,
        directionalLight:
          atlasTextureLighting.value === "dynamic"
            ? undefined
            : worldDirectionalLightToCss(props.context?.directionalLight),
        textureLighting: atlasTextureLighting.value,
        textureQuality: atlasTextureQuality.value,
        textureLeafSizing: atlasTextureLeafSizing.value,
        textureImageRendering: atlasTextureImageRendering.value,
        textureBackend: atlasTextureBackend.value,
        textureProjection: atlasTextureProjection.value,
      });
    });

    watch(
      renderedResult,
      (next, prev) => {
        if (prev && prev !== next) prev.dispose();
        currentResult = next;
        const leaf = next?.rendered[0]?.element;
        if (leaf && leaf.tagName.toLowerCase() === "s") {
          next?.pagesReady?.then(() => {
            if (currentResult === next) atlasTick.value += 1;
          });
        }
      },
      { immediate: true },
    );

    function syncBorderShape(): void {
      const el = leafDomRef.value;
      const leafEl = renderedResult.value?.rendered[0]?.element;
      if (!el || !leafEl) return;
      const rawBorderShape = leafEl.style.getPropertyValue("border-shape");
      if (!rawBorderShape) return;
      const rawCssText = leafEl.getAttribute("style") || "";
      el.setAttribute("style", rawCssText);
      if (props.pointerEvents === "none") el.style.pointerEvents = "none";
      const userStyle = attrs.style as CSSProperties | undefined;
      if (userStyle && typeof userStyle === "object") Object.assign(el.style, userStyle);
    }

    onMounted(syncBorderShape);
    onUpdated(syncBorderShape);
    onBeforeUnmount(() => {
      currentResult?.dispose();
      currentResult = null;
    });

    return () => {
      // Touch reactive tick so async atlas page URLs re-render.
      void atlasTick.value;

      const userClass = typeof attrs.class === "string" ? attrs.class : undefined;
      const userStyle = attrs.style as CSSProperties | undefined;
      const domAttrs: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "class" || k === "style") continue;
        domAttrs[k] = v;
      }
      if (props.data) {
        for (const [k, v] of Object.entries(props.data)) {
          domAttrs[`data-${k}`] = String(v);
        }
      }

      const transformParts: string[] = [];
      if (props.position) {
        transformParts.push(
          `translate3d(${props.position[0]}px, ${props.position[1]}px, ${props.position[2]}px)`,
        );
      }
      if (props.scale !== undefined) {
        if (typeof props.scale === "number") {
          if (props.scale !== 1) {
            transformParts.push(`scale3d(${props.scale}, ${props.scale}, ${props.scale})`);
          }
        } else {
          transformParts.push(
            `scale3d(${props.scale[0]}, ${props.scale[1]}, ${props.scale[2]})`,
          );
        }
      }
      if (props.rotation) {
        if (props.rotation[0]) transformParts.push(`rotateX(${props.rotation[0]}deg)`);
        if (props.rotation[1]) transformParts.push(`rotateY(${props.rotation[1]}deg)`);
        if (props.rotation[2]) transformParts.push(`rotateZ(${props.rotation[2]}deg)`);
      }
      const wrapperTransform = transformParts.length > 0 ? transformParts.join(" ") : undefined;

      let front = null;
      if (materialUvRect.value && props.material && materialPlan.value) {
        front = renderMaterialDirectPoly({
          plan: materialPlan.value,
          material: props.material,
          uvRect: materialUvRect.value,
          className: userClass,
          style: userStyle,
          domAttrs,
          pointerEvents: props.pointerEvents,
          imageRendering: atlasTextureImageRendering.value,
        });
      } else if (renderedResult.value?.rendered[0]) {
        const leafEl = renderedResult.value.rendered[0].element;
        const tag = leafEl.tagName.toLowerCase();
        const leafClass = leafEl.className.trim();
        const combinedClass = [leafClass, userClass?.trim()].filter(Boolean).join(" ") || undefined;
        const leafStyle = readElementStyleRecord(leafEl);
        if (props.pointerEvents === "none") leafStyle["pointer-events"] = "none";
        const mergedStyle = userStyle && typeof userStyle === "object"
          ? { ...leafStyle, ...userStyle }
          : leafStyle;
        const leafDataAttrs = readElementDataAttrs(leafEl);
        front = h(tag, {
          ref: leafDomRef,
          class: combinedClass,
          style: mergedStyle,
          ...leafDataAttrs,
          ...domAttrs,
        });
      } else if (!materialUvRect.value) {
        // Pure-JS fallback for Node SSR (when `document` is unavailable).
        const tileSize = props.context?.tileSize ?? 50;
        const fallbackPlan = computeTextureAtlasPlanPublic(polygon.value, 0, {
          tileSize,
          layerElevation: props.context?.layerElevation ?? tileSize,
          directionalLight:
            atlasTextureLighting.value === "dynamic"
              ? undefined
              : worldDirectionalLightToCss(props.context?.directionalLight),
        });
        if (fallbackPlan) {
          const isTextured = Boolean(effectiveTexture.value || props.textureImageSource);
          const tag = !isTextured && polygon.value.vertices.length === 4 ? "b" : "s";
          const fallbackStyle: Record<string, string> = {
            transform: `matrix3d(${fallbackPlan.canonicalMatrix})`,
          };
          if (!isTextured) fallbackStyle["background-color"] = fallbackPlan.shadedColor;
          if (props.pointerEvents === "none") fallbackStyle["pointer-events"] = "none";
          const mergedStyle = userStyle && typeof userStyle === "object"
            ? { ...fallbackStyle, ...userStyle }
            : fallbackStyle;
          front = h(tag, {
            ref: leafDomRef,
            class: userClass?.trim() || undefined,
            style: mergedStyle,
            "data-poly-index": "0",
            "data-polycss-leaf": "polygon",
            "data-polycss-double-sided": polygon.value.doubleSided ? "true" : undefined,
            ...domAttrs,
          });
        }
      }

      if (!front) return null;
      if (!wrapperTransform) return front;

      return h(
        "div",
        {
          class: "polycss-poly-wrapper",
          style: {
            transform: wrapperTransform,
            position: "absolute",
            transformStyle: "preserve-3d",
          },
        },
        [front],
      );
    };
  },
});
