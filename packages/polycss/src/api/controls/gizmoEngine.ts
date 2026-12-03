/**
 * Shared transform-controls drag, geometry, and fallback hit-test engine.
 *
 * Used by:
 *   - `createTransformControls` (`@layoutit/polycss`)
 *   - `<PolyTransformControls>` (`@layoutit/polycss-react`)
 *   - `<PolyTransformControls>` (`@layoutit/polycss-vue`)
 */
import {
  ALPHA_DRAGGING,
  ALPHA_HOVER,
  ALPHA_IDLE,
  ARROW_SPECS,
  HEAD_HALF_THICKNESS_RATIO,
  HEAD_LENGTH_RATIO,
  PLANE_HALF_SIZE_RATIO,
  PLANE_OFFSET_RATIO,
  PLANE_SPECS,
  RING_HALF_THICKNESS_RATIO,
  RING_QUAD_OUTER_RATIO,
  RING_RADIUS_RATIO,
  RING_SPECS,
  SCENE_TILE_SIZE,
  SCREEN_AXIS_DEAD_ZONE_SQ,
  SHAFT_HALF_THICKNESS_RATIO,
  WORLD_AXIS_FOR_CSS,
  arrowPolygons,
  eulerXYZFromQuat,
  gizmoCenterForMesh,
  gizmoLengthForMesh,
  isAxisBackFacing,
  planePolygons,
  quatFromAxisAngle,
  quatFromEulerXYZ,
  quatMultiply,
  ringQuadPolygons,
  screenPlaneDet,
  snap,
  solveAxisDragDelta,
  solvePlaneDragDeltas,
  unwrapAngleDelta,
  userAxisLetterOf,
  withAlpha,
} from "@layoutit/polycss-core";
import type { Polygon, Vec3 } from "@layoutit/polycss-core";
import { pointInMeshElement } from "../meshHitTest";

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

/**
 * Visible band start/end as fractions of the ring quad edge. The quad covers
 * `±RING_QUAD_OUTER_RATIO · mid-radius`; the visible band is
 * `mid ± halfThickness`. Consumed by `.polycss-transform-ring`'s CSS mask.
 */
export const RING_MASK_INNER_RATIO =
  (1 - RING_HALF_THICKNESS_RATIO) / RING_QUAD_OUTER_RATIO;
export const RING_MASK_OUTER_RATIO =
  (1 + RING_HALF_THICKNESS_RATIO) / RING_QUAD_OUTER_RATIO;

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

  onMouseDown?.();
  onDraggingChanged?.(true);

  let active = true;
  const removeListeners = (): void => {
    window.removeEventListener("pointermove", handleMove);
    window.removeEventListener("pointerup", handleUp);
    window.removeEventListener("pointercancel", handleUp);
  };
  const handleMove = (ev: PointerEvent): void => {
    if (!active) return;
    const dx = ev.clientX - startClientX;
    const dy = ev.clientY - startClientY;
    const t = snap(solveAxisDragDelta(dx, dy, screen.x, screen.y), translationSnap);
    onAxisDelta(t, axisVec);
  };
  const handleUp = (): void => {
    if (!active) return;
    active = false;
    removeListeners();
    swallowNextClick();
    onMouseUp?.();
    onDraggingChanged?.(false);
  };
  const cancel = (): void => {
    if (!active) return;
    active = false;
    removeListeners();
    onDraggingChanged?.(false);
  };
  window.addEventListener("pointermove", handleMove);
  window.addEventListener("pointerup", handleUp);
  window.addEventListener("pointercancel", handleUp);
  return cancel;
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

  onMouseDown?.();
  onDraggingChanged?.(true);

  let active = true;
  const removeListeners = (): void => {
    window.removeEventListener("pointermove", handleMove);
    window.removeEventListener("pointerup", handleUp);
    window.removeEventListener("pointercancel", handleUp);
  };
  const handleMove = (ev: PointerEvent): void => {
    if (!active) return;
    const dx = ev.clientX - startClientX;
    const dy = ev.clientY - startClientY;
    const solved = solvePlaneDragDeltas(dx, dy, pA, pB, det);
    const tA = snap(solved.tA, translationSnap);
    const tB = snap(solved.tB, translationSnap);
    onPlaneDelta(tA, tB, axisAVec, axisBVec);
  };
  const handleUp = (): void => {
    if (!active) return;
    active = false;
    removeListeners();
    swallowNextClick();
    onMouseUp?.();
    onDraggingChanged?.(false);
  };
  const cancel = (): void => {
    if (!active) return;
    active = false;
    removeListeners();
    onDraggingChanged?.(false);
  };
  window.addEventListener("pointermove", handleMove);
  window.addEventListener("pointerup", handleUp);
  window.addEventListener("pointercancel", handleUp);
  return cancel;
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

  onMouseDown?.();
  onDraggingChanged?.(true);

  let active = true;
  const removeListeners = (): void => {
    window.removeEventListener("pointermove", handleMove);
    window.removeEventListener("pointerup", handleUp);
    window.removeEventListener("pointercancel", handleUp);
  };
  const handleMove = (ev: PointerEvent): void => {
    if (!active) return;
    const a = Math.atan2(ev.clientY - centerY, ev.clientX - centerX);
    cumulative += unwrapAngleDelta(a, lastAngle);
    lastAngle = a;
    const degrees = snap((cumulative * 180) / Math.PI, rotationSnap);
    onAngleDelta(degrees);
  };
  const handleUp = (): void => {
    if (!active) return;
    active = false;
    removeListeners();
    swallowNextClick();
    onMouseUp?.();
    onDraggingChanged?.(false);
    onComplete?.();
  };
  const cancel = (): void => {
    if (!active) return;
    active = false;
    removeListeners();
    onDraggingChanged?.(false);
  };
  window.addEventListener("pointermove", handleMove);
  window.addEventListener("pointerup", handleUp);
  window.addEventListener("pointercancel", handleUp);
  return cancel;
}

