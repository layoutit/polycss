import { computed, defineComponent, h, shallowRef } from "vue";
import type { CSSProperties, PropType } from "vue";
import type {
  LoadMeshOptions,
  MeshResolution,
  ParseResult,
  Polygon,
  PolySeamBleed,
  PolyTextureBackend,
  PolyTextureImageRendering,
  PolyTextureLeafSizing,
  PolyTextureLightingMode,
  PolyTextureProjection,
} from "@layoutit/polycss-core";
import {
  Object3D,
  transformPolygonsToPoly,
} from "@layoutit/polycss-core/three";
import type { Vector3Tuple } from "@layoutit/polycss-core/three";
import type { TextureQuality } from "@layoutit/polycss/runtime";
import { PolyMesh } from "../scene/PolyMesh";
import type { PolyMeshProps } from "../scene/PolyMesh";
import { usePolyMesh } from "../scene/useMesh";
import type { PolyEventHandler } from "../scene/events";
import { recenterPolygons } from "../scene/mesh/useMeshGeometry";

export interface PolyThreeMeshProps extends Omit<
  PolyMeshProps,
  "polygons" | "src" | "mtl" | "position" | "rotation" | "scale" | "autoCenter" | "parseOptions" | "meshResolution"
> {
  object?: Object3D;
  polygons?: Polygon[];
  src?: string;
  mtl?: string;
  position?: Vector3Tuple;
  rotation?: Vector3Tuple;
  scale?: number | Vector3Tuple;
  autoCenter?: boolean;
  parseOptions?: LoadMeshOptions;
  meshResolution?: PolyMeshProps["meshResolution"];
  style?: CSSProperties | string;
}

function applyObjectProps(
  object: Object3D,
  props: Pick<PolyThreeMeshProps, "position" | "rotation" | "scale">,
): Object3D {
  if (props.position) object.position.set(props.position[0], props.position[1], props.position[2]);
  if (props.rotation) object.rotation.set(props.rotation[0], props.rotation[1], props.rotation[2]);
  if (typeof props.scale === "number") object.scale.set(props.scale, props.scale, props.scale);
  else if (props.scale) object.scale.set(props.scale[0], props.scale[1], props.scale[2]);
  return object;
}

export const PolyThreeMesh = defineComponent({
  name: "PolyThreeMesh",
  inheritAttrs: false,
  props: {
    id: { type: String, default: undefined },
    object: { type: Object as PropType<Object3D>, default: undefined },
    polygons: { type: Array as PropType<Polygon[]>, default: undefined },
    voxelSource: { type: Object as PropType<ParseResult["voxelSource"]>, default: undefined },
    src: { type: String, default: undefined },
    mtl: { type: String, default: undefined },
    position: { type: Array as unknown as PropType<Vector3Tuple>, default: undefined },
    rotation: { type: Array as unknown as PropType<Vector3Tuple>, default: undefined },
    scale: { type: [Number, Array] as unknown as PropType<number | Vector3Tuple>, default: undefined },
    autoCenter: { type: Boolean, default: false },
    textureLighting: { type: String as PropType<PolyTextureLightingMode>, default: undefined },
    textureQuality: { type: [Number, String] as PropType<TextureQuality>, default: undefined },
    textureLeafSizing: { type: String as PropType<PolyTextureLeafSizing>, default: undefined },
    textureImageRendering: { type: String as PropType<PolyTextureImageRendering>, default: undefined },
    textureBackend: { type: String as PropType<PolyTextureBackend>, default: undefined },
    textureProjection: { type: String as PropType<PolyTextureProjection>, default: undefined },
    seamBleed: { type: [Number, String] as PropType<PolySeamBleed>, default: undefined },
    atomicAtlas: { type: Boolean, default: false },
    onFrameReady: { type: Function as PropType<() => void>, default: undefined },
    castShadow: { type: Boolean, default: false },
    receiveShadow: { type: Boolean, default: false },
    shadowDefinition: { type: Number, default: undefined },
    merge: { type: Boolean, default: true },
    meshResolution: { type: String as PropType<MeshResolution>, default: undefined },
    parseOptions: { type: Object as PropType<LoadMeshOptions>, default: undefined },
    class: { type: String, default: undefined },
    style: { type: [Object, String] as PropType<CSSProperties | string>, default: undefined },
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
  setup(props, { attrs, slots }) {
    const objectRef = shallowRef<Object3D>(props.object ?? new Object3D());
    const srcRef = computed(() => props.src ?? "");
    const meshOptions = computed<LoadMeshOptions | undefined>(() => {
      if (!props.mtl && !props.parseOptions && props.meshResolution === undefined) return undefined;
      return {
        ...(props.parseOptions ?? {}),
        ...(props.mtl ? { mtlUrl: props.mtl } : {}),
        ...(props.meshResolution !== undefined ? { meshResolution: props.meshResolution } : {}),
      };
    });
    const fetched = usePolyMesh(srcRef, meshOptions.value);

    const sourcePolygons = computed(() => {
      const raw = props.polygons ?? (props.src ? fetched.polygons.value : []);
      return props.autoCenter ? recenterPolygons(raw) : raw;
    });
    const polyPolygons = computed(() => transformPolygonsToPoly(
      sourcePolygons.value,
      applyObjectProps(props.object ?? objectRef.value, {
        position: props.position,
        rotation: props.rotation,
        scale: props.scale,
      }),
    ));

    return () => {
      if (props.src && fetched.loading.value && polyPolygons.value.length === 0 && slots.fallback) {
        return slots.fallback();
      }
      if (props.src && fetched.error.value && slots.error) {
        return slots.error({ error: fetched.error.value });
      }

      return h(PolyMesh, {
        ...attrs,
        id: props.id,
        polygons: polyPolygons.value,
        voxelSource: props.voxelSource,
        autoCenter: false,
        textureLighting: props.textureLighting,
        textureQuality: props.textureQuality,
        textureLeafSizing: props.textureLeafSizing,
        textureImageRendering: props.textureImageRendering,
        textureBackend: props.textureBackend,
        textureProjection: props.textureProjection,
        seamBleed: props.seamBleed,
        atomicAtlas: props.atomicAtlas,
        onFrameReady: props.onFrameReady,
        castShadow: props.castShadow,
        receiveShadow: props.receiveShadow,
        shadowDefinition: props.shadowDefinition,
        merge: props.merge,
        meshResolution: props.meshResolution,
        class: props.class,
        style: props.style,
        onClick: props.onClick,
        onContextMenu: props.onContextMenu,
        onDoubleClick: props.onDoubleClick,
        onWheel: props.onWheel,
        onPointerDown: props.onPointerDown,
        onPointerUp: props.onPointerUp,
        onPointerMove: props.onPointerMove,
        onPointerOver: props.onPointerOver,
        onPointerOut: props.onPointerOut,
        onPointerEnter: props.onPointerEnter,
        onPointerLeave: props.onPointerLeave,
        onPointerCancel: props.onPointerCancel,
      }, slots);
    };
  },
});
