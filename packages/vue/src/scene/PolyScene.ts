/**
 * PolyScene — thin Adopt-DOM Vue 3 binding over `@layoutit/polycss/runtime`.
 */
import {
  computed,
  defineComponent,
  h,
  inject,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  provide,
  ref,
  shallowRef,
  watch,
} from "vue";
import type { PropType } from "vue";
import type {
  CameraHandle,
  PolyAmbientLight,
  PolyDirectionalLight,
  PolyPointLight,
  PolyRenderStrategiesOption,
  PolySeamBleed,
  PolyTextureBackend,
  PolyTextureImageRendering,
  PolyTextureLeafSizing,
  PolyTextureLightingMode,
  PolyTextureProjection,
  Polygon,
} from "@layoutit/polycss-core";
import { DEFAULT_SEAM_BLEED } from "@layoutit/polycss-core";
import {
  createPolyScene,
  injectPolyBaseStyles,
  type PolyMeshHandle as RuntimeMeshHandle,
  type PolyOrthographicCameraHandle,
  type PolyPerspectiveCameraHandle,
  type PolySceneHandle,
  type PolyShadowOptions,
  type TextureQuality,
} from "@layoutit/polycss/runtime";
import { PolyCameraContextKey } from "../camera";
import { PolySceneContextKey } from "./sceneContext";

export interface PolySceneProps {
  polygons?: Polygon[];
  centerPolygons?: Polygon[];
  directionalLight?: PolyDirectionalLight;
  pointLights?: PolyPointLight[];
  ambientLight?: PolyAmbientLight;
  textureLighting?: PolyTextureLightingMode;
  textureQuality?: TextureQuality;
  textureLeafSizing?: PolyTextureLeafSizing;
  textureImageRendering?: PolyTextureImageRendering;
  textureBackend?: PolyTextureBackend;
  textureProjection?: PolyTextureProjection;
  seamBleed?: PolySeamBleed;
  strategies?: PolyRenderStrategiesOption;
  autoCenter?: boolean;
  shadow?: PolyShadowOptions;
  class?: string;
}

function adaptFallbackCamera(
  camera: CameraHandle,
): PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle {
  return {
    get state() { return camera.state; },
    update(next) { camera.update(next); },
    getStyle(input) { return camera.getStyle(input); },
    subscribe() { return () => {}; },
    type: "orthographic",
    perspectiveStyle: "none",
  };
}