// ── Shared geometry builders ──────────────────────────────────────────────

export function gizmoAlphaForKey(
  key: string,
  hoveredKey: string | null,
  draggingKey: string | null,
): number {
  if (draggingKey === key) return ALPHA_DRAGGING;
  if (hoveredKey === key) return ALPHA_HOVER;
  return ALPHA_IDLE;
}

export function buildArrowGizmoPolygons(
  spec: { cssAxis: 0 | 1 | 2; sign: 1 | -1; color: string },
  lengthWorld: number,
  alpha: number,
  rotX: number,
  rotY: number,
): Polygon[] {
  const backFacing = isAxisBackFacing(spec.cssAxis, spec.sign, rotX, rotY);
  return arrowPolygons({
    axis: WORLD_AXIS_FOR_CSS[spec.cssAxis],
    sign: spec.sign,
    shaftLength: lengthWorld,
    shaftHalfThickness: lengthWorld * SHAFT_HALF_THICKNESS_RATIO,
    headLength: lengthWorld * HEAD_LENGTH_RATIO,
    headHalfThickness: lengthWorld * HEAD_HALF_THICKNESS_RATIO,
    color: withAlpha(spec.color, alpha),
    shaft: !backFacing,
  });
}

export function buildPlaneGizmoPolygons(
  spec: { perpAxis: 0 | 1 | 2; color: string },
  lengthWorld: number,
  alpha: number,
  rotX: number,
  rotY: number,
): Polygon[] {
  const worldPerp = WORLD_AXIS_FOR_CSS[spec.perpAxis];
  const worldA = ((worldPerp + 1) % 3) as 0 | 1 | 2;
  const worldB = ((worldPerp + 2) % 3) as 0 | 1 | 2;
  const cssAForOffset = WORLD_AXIS_FOR_CSS[worldA];
  const cssBForOffset = WORLD_AXIS_FOR_CSS[worldB];
  const signA = isAxisBackFacing(cssAForOffset, 1, rotX, rotY) ? -1 : 1;
  const signB = isAxisBackFacing(cssBForOffset, 1, rotX, rotY) ? -1 : 1;
  const mag = lengthWorld * PLANE_OFFSET_RATIO;
  return planePolygons({
    axis: worldPerp,
    size: lengthWorld * PLANE_HALF_SIZE_RATIO,
    offset: [signA * mag, signB * mag],
    color: withAlpha(spec.color, alpha),
  });
}

