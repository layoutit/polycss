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
import {
  buildDirectMaterialLeafDescriptor,
  buildFallbackLeafDescriptor,
  buildPolyWrapperTransform,
  isAxisAlignedRectUVs,
  readElementDataAttrs,
  readElementStyleRecord,
  syncLeafBorderShapeStyle,
} from "@layoutit/polycss/internal";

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
        const entry = next?.rendered[0];
        if (entry?.kind === "atlas") {
          next?.pagesReady?.then(
            () => {
              if (currentResult === next) atlasTick.value += 1;
            },
            () => {},
          );
        }
      },
      { immediate: true },
    );

    function syncBorderShape(): void {
      const leafEl = renderedResult.value?.rendered[0]?.element;
      if (!leafEl) return;
      const rawShapeTrigger =
        leafEl.style.getPropertyValue("border-shape")
        || (leafEl.classList.contains("polycss-corner-shape-solid") ? "corner-shape" : "");
      syncLeafBorderShapeStyle(
        leafDomRef.value,
        rawShapeTrigger,
        leafEl.getAttribute("style") || "",
        props.pointerEvents,
        attrs.style as Record<string, unknown> | undefined,
      );
    }

    onMounted(syncBorderShape);
    onUpdated(syncBorderShape);
    onBeforeUnmount(() => {
      currentResult?.dispose();
      currentResult = null;
    });

    return () => {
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

      const wrapperTransform = buildPolyWrapperTransform({
        position: props.position,
        scale: props.scale,
        rotation: props.rotation,
      });

      let front = null;
      if (materialUvRect.value && props.material && materialPlan.value) {
        const desc = buildDirectMaterialLeafDescriptor({
          plan: materialPlan.value,
          material: props.material,
          uvRect: materialUvRect.value,
          className: userClass,
          pointerEvents: props.pointerEvents,
          imageRendering: atlasTextureImageRendering.value,
        });
        front = h("i", {
          class: desc.className,
          style: { ...(desc.style as CSSProperties), ...userStyle },
          ...desc.dataAttrs,
          ...domAttrs,
        });
      } else if (renderedResult.value?.rendered[0]) {
        const leafEl = renderedResult.value.rendered[0].element;
        const tag = leafEl.tagName.toLowerCase();
        const leafClass = leafEl.className.trim();
        const combinedClass = [leafClass, userClass?.trim()].filter(Boolean).join(" ") || undefined;
        const leafStyle = readElementStyleRecord(leafEl);
        if (props.pointerEvents === "none") leafStyle["pointer-events"] = "none";
        const mergedStyle =
          userStyle && typeof userStyle === "object" ? { ...leafStyle, ...userStyle } : leafStyle;
        const leafDataAttrs = readElementDataAttrs(leafEl);
        front = h(tag, {
          ref: leafDomRef,
          class: combinedClass,
          style: mergedStyle,
          ...leafDataAttrs,
          ...domAttrs,
        });
      } else if (!materialUvRect.value) {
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
          const desc = buildFallbackLeafDescriptor({
            plan: fallbackPlan,
            polygon: polygon.value,
            isTextured,
            className: userClass,
            pointerEvents: props.pointerEvents,
          });
          const mergedStyle =
            userStyle && typeof userStyle === "object"
              ? { ...(desc.style as CSSProperties), ...userStyle }
              : (desc.style as CSSProperties);
          front = h(desc.tag, {
            ref: leafDomRef,
            class: desc.className,
            style: mergedStyle,
            ...desc.dataAttrs,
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
