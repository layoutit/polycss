/**
 * <PolyTransformControls> — thin React wrapper over `@layoutit/polycss/runtime`'s
 * shared gizmo drag, geometry, and fallback hit-test engine.
 */
import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { DEFAULT_CAMERA_STATE, type Vec3 } from "@layoutit/polycss-core";
import type { GizmoMode } from "@layoutit/polycss/runtime";
import {
  RING_MASK_INNER_RATIO,
  RING_MASK_OUTER_RATIO,
  attachDeclarativeGizmoFallback,
  buildTransformGizmoEntries,
  computeGizmoWrapperPositionCss,
  startDeclarativeArrowDrag,
  startDeclarativePlaneDrag,
  startDeclarativeRingDrag,
  type DeclarativeGizmoDragState,
  type GizmoArrowSpec,
  type GizmoPlaneSpec,
  type GizmoRingSpec,
  type TransformGizmoCache,
} from "@layoutit/polycss/internal";
import { PolyMesh } from "../scene/PolyMesh";
import type { PolyMeshHandle, PolyPointerEvent } from "../scene/events";
import { PolyCameraContext } from "../camera/context";
import { createSceneStore, useStoreSelector } from "../store/sceneStore";

// Stable no-op store used as a hook-rule-compliant fallback outside <PolyCamera>.
const FALLBACK_CAMERA_STORE = createSceneStore(DEFAULT_CAMERA_STATE);

/** Optional ref-or-direct binding to a target mesh. */
export type PolyTransformControlsObject =
  | PolyMeshHandle
  | RefObject<PolyMeshHandle | null>
  | null;

export interface PolyTransformControlsObjectChangeEvent {
  /** The mesh being transformed. */
  object: PolyMeshHandle;
  /** The new position. Only emitted when `mode` is "translate". */
  position?: Vec3;
  /** The new Euler rotation (degrees, X/Y/Z). Only emitted when `mode` is "rotate". */
  rotation?: Vec3;
}

export interface PolyTransformControlsProps {
  /** Mesh to attach to. Pass a ref or handle directly. `null` hides the gizmo. */
  object: PolyTransformControlsObject;
  /** Drag mode. "translate" → axial arrows + planes, "rotate" → axial rings. */
  mode?: GizmoMode;
  /** Axis basis. Only "world" is implemented in v1. */
  space?: "world" | "local";
  /** Multiplier on gizmo size (shaft length / ring radius). Default 1. */
  size?: number;
  /** Show / hide axis gizmo PAIRS. Default true. */
  showX?: boolean;
  showY?: boolean;
  showZ?: boolean;
  /** Snap step (CSS pixels) for translate-mode dragging. */
  translationSnap?: number | null;
  /** Snap step (degrees) for rotate-mode dragging. */
  rotationSnap?: number | null;
  /** Disable interaction without unmounting. Default true. */
  enabled?: boolean;
  /** Fires for any transform change. Argument-less, mirrors three.js. */
  onChange?: () => void;
  /** Fires with the new transform during drag. */
  onObjectChange?: (event: PolyTransformControlsObjectChangeEvent) => void;
  /** Fires once on drag start. */
  onMouseDown?: () => void;
  /** Fires once on drag end. */
  onMouseUp?: () => void;
  /** Fires with `true` on drag start, `false` on drag end. */
  onDraggingChanged?: (dragging: boolean) => void;
}

function resolveObject(o: PolyTransformControlsObject): PolyMeshHandle | null {
  if (o == null) return null;
  if (typeof o === "object" && "current" in o) return o.current ?? null;
  return o as PolyMeshHandle;
}

