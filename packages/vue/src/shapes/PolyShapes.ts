/**
 * Primitive shape components — thin wrappers over the polygon generators in
 * @layoutit/polycss-core. Each component calls the matching `xPolygons()`
 * generator and forwards all remaining PolyMesh props, listeners, class/style,
 * and slots to `<PolyMesh :polygons="...">`.
 *
 * Props are flat (shape geometry + common PolyMesh props). No geometry/material
 * split — a Polygon carries its own color/texture.
 */
import { computed, defineComponent, h } from "vue";
import type { ComponentObjectPropsOptions, ExtractPropTypes, PropType } from "vue";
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
  PolyMaterial,
  Polygon,
  Vec2,
  Vec3,
} from "@layoutit/polycss-core";
import { PolyMesh } from "../scene/PolyMesh";
import type { PolyMeshProps } from "../scene/PolyMesh";

// Shared mesh props — strip polygon-source props controlled by the shape component.
type ShapeMeshProps = Omit<PolyMeshProps, "polygons" | "src" | "mtl">;

const COMMON_MESH_PROPS = {
  position: { type: Array as unknown as PropType<Vec3>, default: undefined },
  scale: { type: [Number, Array] as unknown as PropType<number | Vec3>, default: undefined },
  rotation: { type: Array as unknown as PropType<Vec3>, default: undefined },
  autoCenter: { type: Boolean, default: false },
  id: { type: String, default: undefined },
} as const;

function definePolyShape<TShapeProps extends ComponentObjectPropsOptions>(
  name: string,
  shapeProps: TShapeProps,
  buildPolygons: (props: Readonly<ExtractPropTypes<TShapeProps>>) => Polygon[],
) {
  return defineComponent({
    name,
    inheritAttrs: false,
    props: {
      ...shapeProps,
      ...COMMON_MESH_PROPS,
    } as TShapeProps & typeof COMMON_MESH_PROPS,
    setup(props, { attrs, slots }) {
      const polygons = computed(() =>
        buildPolygons(props as unknown as Readonly<ExtractPropTypes<TShapeProps>>),
      );
      return () => {
        const common = props as unknown as Pick<
          PolyMeshProps,
          "position" | "scale" | "rotation" | "autoCenter" | "id"
        >;
        const meshProps: Record<string, unknown> = {
          ...attrs,
          polygons: polygons.value,
          autoCenter: common.autoCenter,
        };
        if (common.position !== undefined) meshProps.position = common.position;
        if (common.scale !== undefined) meshProps.scale = common.scale;
        if (common.rotation !== undefined) meshProps.rotation = common.rotation;
        if (common.id !== undefined) meshProps.id = common.id;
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