export function buildRingGizmoPolygons(
  spec: { cssAxis: 0 | 1 | 2; color: string },
  shaftLengthCss: number,
  alpha: number,
): Polygon[] {
  const radiusWorld = (shaftLengthCss * RING_RADIUS_RATIO) / SCENE_TILE_SIZE;
  const outerWorld = radiusWorld * RING_QUAD_OUTER_RATIO;
  return ringQuadPolygons({
    axis: WORLD_AXIS_FOR_CSS[spec.cssAxis],
    outerRadius: outerWorld,
    color: withAlpha(spec.color, alpha),
  });
}

export function isArrowSpecVisible(
  spec: GizmoArrowSpec,
  vis: GizmoVisibility,
): boolean {
  const show = {
    x: vis.showX !== false,
    y: vis.showY !== false,
    z: vis.showZ !== false,
  };
  return show[userAxisLetterOf(spec.key)];
}

export function isPlaneSpecVisible(
  spec: GizmoPlaneSpec,
  vis: GizmoVisibility,
): boolean {
  const show = {
    x: vis.showX !== false,
    y: vis.showY !== false,
    z: vis.showZ !== false,
  };
  const axes = ["x", "y", "z"] as const;
  return show[axes[spec.axisA]] && show[axes[spec.axisB]];
}

export function isRingSpecVisible(
  spec: GizmoRingSpec,
  vis: GizmoVisibility,
): boolean {
  const show = {
    x: vis.showX !== false,
    y: vis.showY !== false,
    z: vis.showZ !== false,
  };
  return show[spec.key as "x" | "y" | "z"];
}

export type TransformGizmoCache = Map<string, { sig: string; polygons: Polygon[] }>;

export interface BuildTransformGizmoEntriesOptions extends GizmoVisibility {
  mode: GizmoMode;
  polygons: Polygon[];
  size: number;
  rotX: number;
  rotY: number;
  hoveredKey: string | null;
  draggingKey: string | null;
  /** Optional per-instance handle cache so unchanged handles keep stable Polygon[] identity across camera ticks. */
  cache?: TransformGizmoCache;
}

function cachedHandlePolygons(
  cache: TransformGizmoCache | undefined,
  cacheKey: string,
  sig: string,
  build: () => Polygon[],
): Polygon[] {
  const hit = cache?.get(cacheKey);
  if (hit && hit.sig === sig) return hit.polygons;
  const polygons = build();
  cache?.set(cacheKey, { sig, polygons });
  return polygons;
}

export function buildTransformGizmoEntries(
  opts: BuildTransformGizmoEntriesOptions,
): TransformGizmoEntries {
  const shaftLengthCss = gizmoLengthForMesh(opts.polygons) * opts.size;
  const lengthWorld = shaftLengthCss / SCENE_TILE_SIZE;

  if (opts.mode === "translate") {
    const arrows = ARROW_SPECS.filter((spec) => isArrowSpecVisible(spec, opts)).map((spec) => {
      const alpha = gizmoAlphaForKey(spec.key, opts.hoveredKey, opts.draggingKey);
      const backFacing = isAxisBackFacing(spec.cssAxis, spec.sign, opts.rotX, opts.rotY);
      const sig = `${lengthWorld}|${alpha}|${backFacing ? 1 : 0}`;
      return {
        spec,
        polygons: cachedHandlePolygons(opts.cache, `arrow:${spec.key}`, sig, () =>
          buildArrowGizmoPolygons(spec, lengthWorld, alpha, opts.rotX, opts.rotY),
        ),
      };
    });
    const planes = PLANE_SPECS.filter((spec) => isPlaneSpecVisible(spec, opts)).map((spec) => {
      const alpha = gizmoAlphaForKey(spec.key, opts.hoveredKey, opts.draggingKey);
      const worldPerp = WORLD_AXIS_FOR_CSS[spec.perpAxis];
      const worldA = ((worldPerp + 1) % 3) as 0 | 1 | 2;
      const worldB = ((worldPerp + 2) % 3) as 0 | 1 | 2;
      const signA = isAxisBackFacing(WORLD_AXIS_FOR_CSS[worldA], 1, opts.rotX, opts.rotY) ? -1 : 1;
      const signB = isAxisBackFacing(WORLD_AXIS_FOR_CSS[worldB], 1, opts.rotX, opts.rotY) ? -1 : 1;
      const sig = `${lengthWorld}|${alpha}|${signA}|${signB}`;
      return {
        spec,
        polygons: cachedHandlePolygons(opts.cache, `plane:${spec.key}`, sig, () =>
          buildPlaneGizmoPolygons(spec, lengthWorld, alpha, opts.rotX, opts.rotY),
        ),
      };
    });
    return { shaftLengthCss, arrows, planes, rings: [] };
  }

  const rings = RING_SPECS.filter((spec) => isRingSpecVisible(spec, opts)).map((spec) => {
    const alpha = gizmoAlphaForKey(spec.key, opts.hoveredKey, opts.draggingKey);
    const sig = `${shaftLengthCss}|${alpha}`;
    return {
      spec,
      polygons: cachedHandlePolygons(opts.cache, `ring:${spec.key}`, sig, () =>
        buildRingGizmoPolygons(spec, shaftLengthCss, alpha),
      ),
    };
  });
  return { shaftLengthCss, arrows: [], planes: [], rings };
}

