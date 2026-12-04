/**
 * Pointer event API for <PolyMesh>. Delegates DOM element registry and
 * bounding-rect hit-testing to `@layoutit/polycss`.
 */
import type { Polygon, Vec3 } from "@layoutit/polycss-core";
import { pointInMeshElement } from "@layoutit/polycss/runtime";
import { createMeshElementRegistry } from "@layoutit/polycss/internal";

/**
 * Imperative handle exposed by `<PolyMesh ref>`. Read-only view of the
 * mesh's element + current transform + polygons.
 */
export interface PolyMeshHandle {
  /** The `.polycss-mesh` wrapper div (null until mounted). */
  readonly element: HTMLDivElement | null;
  /** Identifier passed via the `id` prop, if any. */
  readonly id?: string;
  /** Current `position` prop value. */
  getPosition(): Vec3 | undefined;
  /** Current `rotation` prop value (Euler degrees). */
  getRotation(): Vec3 | undefined;
  /** Current `scale` prop value. */
  getScale(): number | Vec3 | undefined;
  /** Polygons currently being rendered (post-autoCenter). */
  getPolygons(): Polygon[];
  /** Replace the mesh polygons imperatively. */
  setPolygons(polygons: Polygon[]): void;
  /** Snapshot current `rotation` and re-rasterize baked atlas lighting. */
  rebakeAtlas(): void;
  /** Resolves when this mesh's current texture generation has usable backgrounds. */
  whenTexturesReady(): Promise<void>;
  /** Mutate a single polygon in place and re-render the mesh. */
  updatePolygon(target: Polygon | number, partial: Partial<Polygon>): void;
}

/** Pointer event payload delivered to `<PolyMesh>` handlers. */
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
