/**
 * Primitive shape components — thin wrappers over the polygon generators in
 * @layoutit/polycss-core. Each component calls the matching `xPolygons()`
 * generator and forwards all remaining PolyMesh props, listeners, class/style,
 * slots, and imperative handle methods to `<PolyMesh :polygons="...">`.
 *
 * Props are flat (shape geometry + common PolyMesh props). No geometry/material
 * split — a Polygon carries its own color/texture.
 */
import { computed, defineComponent, h, ref } from "vue";
import type { ComponentObjectPropsOptions, ExtractPropTypes, PropType, SlotsType } from "vue";
import {
  boxPolygons,
  planePolygons,
  ringPolygons,
  octahedronPolygons,
  spherePolygons,
  tetrahedronPolygons,
  icosahedronPolygons,
  dodecahedronPolygons,
  cylinderPolygons,
  conePolygons,
  torusPolygons,
} from "@layoutit/polycss-core";
import type {
  BoxPolygonsOptions,
  PlanePolygonsOptions,
  RingPolygonsOptions,
  OctahedronPolygonsOptions,
  SpherePolygonsOptions,
  TetrahedronPolygonsOptions,
  IcosahedronPolygonsOptions,
  DodecahedronPolygonsOptions,
  CylinderPolygonsOptions,
  ConePolygonsOptions,
  TorusPolygonsOptions,
  MeshResolution,
  PolyMaterial,
  PolySeamBleed,
  PolyTextureBackend,
  PolyTextureImageRendering,
  PolyTextureLeafSizing,
  PolyTextureLightingMode,
  PolyTextureProjection,
  Polygon,
  Vec2,
  Vec3,
} from "@layoutit/polycss-core";
import type { TextureQuality } from "@layoutit/polycss/runtime";
import { PolyMesh } from "../scene/PolyMesh";
import type { PolyMeshProps } from "../scene/PolyMesh";
import type { PolyEventHandler, PolyMeshHandle } from "../scene/events";
import type { UseMeshOptions } from "../scene/useMesh";

// Shared mesh props — strip polygon-source props controlled by the shape component.
type ShapeMeshProps = Omit<PolyMeshProps, "polygons" | "src" | "mtl">;

const SHAPE_MESH_PROPS = {
  id: { type: String, default: undefined },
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
  class: { type: String, default: undefined },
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
} as const;

const SHAPE_MESH_PROP_KEYS = Object.keys(SHAPE_MESH_PROPS) as Array<keyof typeof SHAPE_MESH_PROPS>;
const RESOLVED_PROMISE = Promise.resolve();

function definePolyShape<TShapeProps extends ComponentObjectPropsOptions>(
  name: string,
  shapeProps: TShapeProps,
  buildPolygons: (props: Readonly<ExtractPropTypes<TShapeProps>>) => Polygon[],
) {
  return defineComponent({
    name,
    inheritAttrs: false,
    slots: Object as SlotsType<{
      default?: Record<string, never>;
      polygon?: { polygon: Polygon; index: number };
    }>,
    props: {
      ...SHAPE_MESH_PROPS,
      ...shapeProps,
    } as typeof SHAPE_MESH_PROPS & TShapeProps,
    setup(props, { attrs, slots, expose }) {
      const meshRef = ref<PolyMeshHandle | null>(null);
      const polygons = computed(() =>
        buildPolygons(props as unknown as Readonly<ExtractPropTypes<TShapeProps>>),
      );
      const forwardedHandle: PolyMeshHandle = {
        get element() { return meshRef.value?.element ?? null; },
        get id() { return meshRef.value?.id; },
        getPosition: () => meshRef.value?.getPosition(),
        getRotation: () => meshRef.value?.getRotation(),
        getScale: () => meshRef.value?.getScale(),
        getPolygons: () => meshRef.value?.getPolygons() ?? polygons.value,
        setPolygons: (next) => meshRef.value?.setPolygons(next),
        rebakeAtlas: () => meshRef.value?.rebakeAtlas(),
        whenTexturesReady: () => meshRef.value?.whenTexturesReady() ?? RESOLVED_PROMISE,
        updatePolygon: (target, partial) => meshRef.value?.updatePolygon(target, partial),
      };
      expose(forwardedHandle);
      return () => {
        const restAttrs: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(attrs)) {
          if (key === "src" || key === "mtl" || key === "polygons") continue;
          restAttrs[key] = value;
        }
        const meshProps: Record<string, unknown> = {
          ...restAttrs,
          ref: meshRef,
          polygons: polygons.value,
        };
        const rawProps = props as Record<string, unknown>;
        for (const key of SHAPE_MESH_PROP_KEYS) {
          if (rawProps[key] !== undefined) meshProps[key] = rawProps[key];
        }
        return h(PolyMesh, meshProps, slots);
      };
    },
  });
}

// ── Fixed-geometry primitives ─────────────────────────────────────────────────

export interface PolyBoxProps extends ShapeMeshProps, BoxPolygonsOptions {}

