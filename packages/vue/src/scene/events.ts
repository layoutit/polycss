/**
 * Pointer event API for `<PolyMesh>` (Vue). Delegates DOM element registry and
 * bounding-rect hit-testing to `@layoutit/polycss`.
 */
import type { Polygon, Vec3 } from "@layoutit/polycss-core";
import { pointInMeshElement } from "@layoutit/polycss/runtime";
import { createMeshElementRegistry } from "@layoutit/polycss/internal";

/** Imperative handle exposed by `<PolyMesh>` via Vue's `defineExpose`. */
export interface PolyMeshHandle {
  readonly element: HTMLDivElement | null;
  readonly id?: string;
  getPosition(): Vec3 | undefined;
  getRotation(): Vec3 | undefined;
  getScale(): number | Vec3 | undefined;
  getPolygons(): Polygon[];
  setPolygons(polygons: Polygon[]): void;
  updatePolygon(target: Polygon | number, partial: Partial<Polygon>): void;
  rebakeAtlas(): void;
  whenTexturesReady(): Promise<void>;
}

export interface PolyPointerEvent<E extends Event = PointerEvent> {
  object: PolyMeshHandle;
  eventObject: PolyMeshHandle;
  intersections: Array<{ object: PolyMeshHandle }>;
  pointer: { x: number; y: number };
  delta: number;
  nativeEvent: E;
  stopPropagation(): void;
}

export type PolyMouseEvent = PolyPointerEvent<MouseEvent>;
export type PolyWheelEvent = PolyPointerEvent<WheelEvent>;

export type PolyEventHandler<E extends Event = PointerEvent> = (
  event: PolyPointerEvent<E>,
) => void;

/** Pointer / mouse / wheel handlers accepted by `<PolyMesh>`. */
export interface InteractionProps {
  onClick?: PolyEventHandler<MouseEvent>;
  onContextMenu?: PolyEventHandler<MouseEvent>;
  onDoubleClick?: PolyEventHandler<MouseEvent>;
  onWheel?: PolyEventHandler<WheelEvent>;
  onPointerDown?: PolyEventHandler<PointerEvent>;
  onPointerUp?: PolyEventHandler<PointerEvent>;
  onPointerMove?: PolyEventHandler<PointerEvent>;
  onPointerOver?: PolyEventHandler<PointerEvent>;
  onPointerOut?: PolyEventHandler<PointerEvent>;
  onPointerEnter?: PolyEventHandler<PointerEvent>;
  onPointerLeave?: PolyEventHandler<PointerEvent>;
  onPointerCancel?: PolyEventHandler<PointerEvent>;
}

const meshRegistry = createMeshElementRegistry<PolyMeshHandle>();

export const registerMeshElement = meshRegistry.registerMeshElement;
export const unregisterMeshElement = meshRegistry.unregisterMeshElement;
export const findPolyMeshHandle = meshRegistry.findPolyMeshHandle;
export const findMeshUnderPoint = meshRegistry.findMeshUnderPoint;
export { pointInMeshElement };