export function PolyTransformControls({
  object,
  mode = "translate",
  space = "world",
  size = 1,
  showX = true,
  showY = true,
  showZ = true,
  translationSnap = null,
  rotationSnap = null,
  enabled = true,
  onChange,
  onObjectChange,
  onMouseDown,
  onMouseUp,
  onDraggingChanged,
}: PolyTransformControlsProps) {
  // Refs don't trigger React re-renders; pick up `.current` after mount commit.
  const [, forceRender] = useState(0);
  useEffect(() => {
    forceRender((n) => n + 1);
  }, [object]);

  const cameraCtx = useContext(PolyCameraContext);
  const cameraElRef = cameraCtx?.cameraElRef;
  const rotX = useStoreSelector(
    cameraCtx?.store ?? FALLBACK_CAMERA_STORE,
    (s) => s.cameraState.rotX,
  );
  const rotY = useStoreSelector(
    cameraCtx?.store ?? FALLBACK_CAMERA_STORE,
    (s) => s.cameraState.rotY,
  );

  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const gizmoCacheRef = useRef<TransformGizmoCache>(new Map());
  const activeDragCancelRef = useRef<(() => void) | null>(null);

  const dragStateRef = useRef<DeclarativeGizmoDragState<PolyMeshHandle>>({
    target: null,
    mode,
    shaftLengthCss: 0,
    enabled,
    showX,
    showY,
    showZ,
    translationSnap,
    rotationSnap,
  });

  useEffect(() => {
    const cameraEl = cameraElRef?.current;
    const detachFallback = cameraEl
      ? attachDeclarativeGizmoFallback(cameraEl, () => dragStateRef.current)
      : undefined;
    return () => {
      detachFallback?.();
      activeDragCancelRef.current?.();
      activeDragCancelRef.current = null;
    };
  }, [cameraElRef]);

  const target = resolveObject(object);
  const polygons = target ? target.getPolygons() : [];

  useEffect(() => {
    if (!target || !enabled) {
      activeDragCancelRef.current?.();
      activeDragCancelRef.current = null;
    }
  }, [target, enabled]);

  const entries = useMemo(
    () =>
      target
        ? buildTransformGizmoEntries({
            mode,
            polygons,
            size,
            showX,
            showY,
            showZ,
            rotX,
            rotY,
            hoveredKey,
            draggingKey,
            cache: gizmoCacheRef.current,
          })
        : null,
    [target, mode, polygons, size, showX, showY, showZ, rotX, rotY, hoveredKey, draggingKey],
  );

  dragStateRef.current = {
    target,
    mode,
    shaftLengthCss: entries?.shaftLengthCss ?? 0,
    enabled,
    showX,
    showY,
    showZ,
    translationSnap,
    rotationSnap,
    onChange,
    onObjectChange,
    onMouseDown,
    onMouseUp,
    onDraggingChanged,
    onDraggingKeyChange: setDraggingKey,
  };

  if (!target || !entries) return null;

  const wrapperPos = computeGizmoWrapperPositionCss(target.getPosition(), polygons);
  const wrapperStyle: CSSProperties = {
    transform: `translate3d(${wrapperPos[0]}px, ${wrapperPos[1]}px, ${wrapperPos[2]}px)`,
    position: "absolute",
    transformStyle: "preserve-3d",
    zIndex: 1000,
  };

  const ringStyle: CSSProperties = {
    ["--ring-inner-ratio" as string]: RING_MASK_INNER_RATIO,
    ["--ring-outer-ratio" as string]: RING_MASK_OUTER_RATIO,
  };

  const startFromMeshEvent = (
    e: PolyPointerEvent<PointerEvent>,
    run: (wrapper: HTMLElement) => (() => void) | null,
  ): void => {
    if (!dragStateRef.current.enabled) return;
    e.stopPropagation();
    const wrapper = e.eventObject.element?.closest(
      "[data-poly-transform-controls]",
    ) as HTMLElement | null;
    if (!wrapper) return;
    activeDragCancelRef.current?.();
    activeDragCancelRef.current = run(wrapper);
  };

  const getDragState = () => dragStateRef.current;

  const handleArrowDown = (spec: GizmoArrowSpec) => (e: PolyPointerEvent<PointerEvent>) =>
    startFromMeshEvent(e, (wrapper) =>
      startDeclarativeArrowDrag(
        spec,
        wrapper,
        e.nativeEvent.clientX,
        e.nativeEvent.clientY,
        getDragState,
      ),
    );

  const handlePlaneDown = (spec: GizmoPlaneSpec) => (e: PolyPointerEvent<PointerEvent>) =>
    startFromMeshEvent(e, (wrapper) =>
      startDeclarativePlaneDrag(
        spec,
        wrapper,
        e.nativeEvent.clientX,
        e.nativeEvent.clientY,
        getDragState,
      ),
    );

  const handleRingDown = (spec: GizmoRingSpec) => (e: PolyPointerEvent<PointerEvent>) =>
    startFromMeshEvent(e, (wrapper) =>
      startDeclarativeRingDrag(
        spec,
        wrapper,
        e.nativeEvent.clientX,
        e.nativeEvent.clientY,
        getDragState,
      ),
    );

  const hoverHandlers = (key: string) => ({
    onPointerOver: () => setHoveredKey(key),
    onPointerOut: () => setHoveredKey((cur) => (cur === key ? null : cur)),
  });

  return (
    <div
      className="polycss-transform-controls"
      data-poly-transform-controls
      data-poly-mode={mode}
      data-poly-space={space}
      style={wrapperStyle}
    >
      {entries.arrows.map(({ spec, polygons: arrowPolys }) => (
        <PolyMesh
          key={`arrow-${spec.key}`}
          polygons={arrowPolys}
          onPointerDown={handleArrowDown(spec)}
          {...hoverHandlers(spec.key)}
          className={`polycss-transform-gizmo polycss-transform-arrow polycss-transform-arrow--${spec.key}`}
          textureLighting="baked"
        />
      ))}
      {entries.planes.map(({ spec, polygons: planePolys }) => (
        <PolyMesh
          key={`plane-${spec.key}`}
          polygons={planePolys}
          onPointerDown={handlePlaneDown(spec)}
          {...hoverHandlers(spec.key)}
          className={`polycss-transform-gizmo polycss-transform-plane polycss-transform-plane--${spec.key}`}
          textureLighting="baked"
        />
      ))}
      {entries.rings.map(({ spec, polygons: ringPolys }) => (
        <PolyMesh
          key={`ring-${spec.key}`}
          polygons={ringPolys}
          onPointerDown={handleRingDown(spec)}
          {...hoverHandlers(spec.key)}
          className={`polycss-transform-gizmo polycss-transform-ring polycss-transform-ring--${spec.key}`}
          style={ringStyle}
          textureLighting="baked"
        />
      ))}
    </div>
  );
}
