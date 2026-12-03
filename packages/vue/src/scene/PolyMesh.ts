/**
 * PolyMesh — thin Adopt-DOM Vue 3 binding over `@layoutit/polycss/runtime`.
 */
import {
  computed,
  defineComponent,
  h,
  inject,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import type { CSSProperties, PropType, SlotsType } from "vue";
import type {
  MeshResolution,
  ParseResult,
  PolySeamBleed,
  PolyTextureBackend,
  PolyTextureImageRendering,
  PolyTextureLeafSizing,
  PolyTextureLightingMode,
  PolyTextureProjection,
  Polygon,
  Vec3,
} from "@layoutit/polycss-core";
import { buildPolyMeshTransform } from "@layoutit/polycss-core";
import {
  renderPolygonsWithTextureAtlas,
  type PolyMeshHandle as RuntimeMeshHandle,
  type TextureQuality,
} from "@layoutit/polycss/runtime";
import type { UseMeshOptions } from "./useMesh";
import { useSceneContextValue } from "./sceneContext";
import { PolyCameraContextKey } from "../camera";
import {
  registerMeshElement,
  unregisterMeshElement,
  type InteractionProps,
  type PolyEventHandler,
  type PolyMeshHandle,
} from "./events";
import { recenterPolygons, useMeshGeometry } from "./mesh/useMeshGeometry";
import { useMeshEvents } from "./mesh/useMeshEvents";

export interface PolyMeshProps extends InteractionProps {
  id?: string;
  src?: string;
  mtl?: string;
  polygons?: Polygon[];
  voxelSource?: ParseResult["voxelSource"];
  autoCenter?: boolean;
  excludeFromAutoCenter?: boolean;
  textureLighting?: PolyTextureLightingMode;
  textureQuality?: TextureQuality;
  textureLeafSizing?: PolyTextureLeafSizing;
  textureImageRendering?: PolyTextureImageRendering;
  textureBackend?: PolyTextureBackend;
  textureProjection?: PolyTextureProjection;
  seamBleed?: PolySeamBleed;
  atomicAtlas?: boolean;
  onFrameReady?: () => void;
  castShadow?: boolean;
  receiveShadow?: boolean;
  shadowDefinition?: number;
  merge?: boolean;
  meshResolution?: MeshResolution;
  parseOptions?: UseMeshOptions;
  class?: string;
  position?: Vec3;
  scale?: number | Vec3;
  rotation?: Vec3;
}

const RESOLVED_PROMISE = Promise.resolve();

export const PolyMesh = defineComponent({
  name: "PolyMesh",
  inheritAttrs: false,
  slots: Object as SlotsType<{
    default?: Record<string, never>;
    polygon?: { polygon: Polygon; index: number };
    fallback?: Record<string, never>;
    error?: { error: unknown };
  }>,
  props: {
    id: { type: String, default: undefined },
    src: { type: String, default: undefined },
    mtl: { type: String, default: undefined },
    polygons: { type: Array as PropType<Polygon[]>, default: undefined },
    voxelSource: { type: Object as PropType<ParseResult["voxelSource"]>, default: undefined },
    autoCenter: { type: Boolean, default: false },
    excludeFromAutoCenter: { type: Boolean, default: false },
    textureLighting: { type: String as PropType<PolyTextureLightingMode>, default: undefined },
    textureQuality: { type: [Number, String] as PropType<TextureQuality>, default: undefined },
    textureLeafSizing: { type: String as PropType<PolyTextureLeafSizing>, default: undefined },
    textureImageRendering: { type: String as PropType<PolyTextureImageRendering>, default: undefined },
    textureBackend: { type: String as PropType<PolyTextureBackend>, default: undefined },
    textureProjection: { type: String as PropType<PolyTextureProjection>, default: undefined },
    seamBleed: { type: [Number, String] as PropType<PolySeamBleed>, default: undefined },
    atomicAtlas: { type: Boolean as PropType<boolean>, default: false },
    onFrameReady: { type: Function as PropType<() => void>, default: undefined },
    castShadow: { type: Boolean as PropType<boolean>, default: false },
    receiveShadow: { type: Boolean as PropType<boolean>, default: false },
    shadowDefinition: { type: Number as PropType<number>, default: undefined },
    merge: { type: Boolean as PropType<boolean>, default: true },
    meshResolution: { type: String as PropType<MeshResolution>, default: undefined },
    parseOptions: { type: Object as PropType<UseMeshOptions>, default: undefined },
    class: { type: String },
    position: { type: Array as unknown as PropType<Vec3>, default: undefined },
    scale: { type: [Number, Array] as unknown as PropType<number | Vec3>, default: undefined },
    rotation: { type: Array as unknown as PropType<Vec3>, default: undefined },
    onClick: { type: Function as PropType<PolyEventHandler<MouseEvent>>, default: undefined },
    onContextMenu: { type: Function as PropType<PolyEventHandler<MouseEvent>>, default: undefined },
    onDoubleClick: { type: Function as PropType<PolyEventHandler<MouseEvent>>, default: undefined },
    onWheel: { type: Function as PropType<PolyEventHandler<WheelEvent>>, default: undefined },
    onPointerDown: { type: Function as PropType<PolyEventHandler<PointerEvent>>, default: undefined },
    onPointerUp: { type: Function as PropType<PolyEventHandler<PointerEvent>>, default: undefined },
    onPointerMove: { type: Function as PropType<PolyEventHandler<PointerEvent>>, default: undefined },
    onPointerOver: { type: Function as PropType<PolyEventHandler<PointerEvent>>, default: undefined },
    onPointerOut: { type: Function as PropType<PolyEventHandler<PointerEvent>>, default: undefined },
    onPointerEnter: { type: Function as PropType<PolyEventHandler<PointerEvent>>, default: undefined },
    onPointerLeave: { type: Function as PropType<PolyEventHandler<PointerEvent>>, default: undefined },
    onPointerCancel: { type: Function as PropType<PolyEventHandler<PointerEvent>>, default: undefined },
  },
  setup(props, { slots, attrs, expose }) {
    const { fetched, externalVoxelSource, polygonOverride, imperativePolygons, polygons } =
      useMeshGeometry(props);
    const atlasAutoRender = !slots.polygon;

    const sceneCtx = useSceneContextValue();
    const cameraCtx = inject(PolyCameraContextKey, null);

    const wrapperRef = ref<HTMLDivElement | null>(null);
    let runtimeMesh: RuntimeMeshHandle | null = null;
    let mountedPolygons: Polygon[] | null = null;
    let mountedVoxelSource: ParseResult["voxelSource"] = undefined;
    let standaloneDispose: (() => void) | null = null;
    const standaloneOwned = new Set<Node>();
    let standaloneReady: Promise<void> = RESOLVED_PROMISE;

    const isLoadingSlot = computed(() =>
      Boolean(props.src && fetched.loading.value && fetched.polygons.value.length === 0),
    );
    const isErrorSlot = computed(() =>
      Boolean(props.src && !isLoadingSlot.value && fetched.error.value && fetched.polygons.value.length === 0),
    );

    const handle: PolyMeshHandle = {
      get element() { return wrapperRef.value; },
      get id() { return props.id; },
      getPosition: () => props.position,
      getRotation: () => props.rotation,
      getScale: () => props.scale,
      getPolygons: () => imperativePolygons.current ?? polygons.value,
      setPolygons(nextPolygons: Polygon[]) {
        const nextRendered = props.autoCenter ? recenterPolygons(nextPolygons) : nextPolygons;
        imperativePolygons.current = nextRendered;
        if (runtimeMesh && atlasAutoRender) {
          runtimeMesh.setPolygons(nextRendered, {
            merge: false,
            stableDom: true,
            recomputeAutoCenter: false,
          });
          return;
        }
        polygonOverride.value = [...nextPolygons];
      },
      rebakeAtlas() {
        runtimeMesh?.rebakeAtlas();
      },
      whenTexturesReady() {
        return runtimeMesh?.whenTexturesReady() ?? standaloneReady;
      },
      updatePolygon(target: Polygon | number, partial: Partial<Polygon>) {
        const current = imperativePolygons.current ?? polygons.value;
        const idx = typeof target === "number" ? target : current.indexOf(target);
        if (idx < 0 || idx >= current.length) return;
        Object.assign(current[idx]!, partial);
        if (runtimeMesh && atlasAutoRender) {
          runtimeMesh.updatePolygon(idx, partial);
          return;
        }
        polygonOverride.value = [...current];
      },
    };
    expose(handle);

    const { buildHandlers } = useMeshEvents({ props, cameraCtx, handle });

    const activeVoxelSource = computed(() =>
      externalVoxelSource.value &&
      polygonOverride.value === null &&
      atlasAutoRender &&
      !slots.default
        ? externalVoxelSource.value
        : undefined,
    );

    function clearStandalone(): void {
      const el = wrapperRef.value;
      for (const node of standaloneOwned) {
        if (node.parentNode === el) el?.removeChild(node);
      }
      standaloneOwned.clear();
      if (standaloneDispose) {
        standaloneDispose();
        standaloneDispose = null;
      }
    }

    function teardownRuntimeMesh(): void {
      if (runtimeMesh) {
        runtimeMesh.remove();
        runtimeMesh.dispose();
        runtimeMesh = null;
      }
      mountedPolygons = null;
      mountedVoxelSource = undefined;
    }

    function mountIntoRuntimeOrStandalone(): void {
      const el = wrapperRef.value;
      const runtimeScene = sceneCtx?.value.runtimeScene.value ?? null;
      if (!el || !atlasAutoRender || isLoadingSlot.value || isErrorSlot.value) {
        teardownRuntimeMesh();
        clearStandalone();
        return;
      }
      if (runtimeScene) {
        clearStandalone();
        teardownRuntimeMesh();
        const mesh = runtimeScene.add(
          {
            polygons: polygons.value,
            voxelSource: activeVoxelSource.value,
            objectUrls: [],
            warnings: [],
            dispose: () => {},
          },
          {
            wrapper: el,
            id: props.id,
            position: props.position,
            scale: props.scale,
            rotation: props.rotation,
            merge: false,
            meshResolution: props.meshResolution,
            autoCenter: false,
            excludeFromAutoCenter: props.excludeFromAutoCenter,
            castShadow: props.castShadow,
            receiveShadow: props.receiveShadow,
            shadowDefinition: props.shadowDefinition,
            textureLighting: props.textureLighting,
            textureQuality: props.textureQuality,
            textureLeafSizing: props.textureLeafSizing,
            textureImageRendering: props.textureImageRendering,
            textureBackend: props.textureBackend,
            textureProjection: props.textureProjection,
            seamBleed: props.seamBleed,
            atomicAtlas: props.atomicAtlas,
            onFrameReady: props.onFrameReady,
          },
        );
        runtimeMesh = mesh;
        mountedPolygons = polygons.value;
        mountedVoxelSource = activeVoxelSource.value;
        return;
      }

      // Inside <PolyScene>, wait for PolyScene.onMounted to create runtimeScene
      // rather than running a throwaway standalone rasterisation pass.
      if (sceneCtx) {
        teardownRuntimeMesh();
        clearStandalone();
        return;
      }

      // Standalone fallback when mounted outside <PolyScene>.
      teardownRuntimeMesh();
      clearStandalone();
      const effectiveLighting = props.textureLighting ?? "baked";
      const result = renderPolygonsWithTextureAtlas(polygons.value, {
        doc: el.ownerDocument ?? document,
        textureLighting: effectiveLighting,
        textureQuality: props.textureQuality,
        textureLeafSizing: props.textureLeafSizing,
        textureImageRendering: props.textureImageRendering,
        textureBackend: props.textureBackend,
        textureProjection: props.textureProjection,
      });
      standaloneDispose = result.dispose;
      standaloneReady = result.pagesReady ?? RESOLVED_PROMISE;
      const firstStatic =
        Array.from(el.childNodes).find((n) => !standaloneOwned.has(n)) ?? null;
      const frag = (el.ownerDocument ?? document).createDocumentFragment();
      for (const item of result.rendered) {
        standaloneOwned.add(item.element);
        frag.appendChild(item.element);
      }
      el.insertBefore(frag, firstStatic);
    }

    onMounted(() => {
      if (wrapperRef.value) registerMeshElement(wrapperRef.value, handle);
      mountIntoRuntimeOrStandalone();
    });

    onBeforeUnmount(() => {
      teardownRuntimeMesh();
      clearStandalone();
      if (wrapperRef.value) unregisterMeshElement(wrapperRef.value);
    });

    // Mount synchronously when the parent runtimeScene arrives during PolyScene.onMounted.
    watch(
      () => sceneCtx?.value.runtimeScene.value ?? null,
      () => {
        if (!wrapperRef.value) return;
        mountIntoRuntimeOrStandalone();
      },
      { flush: "sync" },
    );

    // Re-mount after Vue patches the wrapper DOM when loading/error/voxelSource changes
    // so class transitions (e.g. polycss-mesh-loading → polycss-mesh) never wipe runtime classes.
    watch(
      [() => isLoadingSlot.value, () => isErrorSlot.value, () => activeVoxelSource.value],
      () => {
        if (!wrapperRef.value) return;
        mountIntoRuntimeOrStandalone();
      },
      { flush: "post" },
    );

    // Re-apply `.polycss-voxel-mesh` after Vue patches `props.class` / `attrs.class`
    // on an adopted direct-voxel wrapper (voxelRenderer attaches it imperatively).
    watch(
      [() => props.class, () => attrs.class],
      () => {
        const el = wrapperRef.value;
        if (!el) return;
        for (let i = 0; i < el.children.length; i += 1) {
          if (el.children[i]?.classList.contains("polycss-voxel-face")) {
            el.classList.add("polycss-voxel-mesh");
            break;
          }
        }
      },
      { flush: "post" },
    );

    // Sync polygon updates without tearing down the runtime mesh.
    watch(
      polygons,
      (nextPolys) => {
        if (!wrapperRef.value) return;
        if (runtimeMesh) {
          if (activeVoxelSource.value !== mountedVoxelSource) return;
          if (mountedPolygons === nextPolys) return;
          const sameCount = mountedPolygons !== null && mountedPolygons.length === nextPolys.length;
          mountedPolygons = nextPolys;
          runtimeMesh.setPolygons(nextPolys, {
            merge: false,
            stableDom: sameCount && !props.atomicAtlas,
            recomputeAutoCenter: false,
          });
        } else if (!sceneCtx) {
          mountIntoRuntimeOrStandalone();
        }
      },
      { flush: "pre" },
    );

    // Sync transform, shadow, and per-mesh render override updates.
    watch(
      [
        () => props.id,
        () => props.position,
        () => props.scale,
        () => props.rotation,
        () => props.castShadow,
        () => props.receiveShadow,
        () => props.shadowDefinition,
        () => props.excludeFromAutoCenter,
        () => props.textureLighting,
        () => props.textureQuality,
        () => props.textureLeafSizing,
        () => props.textureImageRendering,
        () => props.textureBackend,
        () => props.textureProjection,
        () => props.seamBleed,
        () => props.atomicAtlas,
        () => props.onFrameReady,
      ],
      () => {
        if (runtimeMesh) {
          runtimeMesh.setTransform({
            id: props.id,
            position: props.position,
            scale: props.scale,
            rotation: props.rotation,
            castShadow: props.castShadow,
            receiveShadow: props.receiveShadow,
            shadowDefinition: props.shadowDefinition,
            excludeFromAutoCenter: props.excludeFromAutoCenter,
            textureLighting: props.textureLighting,
            textureQuality: props.textureQuality,
            textureLeafSizing: props.textureLeafSizing,
            textureImageRendering: props.textureImageRendering,
            textureBackend: props.textureBackend,
            textureProjection: props.textureProjection,
            seamBleed: props.seamBleed,
            atomicAtlas: props.atomicAtlas,
            onFrameReady: props.onFrameReady,
          });
        } else if (wrapperRef.value && !sceneCtx) {
          mountIntoRuntimeOrStandalone();
        }
      },
      { flush: "sync" },
    );

    return () => {
      const transform = buildPolyMeshTransform({
        position: props.position,
        scale: props.scale,
        rotation: props.rotation,
      });
      const attrStyle = (attrs.style as CSSProperties | undefined) ?? undefined;
      const wrapperStyle: CSSProperties = {
        transform,
        ...(attrStyle && typeof attrStyle === "object" ? attrStyle : undefined),
      };
      const handlers = buildHandlers();

      if (isLoadingSlot.value) {
        return h(
          "div",
          {
            ...attrs,
            ref: wrapperRef,
            "data-poly-mesh-id": props.id,
            class: `polycss-mesh polycss-mesh-loading${props.class ? ` ${props.class}` : ""}`,
            style: wrapperStyle,
            ...handlers,
          },
          slots.fallback?.(),
        );
      }

      if (isErrorSlot.value && fetched.error.value) {
        return h(
          "div",
          {
            ...attrs,
            ref: wrapperRef,
            "data-poly-mesh-id": props.id,
            class: `polycss-mesh polycss-mesh-error${props.class ? ` ${props.class}` : ""}`,
            style: wrapperStyle,
            ...handlers,
          },
          slots.error?.({ error: fetched.error.value }),
        );
      }

      const children = [];
      if (slots.polygon) {
        for (let i = 0; i < polygons.value.length; i += 1) {
          const rendered = slots.polygon({ polygon: polygons.value[i]!, index: i });
          if (rendered) children.push(...rendered);
        }
      }
      if (slots.default) {
        const def = slots.default({});
        if (def) children.push(...def);
      }

      return h(
        "div",
        {
          ...attrs,
          ref: wrapperRef,
          "data-poly-mesh-id": props.id,
          class: `polycss-mesh${props.class ? ` ${props.class}` : ""}`,
          style: wrapperStyle,
          ...handlers,
        },
        children,
      );
    };
  },
});