export const PolyBox = definePolyShape(
  "PolyBox",
  {
    size: { type: [Number, Array] as PropType<number | Vec3>, default: undefined },
    center: { type: Array as unknown as PropType<Vec3>, default: undefined },
    min: { type: Array as unknown as PropType<Vec3>, default: undefined },
    max: { type: Array as unknown as PropType<Vec3>, default: undefined },
    color: { type: String, default: undefined },
    texture: { type: String, default: undefined },
    material: { type: Object as PropType<PolyMaterial>, default: undefined },
    uvs: { type: Array as PropType<Vec2[]>, default: undefined },
    data: { type: Object as PropType<BoxPolygonsOptions["data"]>, default: undefined },
    faces: { type: Object as PropType<BoxPolygonsOptions["faces"]>, default: undefined },
  },
  (props) =>
    boxPolygons({
      size: props.size as number | Vec3 | undefined,
      center: props.center,
      min: props.min,
      max: props.max,
      color: props.color,
      texture: props.texture,
      material: props.material,
      uvs: props.uvs,
      data: props.data,
      faces: props.faces,
    }),
);

export interface PolyPlaneProps extends ShapeMeshProps, PlanePolygonsOptions {}

export const PolyPlane = definePolyShape(
  "PolyPlane",
  {
    axis: { type: Number as PropType<0 | 1 | 2>, required: true as const },
    size: { type: Number, default: undefined },
    offset: { type: [Number, Array] as unknown as PropType<number | [number, number]>, default: undefined },
    along: { type: Number, default: undefined },
    color: { type: String, default: undefined },
  },
  (props) =>
    planePolygons({
      axis: props.axis,
      size: props.size,
      offset: props.offset,
      along: props.along,
      color: props.color,
    }),
);

export interface PolyRingProps extends ShapeMeshProps, RingPolygonsOptions {}

export const PolyRing = definePolyShape(
  "PolyRing",
  {
    axis: { type: Number as PropType<0 | 1 | 2>, required: true as const },
    radius: { type: Number, required: true as const },
    halfThickness: { type: Number, default: undefined },
    segments: { type: Number, default: undefined },
    color: { type: String, default: undefined },
  },
  (props) =>
    ringPolygons({
      axis: props.axis,
      radius: props.radius,
      halfThickness: props.halfThickness,
      segments: props.segments,
      color: props.color,
    }),
);

export interface PolyOctahedronProps extends ShapeMeshProps, OctahedronPolygonsOptions {}

export const PolyOctahedron = definePolyShape(
  "PolyOctahedron",
  {
    center: { type: Array as unknown as PropType<Vec3>, required: true as const },
    size: { type: Number, required: true as const },
    color: { type: String, default: undefined },
  },
  (props) =>
    octahedronPolygons({
      center: props.center,
      size: props.size,
      color: props.color,
    }),
);

function defineSizeColorShape(
  name: string,
  generator: (opts: { size?: number; color?: string }) => Polygon[],
) {
  return definePolyShape(
    name,
    {
      size: { type: Number, default: undefined },
      color: { type: String, default: undefined },
    },
    (props) => generator({ size: props.size, color: props.color }),
  );
}

export interface PolyTetrahedronProps extends ShapeMeshProps, TetrahedronPolygonsOptions {}

export const PolyTetrahedron = defineSizeColorShape("PolyTetrahedron", tetrahedronPolygons);

export interface PolyIcosahedronProps extends ShapeMeshProps, IcosahedronPolygonsOptions {}

export const PolyIcosahedron = defineSizeColorShape("PolyIcosahedron", icosahedronPolygons);

export interface PolyDodecahedronProps extends ShapeMeshProps, DodecahedronPolygonsOptions {}

export const PolyDodecahedron = defineSizeColorShape("PolyDodecahedron", dodecahedronPolygons);

export interface PolySphereProps extends ShapeMeshProps, SpherePolygonsOptions {}

export const PolySphere = definePolyShape(
  "PolySphere",
  {
    radius: { type: Number, default: undefined },
    subdivisions: { type: Number, default: undefined },
    color: { type: String, default: undefined },
  },
  (props) =>
    spherePolygons({
      radius: props.radius,
      subdivisions: props.subdivisions,
      color: props.color,
    }),
);

// ── Parametric primitives ─────────────────────────────────────────────────────

export interface PolyCylinderProps extends ShapeMeshProps, CylinderPolygonsOptions {}

export const PolyCylinder = definePolyShape(
  "PolyCylinder",
  {
    radius: { type: Number, default: undefined },
    radiusTop: { type: Number, default: undefined },
    height: { type: Number, default: undefined },
    radialSegments: { type: Number, default: undefined },
    color: { type: String, default: undefined },
  },
  (props) =>
    cylinderPolygons({
      radius: props.radius,
      radiusTop: props.radiusTop,
      height: props.height,
      radialSegments: props.radialSegments,
      color: props.color,
    }),
);

export interface PolyConeProps extends ShapeMeshProps, ConePolygonsOptions {}

export const PolyCone = definePolyShape(
  "PolyCone",
  {
    radius: { type: Number, default: undefined },
    height: { type: Number, default: undefined },
    radialSegments: { type: Number, default: undefined },
    color: { type: String, default: undefined },
  },
  (props) =>
    conePolygons({
      radius: props.radius,
      height: props.height,
      radialSegments: props.radialSegments,
      color: props.color,
    }),
);

export interface PolyTorusProps extends ShapeMeshProps, TorusPolygonsOptions {}

export const PolyTorus = definePolyShape(
  "PolyTorus",
  {
    radius: { type: Number, default: undefined },
    tube: { type: Number, default: undefined },
    radialSegments: { type: Number, default: undefined },
    tubularSegments: { type: Number, default: undefined },
    color: { type: String, default: undefined },
  },
  (props) =>
    torusPolygons({
      radius: props.radius,
      tube: props.tube,
      radialSegments: props.radialSegments,
      tubularSegments: props.tubularSegments,
      color: props.color,
    }),
);
