import {
  SCREEN_AXIS_DEAD_ZONE_SQ,
  screenPlaneDet,
  snap,
  solveAxisDragDelta,
  solvePlaneDragDeltas,
  unwrapAngleDelta,
} from "@layoutit/polycss-core";
import type { Vec3 } from "@layoutit/polycss-core";

/**
 * Swallow the synthesized `click` that immediately follows a gizmo drag's
 * `pointerup`, so releasing a drag over a selected mesh does not toggle
 * selection off in `<PolySelect>` / `createSelect`.
 */
export function swallowNextClick(): void {
  const swallow = (e: Event): void => {
    e.stopPropagation();
    e.stopImmediatePropagation();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", swallow, true), 0);
}

function probeScreenAxis(
  wrapper: HTMLElement,
  axisVec: Vec3,
  probeDistanceCss: number,
): { x: number; y: number } {
  const probe = wrapper.ownerDocument!.createElement("div");
  probe.style.position = "absolute";
  probe.style.left = "0";
  probe.style.top = "0";
  probe.style.width = "0";
  probe.style.height = "0";
  probe.style.transform = `translate3d(${axisVec[0] * probeDistanceCss}px, ${axisVec[1] * probeDistanceCss}px, ${axisVec[2] * probeDistanceCss}px)`;
  wrapper.appendChild(probe);
  const wRect = wrapper.getBoundingClientRect();
  const pRect = probe.getBoundingClientRect();
  wrapper.removeChild(probe);
  return {
    x: (pRect.left - wRect.left) / probeDistanceCss,
    y: (pRect.top - wRect.top) / probeDistanceCss,
  };
}

interface PointerDragSessionHooks {
  onMove: (ev: PointerEvent) => void;
  onMouseDown?: () => void;
  onMouseUp?: () => void;
  onDraggingChanged?: (dragging: boolean) => void;
  onComplete?: () => void;
}

function bindPointerDragSession(hooks: PointerDragSessionHooks): () => void {
  hooks.onMouseDown?.();
  hooks.onDraggingChanged?.(true);

  let active = true;
  const removeListeners = (): void => {
    window.removeEventListener("pointermove", handleMove);
    window.removeEventListener("pointerup", handleUp);
    window.removeEventListener("pointercancel", handleUp);
  };
  const handleMove = (ev: PointerEvent): void => {
    if (!active) return;
    hooks.onMove(ev);
  };
  const handleUp = (): void => {
    if (!active) return;
    active = false;
    removeListeners();
    swallowNextClick();
    hooks.onMouseUp?.();
    hooks.onDraggingChanged?.(false);
    hooks.onComplete?.();
  };
  const cancel = (): void => {
    if (!active) return;
    active = false;
    removeListeners();
    hooks.onDraggingChanged?.(false);
  };
  window.addEventListener("pointermove", handleMove);
  window.addEventListener("pointerup", handleUp);
  window.addEventListener("pointercancel", handleUp);
  return cancel;
}

export interface AxisDragParams {
  cssAxis: 0 | 1 | 2;
  sign: 1 | -1;
  shaftLengthCss: number;
  wrapper: HTMLElement;
  startClientX: number;
  startClientY: number;
  translationSnap: number | null;
  onAxisDelta(t: number, axisVec: Vec3): void;
  onMouseDown?: () => void;
  onMouseUp?: () => void;
  onDraggingChanged?: (dragging: boolean) => void;
}

/**
 * Project pointer screen-px deltas onto the screen projection of an axis
 * vector via a temporary probe element.
 */
export function startAxisDrag(opts: AxisDragParams): (() => void) | null {
  const {
    cssAxis,
    sign,
    shaftLengthCss,
    wrapper,
    startClientX,
    startClientY,
    translationSnap,
    onAxisDelta,
    onMouseDown,
    onMouseUp,
    onDraggingChanged,
  } = opts;

  const axisVec: Vec3 = [0, 0, 0];
  axisVec[cssAxis] = sign;
  const screen = probeScreenAxis(wrapper, axisVec, shaftLengthCss);
  const screenAxisLenSq = screen.x * screen.x + screen.y * screen.y;
  if (screenAxisLenSq < SCREEN_AXIS_DEAD_ZONE_SQ) return null;

  return bindPointerDragSession({
    onMove: (ev) => {
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;
      const t = snap(
        solveAxisDragDelta(dx, dy, screen.x, screen.y),
        translationSnap,
      );
      onAxisDelta(t, axisVec);
    },
    onMouseDown,
    onMouseUp,
    onDraggingChanged,
  });
}

export interface PlaneDragParams {
  axisA: 0 | 1 | 2;
  axisB: 0 | 1 | 2;
  probeDistanceCss: number;
  wrapper: HTMLElement;
  startClientX: number;
  startClientY: number;
  translationSnap: number | null;
  onPlaneDelta(tA: number, tB: number, axisAVec: Vec3, axisBVec: Vec3): void;
  onMouseDown?: () => void;
  onMouseUp?: () => void;
  onDraggingChanged?: (dragging: boolean) => void;
}

/**
 * Project pointer screen-px deltas onto a 2D basis (screen projections of two
 * axes) and solve the 2x2 system for planar motion.
 */
export function startPlaneDrag(opts: PlaneDragParams): (() => void) | null {
  const {
    axisA,
    axisB,
    probeDistanceCss,
    wrapper,
    startClientX,
    startClientY,
    translationSnap,
    onPlaneDelta,
    onMouseDown,
    onMouseUp,
    onDraggingChanged,
  } = opts;

  const axisAVec: Vec3 = [0, 0, 0];
  axisAVec[axisA] = 1;
  const axisBVec: Vec3 = [0, 0, 0];
  axisBVec[axisB] = 1;
  const pA = probeScreenAxis(wrapper, axisAVec, probeDistanceCss);
  const pB = probeScreenAxis(wrapper, axisBVec, probeDistanceCss);
  const det = screenPlaneDet(pA, pB);
  if (Math.abs(det) < SCREEN_AXIS_DEAD_ZONE_SQ) return null;

  return bindPointerDragSession({
    onMove: (ev) => {
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;
      const solved = solvePlaneDragDeltas(dx, dy, pA, pB, det);
      const tA = snap(solved.tA, translationSnap);
      const tB = snap(solved.tB, translationSnap);
      onPlaneDelta(tA, tB, axisAVec, axisBVec);
    },
    onMouseDown,
    onMouseUp,
    onDraggingChanged,
  });
}

export interface RingDragParams {
  wrapper: HTMLElement;
  startClientX: number;
  startClientY: number;
  rotationSnap: number | null;
  onAngleDelta(degrees: number): void;
  onMouseDown?: () => void;
  onMouseUp?: () => void;
  onDraggingChanged?: (dragging: boolean) => void;
  onComplete?: () => void;
}

/**
 * Track pointer angle around the gizmo center, accumulate unwrapped radians,
 * and report degrees of rotation.
 */
export function startRingDrag(opts: RingDragParams): () => void {
  const {
    wrapper,
    startClientX,
    startClientY,
    rotationSnap,
    onAngleDelta,
    onMouseDown,
    onMouseUp,
    onDraggingChanged,
    onComplete,
  } = opts;

  const wRect = wrapper.getBoundingClientRect();
  const centerX = wRect.left;
  const centerY = wRect.top;

  let lastAngle = Math.atan2(startClientY - centerY, startClientX - centerX);
  let cumulative = 0;

  return bindPointerDragSession({
    onMove: (ev) => {
      const a = Math.atan2(ev.clientY - centerY, ev.clientX - centerX);
      cumulative += unwrapAngleDelta(a, lastAngle);
      lastAngle = a;
      const degrees = snap((cumulative * 180) / Math.PI, rotationSnap);
      onAngleDelta(degrees);
    },
    onMouseDown,
    onMouseUp,
    onDraggingChanged,
    onComplete,
  });
}
