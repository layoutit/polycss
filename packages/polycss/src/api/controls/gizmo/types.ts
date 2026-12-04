import {
  ARROW_SPECS,
  PLANE_SPECS,
  RING_HALF_THICKNESS_RATIO,
  RING_QUAD_OUTER_RATIO,
  RING_SPECS,
} from "@layoutit/polycss-core";
import type { Polygon, Vec3 } from "@layoutit/polycss-core";

export type GizmoMode = "translate" | "rotate";

export type GizmoArrowSpec = (typeof ARROW_SPECS)[number];
export type GizmoPlaneSpec = (typeof PLANE_SPECS)[number];
export type GizmoRingSpec = (typeof RING_SPECS)[number];

export interface GizmoVisibility {
  showX?: boolean;
  showY?: boolean;
  showZ?: boolean;
}

export interface GizmoPolygonEntry<TSpec> {
  spec: TSpec;
  polygons: Polygon[];
}

export interface TransformGizmoEntries {
  shaftLengthCss: number;
  arrows: GizmoPolygonEntry<GizmoArrowSpec>[];
  planes: GizmoPolygonEntry<GizmoPlaneSpec>[];
  rings: GizmoPolygonEntry<GizmoRingSpec>[];
}

export type TransformGizmoCache = Map<
  string,
  { sig: string; polygons: Polygon[] }
>;

/**
 * Visible band start/end as fractions of the ring quad edge. The quad covers
 * `±RING_QUAD_OUTER_RATIO · mid-radius`; the visible band is
 * `mid ± halfThickness`. Consumed by `.polycss-transform-ring`'s CSS mask.
 */
export const RING_MASK_INNER_RATIO =
  (1 - RING_HALF_THICKNESS_RATIO) / RING_QUAD_OUTER_RATIO;
export const RING_MASK_OUTER_RATIO =
  (1 + RING_HALF_THICKNESS_RATIO) / RING_QUAD_OUTER_RATIO;

export interface DeclarativeGizmoTarget {
  getPosition(): Vec3 | undefined;
  getRotation(): Vec3 | undefined;
  rebakeAtlas(): void;
}

export interface DeclarativeGizmoObjectChangeEvent<
  TTarget extends DeclarativeGizmoTarget,
> {
  object: TTarget;
  position?: Vec3;
  rotation?: Vec3;
}

export interface DeclarativeGizmoCallbacks<
  TTarget extends DeclarativeGizmoTarget,
> {
  onChange?: () => void;
  onObjectChange?: (event: DeclarativeGizmoObjectChangeEvent<TTarget>) => void;
  onMouseDown?: () => void;
  onMouseUp?: () => void;
  onDraggingChanged?: (dragging: boolean) => void;
}

export interface DeclarativeGizmoDragState<
  TTarget extends DeclarativeGizmoTarget,
> extends DeclarativeGizmoCallbacks<TTarget>,
    GizmoVisibility {
  target: TTarget | null;
  mode: GizmoMode;
  shaftLengthCss: number;
  enabled: boolean;
  translationSnap: number | null;
  rotationSnap: number | null;
  onDraggingKeyChange?: (key: string | null) => void;
}
