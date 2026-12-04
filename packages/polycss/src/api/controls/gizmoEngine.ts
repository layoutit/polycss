/**
 * Shared transform-controls drag, geometry, and fallback hit-test engine.
 *
 * Used by:
 *   - `createTransformControls` (`@layoutit/polycss`)
 *   - `<PolyTransformControls>` (`@layoutit/polycss-react`)
 *   - `<PolyTransformControls>` (`@layoutit/polycss-vue`)
 */
import { ARROW_SPECS, PLANE_SPECS, RING_SPECS } from "@layoutit/polycss-core";
import { pointInMeshElement } from "../meshHitTest";
import {
  startDeclarativeArrowDrag,
  startDeclarativePlaneDrag,
  startDeclarativeRingDrag,
} from "./gizmo/declarativeDrag";
import {
  isArrowSpecVisible,
  isPlaneSpecVisible,
  isRingSpecVisible,
} from "./gizmo/geometry";
import type {
  DeclarativeGizmoDragState,
  DeclarativeGizmoTarget,
} from "./gizmo/types";

export {
  RING_MASK_INNER_RATIO,
  RING_MASK_OUTER_RATIO,
} from "./gizmo/types";
export type {
  DeclarativeGizmoCallbacks,
  DeclarativeGizmoDragState,
  DeclarativeGizmoObjectChangeEvent,
  DeclarativeGizmoTarget,
  GizmoArrowSpec,
  GizmoMode,
  GizmoPlaneSpec,
  GizmoPolygonEntry,
  GizmoRingSpec,
  GizmoVisibility,
  TransformGizmoCache,
  TransformGizmoEntries,
} from "./gizmo/types";

export {
  startAxisDrag,
  startPlaneDrag,
  startRingDrag,
  swallowNextClick,
} from "./gizmo/pointerDrag";
export type {
  AxisDragParams,
  PlaneDragParams,
  RingDragParams,
} from "./gizmo/pointerDrag";

export {
  buildArrowGizmoPolygons,
  buildPlaneGizmoPolygons,
  buildRingGizmoPolygons,
  buildTransformGizmoEntries,
  computeGizmoWrapperPositionCss,
  gizmoAlphaForKey,
  isArrowSpecVisible,
  isPlaneSpecVisible,
  isRingSpecVisible,
} from "./gizmo/geometry";
export type { BuildTransformGizmoEntriesOptions } from "./gizmo/geometry";

export {
  startDeclarativeArrowDrag,
  startDeclarativePlaneDrag,
  startDeclarativeRingDrag,
} from "./gizmo/declarativeDrag";

function hitTestFallbackHandle<TSpec extends { key: string }>(
  doc: Document,
  event: PointerEvent,
  specs: readonly TSpec[],
  selectorPrefix: string,
  isVisible: (spec: TSpec) => boolean,
  startDrag: (spec: TSpec, wrapper: HTMLElement) => (() => void) | null,
  setActiveDrag: (cancel: (() => void) | null) => void,
): boolean {
  for (const spec of specs) {
    if (!isVisible(spec)) continue;
    const handleEl = doc.querySelector(
      `${selectorPrefix}${spec.key}`,
    ) as HTMLElement | null;
    if (!handleEl) continue;
    if (!pointInMeshElement(handleEl, event.clientX, event.clientY)) continue;
    const wrapper = handleEl.closest(
      "[data-poly-transform-controls]",
    ) as HTMLElement | null;
    if (!wrapper) return true;
    event.preventDefault();
    event.stopPropagation();
    setActiveDrag(startDrag(spec, wrapper));
    return true;
  }
  return false;
}

/**
 * Attach a camera-level `pointerdown` JS bounding-rect fallback listener for
 * declarative `<PolyTransformControls>` wrappers (React & Vue). Handles clicks
 * that fall through native polygon hit-testing (e.g. `border-shape` clipping
 * or upstream `pointer-events: none`), while skipping clicks that already hit
 * a `.polycss-transform-gizmo` element.
 */
export function attachDeclarativeGizmoFallback<
  TTarget extends DeclarativeGizmoTarget,
>(
  cameraEl: HTMLElement,
  getState: () => DeclarativeGizmoDragState<TTarget>,
): () => void {
  let activeDragCancel: (() => void) | null = null;
  const setActiveDrag = (cancel: (() => void) | null): void => {
    activeDragCancel?.();
    activeDragCancel = cancel;
  };
  const onPointerDown = (event: PointerEvent): void => {
    const state = getState();
    if (!state.target || !state.enabled) return;
    const targetEl = event.target as Element | null;
    if (targetEl?.closest(".polycss-transform-gizmo")) return;
    const doc = cameraEl.ownerDocument ?? document;

    if (state.mode === "translate") {
      // Plane handles are hit-tested first so they win at overlapping corners.
      if (
        hitTestFallbackHandle(
          doc,
          event,
          PLANE_SPECS,
          ".polycss-transform-plane--",
          (spec) => isPlaneSpecVisible(spec, state),
          (spec, wrapper) =>
            startDeclarativePlaneDrag(
              spec,
              wrapper,
              event.clientX,
              event.clientY,
              getState,
            ),
          setActiveDrag,
        )
      ) {
        return;
      }
      hitTestFallbackHandle(
        doc,
        event,
        ARROW_SPECS,
        ".polycss-transform-arrow--",
        (spec) => isArrowSpecVisible(spec, state),
        (spec, wrapper) =>
          startDeclarativeArrowDrag(
            spec,
            wrapper,
            event.clientX,
            event.clientY,
            getState,
          ),
        setActiveDrag,
      );
      return;
    }

    hitTestFallbackHandle(
      doc,
      event,
      RING_SPECS,
      ".polycss-transform-ring--",
      (spec) => isRingSpecVisible(spec, state),
      (spec, wrapper) =>
        startDeclarativeRingDrag(
          spec,
          wrapper,
          event.clientX,
          event.clientY,
          getState,
        ),
      setActiveDrag,
    );
  };

  cameraEl.addEventListener("pointerdown", onPointerDown);
  return () => {
    cameraEl.removeEventListener("pointerdown", onPointerDown);
    activeDragCancel?.();
    activeDragCancel = null;
  };
}