export const PolyScene = defineComponent({
  name: "PolyScene",
  inheritAttrs: false,
  props: {
    polygons: { type: Array as PropType<Polygon[]>, default: undefined },
    centerPolygons: { type: Array as PropType<Polygon[]>, default: undefined },
    directionalLight: { type: Object as PropType<PolyDirectionalLight>, default: undefined },
    pointLights: { type: Array as PropType<PolyPointLight[]>, default: undefined },
    ambientLight: { type: Object as PropType<PolyAmbientLight>, default: undefined },
    textureLighting: { type: String as PropType<PolyTextureLightingMode>, default: "baked" },
    textureQuality: { type: [Number, String] as PropType<TextureQuality>, default: undefined },
    textureLeafSizing: { type: String as PropType<PolyTextureLeafSizing>, default: undefined },
    textureImageRendering: { type: String as PropType<PolyTextureImageRendering>, default: undefined },
    textureBackend: { type: String as PropType<PolyTextureBackend>, default: undefined },
    textureProjection: { type: String as PropType<PolyTextureProjection>, default: undefined },
    seamBleed: { type: [Number, String] as PropType<PolySeamBleed>, default: undefined },
    strategies: { type: Object as PropType<PolyRenderStrategiesOption>, default: undefined },
    autoCenter: { type: Boolean, default: false },
    shadow: { type: Object as PropType<PolyShadowOptions>, default: undefined },
    class: { type: String },
  },
  setup(props, { slots, attrs }) {
    const cameraCtx = inject(PolyCameraContextKey);
    if (!cameraCtx) {
      throw new Error("polycss: PolyScene must be used inside a PolyCamera.");
    }

    const {
      cameraRef,
      runtimeCameraRef,
      runtimeSceneRef,
      sceneElRef,
      cameraElRef,
      autoCenterOffset,
      applyTransformDirect,
    } = cameraCtx;

    const sceneElLocalRef = ref<HTMLElement | null>(null);
    const runtimeScene = shallowRef<PolySceneHandle | null>(null);
    let directMesh: RuntimeMeshHandle | null = null;

    let lastShadow: PolyShadowOptions | undefined;
    let lastShadowKey: string | undefined;
    const stableShadow = computed<PolyShadowOptions | undefined>(() => {
      const next = props.shadow;
      const key = next
        ? [
            next.color,
            next.opacity,
            next.lift,
            next.maxExtend,
            next.parametric,
            next.definition,
            next.dragDefinition,
            next.style,
            next.followAnimation,
          ].join("|")
        : "";
      if (key === lastShadowKey) return lastShadow;
      lastShadowKey = key;
      lastShadow = next;
      return next;
    });

    function syncDirectPolygons(): void {
      const scene = runtimeScene.value;
      const sceneEl = sceneElLocalRef.value;
      if (!scene || !sceneEl) return;
      const polys = props.polygons ?? [];
      if (polys.length === 0) {
        if (directMesh) {
          directMesh.remove();
          directMesh.dispose();
          directMesh = null;
        }
        return;
      }
      if (!directMesh) {
        directMesh = scene.add(
          { polygons: polys, objectUrls: [], warnings: [], dispose: () => {} },
          {
            wrapper: sceneEl,
            merge: true,
            excludeFromAutoCenter: true,
          },
        );
      } else {
        directMesh.setPolygons(polys, {
          merge: true,
          recomputeAutoCenter: false,
        });
      }
    }

    function syncCenterPolygons(): void {
      const scene = runtimeScene.value;
      if (!scene) return;
      const source =
        props.centerPolygons ?? (props.polygons && props.polygons.length > 0 ? props.polygons : null);
      scene.setCenterPolygons(source);
      autoCenterOffset.value = scene.getAutoCenterOffset();
      applyTransformDirect();
    }

    onMounted(() => {
      const sceneEl = sceneElLocalRef.value;
      if (!sceneEl) return;
      const doc = sceneEl.ownerDocument ?? (typeof document !== "undefined" ? document : undefined);
      if (doc) injectPolyBaseStyles(doc);
      const cameraEl = cameraElRef.value ?? sceneEl.parentElement ?? sceneEl;
      const host = cameraEl.parentElement ?? cameraEl;
      const runtimeCamera = runtimeCameraRef?.value ?? adaptFallbackCamera(cameraRef.value);

      const scene = createPolyScene(host, {
        camera: runtimeCamera,
        elements: { cameraEl, sceneEl },
        bakedLightPolicy: "auto",
        autoCenterSource: "explicit",
        groundShadowFallback: true,
        onAutoCenterOffsetChange: (offset) => {
          autoCenterOffset.value = offset;
        },
        directionalLight: props.directionalLight,
        pointLights: props.pointLights,
        ambientLight: props.ambientLight,
        textureLighting: props.textureLighting,
        textureQuality: props.textureQuality,
        textureLeafSizing: props.textureLeafSizing,
        textureImageRendering: props.textureImageRendering,
        textureBackend: props.textureBackend,
        textureProjection: props.textureProjection,
        seamBleed: props.seamBleed ?? DEFAULT_SEAM_BLEED,
        strategies: props.strategies,
        autoCenter: props.autoCenter,
        shadow: stableShadow.value,
      });

      if (runtimeSceneRef) runtimeSceneRef.value = scene;
      runtimeScene.value = scene;
      syncCenterPolygons();
      syncDirectPolygons();
    });

    onUpdated(() => {
      applyTransformDirect();
    });

    onBeforeUnmount(() => {
      if (directMesh) {
        directMesh.remove();
        directMesh.dispose();
        directMesh = null;
      }
      const scene = runtimeScene.value;
      if (scene) {
        if (runtimeSceneRef && runtimeSceneRef.value === scene) {
          runtimeSceneRef.value = null;
        }
        scene.destroy();
        runtimeScene.value = null;
      }
      sceneElRef.value = null;
    });

    watch(
      [
        () => props.directionalLight,
        () => props.pointLights,
        () => props.ambientLight,
        () => props.textureLighting,
        () => props.textureQuality,
        () => props.textureLeafSizing,
        () => props.textureImageRendering,
        () => props.textureBackend,
        () => props.textureProjection,
        () => props.seamBleed,
        () => props.strategies,
        () => props.autoCenter,
        () => stableShadow.value,
      ],
      () => {
        const scene = runtimeScene.value;
        if (!scene) return;
        scene.setOptions({
          directionalLight: props.directionalLight,
          pointLights: props.pointLights,
          ambientLight: props.ambientLight,
          textureLighting: props.textureLighting,
          textureQuality: props.textureQuality,
          textureLeafSizing: props.textureLeafSizing,
          textureImageRendering: props.textureImageRendering,
          textureBackend: props.textureBackend,
          textureProjection: props.textureProjection,
          seamBleed: props.seamBleed ?? DEFAULT_SEAM_BLEED,
          strategies: props.strategies,
          autoCenter: props.autoCenter,
          shadow: stableShadow.value,
        });
        applyTransformDirect();
      },
      { flush: "sync" },
    );

    watch(
      [() => props.centerPolygons, () => props.polygons, () => props.autoCenter],
      () => {
        syncCenterPolygons();
      },
      { flush: "sync" },
    );

    watch(
      () => props.polygons,
      () => {
        syncDirectPolygons();
      },
      { flush: "sync" },
    );

    const sceneCtxValue = computed(() => ({
      runtimeScene,
      textureLighting: props.textureLighting,
      directionalLight: props.directionalLight,
      pointLights: props.pointLights,
      ambientLight: props.ambientLight,
      strategies: props.strategies,
      seamBleed: props.seamBleed ?? DEFAULT_SEAM_BLEED,
      textureQuality: props.textureQuality,
      textureLeafSizing: props.textureLeafSizing,
      textureImageRendering: props.textureImageRendering,
      textureBackend: props.textureBackend,
      textureProjection: props.textureProjection,
      shadow: stableShadow.value,
      sceneEl: sceneElLocalRef,
    }));
    provide(PolySceneContextKey, sceneCtxValue);

    return () => {
      const computedClass = `polycss-scene${props.class ? ` ${props.class}` : ""}`;
      return h(
        "div",
        {
          ...attrs,
          ref: (el: unknown) => {
            const htmlEl = el instanceof HTMLElement ? el : null;
            sceneElRef.value = htmlEl;
            sceneElLocalRef.value = htmlEl;
          },
          class: computedClass,
          "data-polycss-lighting": props.textureLighting,
          "aria-hidden": "true",
        },
        slots.default?.(),
      );
    };
  },
});