/**
 * Compute the gizmo wrapper's CSS-pixel `translate3d` position from a target's
 * world-unit `position` and mesh polygons (applying the world→CSS axis swap +
 * `SCENE_TILE_SIZE` scale + mesh bbox center).
 */
export function computeGizmoWrapperPositionCss(
  position: Vec3 | undefined,
  polygons: Polygon[],
): Vec3 {
  const pos = position ?? ([0, 0, 0] as Vec3);
  const bboxCenter = gizmoCenterForMesh(polygons);
  return [
    pos[1] * SCENE_TILE_SIZE + bboxCenter[0],
    pos[0] * SCENE_TILE_SIZE + bboxCenter[1],
    pos[2] * SCENE_TILE_SIZE + bboxCenter[2],
  ];
}

// ── Declarative React/Vue gizmo drag & fallback controller ────────────────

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

export function startDeclarativeArrowDrag<
  TTarget extends DeclarativeGizmoTarget,
>(
  spec: GizmoArrowSpec,
  wrapper: HTMLElement,
  startClientX: number,
  startClientY: number,
  getState: () => DeclarativeGizmoDragState<TTarget>,
): (() => void) | null {
  const initial = getState();
  const target = initial.target;
  if (!target || !initial.enabled) return null;
  const startPos = (target.getPosition() ?? [0, 0, 0]) as Vec3;
  return startAxisDrag({
    cssAxis: spec.cssAxis,
    sign: spec.sign,
    shaftLengthCss: initial.shaftLengthCss,
    wrapper,
    startClientX,
    startClientY,
    translationSnap: initial.translationSnap,
    onAxisDelta: (t, axisVec) => {
      const next: Vec3 = [
        startPos[0] + t * axisVec[0],
        startPos[1] + t * axisVec[1],
        startPos[2] + t * axisVec[2],
      ];
      const live = getState();
      live.onObjectChange?.({ object: target, position: next });
      live.onChange?.();
    },
    onMouseDown: () => getState().onMouseDown?.(),
    onMouseUp: () => getState().onMouseUp?.(),
    onDraggingChanged: (d) => {
      const live = getState();
      live.onDraggingKeyChange?.(d ? spec.key : null);
      live.onDraggingChanged?.(d);
    },
  });
}

export function startDeclarativePlaneDrag<
  TTarget extends DeclarativeGizmoTarget,
>(
  spec: GizmoPlaneSpec,
  wrapper: HTMLElement,
  startClientX: number,
  startClientY: number,
  getState: () => DeclarativeGizmoDragState<TTarget>,
): (() => void) | null {
  const initial = getState();
  const target = initial.target;
  if (!target || !initial.enabled) return null;
  const startPos = (target.getPosition() ?? [0, 0, 0]) as Vec3;
  return startPlaneDrag({
    axisA: spec.axisA,
    axisB: spec.axisB,
    probeDistanceCss: initial.shaftLengthCss,
    wrapper,
    startClientX,
    startClientY,
    translationSnap: initial.translationSnap,
    onPlaneDelta: (tA, tB, axisAVec, axisBVec) => {
      const next: Vec3 = [
        startPos[0] + tA * axisAVec[0] + tB * axisBVec[0],
        startPos[1] + tA * axisAVec[1] + tB * axisBVec[1],
        startPos[2] + tA * axisAVec[2] + tB * axisBVec[2],
      ];
      const live = getState();
      live.onObjectChange?.({ object: target, position: next });
      live.onChange?.();
    },
    onMouseDown: () => getState().onMouseDown?.(),
    onMouseUp: () => getState().onMouseUp?.(),
    onDraggingChanged: (d) => {
      const live = getState();
      live.onDraggingKeyChange?.(d ? spec.key : null);
      live.onDraggingChanged?.(d);
    },
  });
}

export function startDeclarativeRingDrag<
  TTarget extends DeclarativeGizmoTarget,
>(
  spec: GizmoRingSpec,
  wrapper: HTMLElement,
  startClientX: number,
  startClientY: number,
  getState: () => DeclarativeGizmoDragState<TTarget>,
): (() => void) | null {
  const initial = getState();
  const target = initial.target;
  if (!target || !initial.enabled) return null;
  const startRotation = (target.getRotation() ?? [0, 0, 0]) as Vec3;
  const qStart = quatFromEulerXYZ(startRotation);
  const axisVec: Vec3 = [0, 0, 0];
  axisVec[spec.cssAxis] = 1;
  return startRingDrag({
    wrapper,
    startClientX,
    startClientY,
    rotationSnap: initial.rotationSnap,
    onAngleDelta: (degrees) => {
      const qDelta = quatFromAxisAngle(axisVec, (degrees * Math.PI) / 180);
      const nextRotation = eulerXYZFromQuat(quatMultiply(qDelta, qStart));
      const live = getState();
      live.onObjectChange?.({ object: target, rotation: nextRotation });
      live.onChange?.();
    },
    onMouseDown: () => getState().onMouseDown?.(),
    onMouseUp: () => getState().onMouseUp?.(),
    onDraggingChanged: (d) => {
      const live = getState();
      live.onDraggingKeyChange?.(d ? spec.key : null);
      live.onDraggingChanged?.(d);
    },
    onComplete: () => {
      target.rebakeAtlas();
    },
  });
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
      for (const spec of PLANE_SPECS) {
        if (!isPlaneSpecVisible(spec, state)) continue;
        const planeEl = doc.querySelector(
          `.polycss-transform-plane--${spec.key}`,
        ) as HTMLElement | null;
        if (!planeEl) continue;
        if (!pointInMeshElement(planeEl, event.clientX, event.clientY)) continue;
        const wrapper = planeEl.closest(
          "[data-poly-transform-controls]",
        ) as HTMLElement | null;
        if (!wrapper) return;
        event.preventDefault();
        event.stopPropagation();
        setActiveDrag(
          startDeclarativePlaneDrag(spec, wrapper, event.clientX, event.clientY, getState),
        );
        return;
      }
      for (const spec of ARROW_SPECS) {
        if (!isArrowSpecVisible(spec, state)) continue;
        const arrowEl = doc.querySelector(
          `.polycss-transform-arrow--${spec.key}`,
        ) as HTMLElement | null;
        if (!arrowEl) continue;
        if (!pointInMeshElement(arrowEl, event.clientX, event.clientY)) continue;
        const wrapper = arrowEl.closest(
          "[data-poly-transform-controls]",
        ) as HTMLElement | null;
        if (!wrapper) return;
        event.preventDefault();
        event.stopPropagation();
        setActiveDrag(
          startDeclarativeArrowDrag(spec, wrapper, event.clientX, event.clientY, getState),
        );
        return;
      }
      return;
    }

    for (const spec of RING_SPECS) {
      if (!isRingSpecVisible(spec, state)) continue;
      const ringEl = doc.querySelector(
        `.polycss-transform-ring--${spec.key}`,
      ) as HTMLElement | null;
      if (!ringEl) continue;
      if (!pointInMeshElement(ringEl, event.clientX, event.clientY)) continue;
      const wrapper = ringEl.closest(
        "[data-poly-transform-controls]",
      ) as HTMLElement | null;
      if (!wrapper) return;
      event.preventDefault();
      event.stopPropagation();
      setActiveDrag(
        startDeclarativeRingDrag(spec, wrapper, event.clientX, event.clientY, getState),
      );
      return;
    }
  };

  cameraEl.addEventListener("pointerdown", onPointerDown);
  return () => {
    cameraEl.removeEventListener("pointerdown", onPointerDown);
    activeDragCancel?.();
    activeDragCancel = null;
  };
}
