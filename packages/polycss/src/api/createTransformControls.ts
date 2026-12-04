/**
 * createTransformControls — vanilla equivalent of `<PolyTransformControls>`.
 * Builds the six-arrow + three-plane translate gizmo or three-ring rotate gizmo
 * around an attached mesh and emits `objectChange` events as the user drags.
 * Shares drag math and geometry builders with React/Vue via `gizmoEngine.ts`.
 */
import {
  ARROW_SPECS,
  PLANE_SPECS,
  RING_SPECS,
  SCENE_TILE_SIZE,
  WORLD_AXIS_FOR_CSS,
  eulerXYZFromQuat,
  gizmoLengthForMesh,
  quatFromAxisAngle,
  quatFromEulerXYZ,
  quatMultiply,
  rotateVec3,
} from "@layoutit/polycss-core";
import type { Polygon, Vec3 } from "@layoutit/polycss-core";
import type { PolyMeshHandle, PolySceneHandle } from "./createPolyScene";
import { pointInMeshElement } from "./meshHitTest";
import {
  RING_MASK_INNER_RATIO,
  RING_MASK_OUTER_RATIO,
  buildArrowGizmoPolygons,
  buildPlaneGizmoPolygons,
  buildRingGizmoPolygons,
  gizmoAlphaForKey,
  isArrowSpecVisible,
  isPlaneSpecVisible,
  isRingSpecVisible,
  startAxisDrag,
  startPlaneDrag,
  startRingDrag,
  type GizmoMode,
} from "./controls/gizmoEngine";

function bboxCenterWorld(polygons: Polygon[]): Vec3 {
  if (polygons.length === 0) return [0, 0, 0];
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const poly of polygons) {
    for (const v of poly.vertices) {
      if (v[0] < minX) minX = v[0];
      if (v[0] > maxX) maxX = v[0];
      if (v[1] < minY) minY = v[1];
      if (v[1] > maxY) maxY = v[1];
      if (v[2] < minZ) minZ = v[2];
      if (v[2] > maxZ) maxZ = v[2];
    }
  }
  if (!Number.isFinite(minX)) return [0, 0, 0];
  return [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2];
}

export interface PolyTransformControlsObjectChangeEvent {
  object: PolyMeshHandle;
  position?: Vec3;
  rotation?: Vec3;
}

export interface PolyTransformControlsOptions {
  /** Drag mode. "translate" → axial arrows, "rotate" → axial rings. */
  mode?: GizmoMode;
  /** Multiplier on gizmo size (shaft length / ring radius). Default 1. */
  size?: number;
  /** Snap step (CSS pixels) for translate-mode. */
  translationSnap?: number | null;
  /** Snap step (degrees) for rotate-mode. */
  rotationSnap?: number | null;
  /** Show / hide axis pairs. Default true for all. */
  showX?: boolean;
  showY?: boolean;
  showZ?: boolean;
  /** Disable interaction without unmounting. Default true. */
  enabled?: boolean;
  /**
   * When `true` (default), dragging directly mutates `target.setTransform(...)`
   * and rebakes the atlas on rotate release. Set `false` for controlled
   * framework wrappers (React/Vue) that commit transforms via `onObjectChange`.
   */
  applyTransform?: boolean;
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

export interface PolyTransformControlsHandle {
  /** Bind to a mesh — gizmo follows the mesh's transform. Pass `null` to detach. */
  attach(mesh: PolyMeshHandle | null): void;
  /** Equivalent to `attach(null)`. */
  detach(): void;
  /** Switch between translate and rotate. */
  setMode(mode: GizmoMode): void;
  /** Re-read the target's transform and reposition the gizmo. */
  update(): void;
  /** Update options in place without tearing down the controller. */
  setOptions(partial: Partial<PolyTransformControlsOptions>): void;
  /** Remove all listeners + gizmo meshes from the scene. Idempotent. */
  destroy(): void;
}

type GizmoSpec =
  | { kind: "arrow"; key: string; cssAxis: 0 | 1 | 2; sign: 1 | -1; color: string }
  | { kind: "ring"; key: string; cssAxis: 0 | 1 | 2; color: string }
  | { kind: "plane"; key: string; perpAxis: 0 | 1 | 2; axisA: 0 | 1 | 2; axisB: 0 | 1 | 2; color: string };

export function createTransformControls(
  scene: PolySceneHandle,
  options: PolyTransformControlsOptions = {},
): PolyTransformControlsHandle {
  let target: PolyMeshHandle | null = null;
  let mode: GizmoMode = options.mode ?? "translate";
  let size = options.size ?? 1;
  const opts: PolyTransformControlsOptions = { ...options };

  type GizmoMesh = { handle: PolyMeshHandle; spec: GizmoSpec };
  const gizmos = new Map<string, GizmoMesh>();
  let hoveredKey: string | null = null;
  let draggingKey: string | null = null;
  let centerOffset: Vec3 = [0, 0, 0];
  let dragStartPosition: Vec3 | null = null;
  let dragStartRotation: Vec3 | null = null;

  function gizmoPosition(): Vec3 {
    if (!target) return [0, 0, 0];
    const t = target.transform.position ?? ([0, 0, 0] as Vec3);
    const r = target.transform.rotation ?? ([0, 0, 0] as Vec3);
    const s =
      typeof target.transform.scale === "number"
        ? target.transform.scale
        : (target.transform.scale?.[0] ?? 1);
    const rc = rotateVec3(centerOffset, r[0], r[1], r[2]);
    return [t[0] + s * rc[0], t[1] + s * rc[1], t[2] + s * rc[2]];
  }

  function alphaFor(key: string): number {
    return gizmoAlphaForKey(key, hoveredKey, draggingKey);
  }

  function buildPolygonsFor(spec: GizmoSpec, alpha: number): Polygon[] {
    const shaftLengthCss = gizmoLengthForMesh(target?.polygons ?? []) * size;
    const lengthWorld = shaftLengthCss / SCENE_TILE_SIZE;
    const cameraState = scene.camera.state;
    const rotX = cameraState.rotX ?? 65;
    const rotY = cameraState.rotY ?? 45;

    if (spec.kind === "arrow") {
      return buildArrowGizmoPolygons(spec, lengthWorld, alpha, rotX, rotY);
    }
    if (spec.kind === "plane") {
      return buildPlaneGizmoPolygons(spec, lengthWorld, alpha, rotX, rotY);
    }
    return buildRingGizmoPolygons(spec, shaftLengthCss, alpha);
  }

  function rebuildGizmoColors(): void {
    for (const [key, gm] of gizmos) {
      gm.handle.setPolygons(buildPolygonsFor(gm.spec, alphaFor(key)), {
        recomputeAutoCenter: false,
      });
    }
  }

  function classPrefixFor(spec: GizmoSpec): string {
    if (spec.kind === "arrow") return "polycss-transform-arrow";
    if (spec.kind === "plane") return "polycss-transform-plane";
    return "polycss-transform-ring";
  }

  function activeSpecs(): GizmoSpec[] {
    if (mode === "translate") {
      const arrows: GizmoSpec[] = ARROW_SPECS.filter((a) => isArrowSpecVisible(a, opts)).map(
        (a) => ({ kind: "arrow", key: a.key, cssAxis: a.cssAxis, sign: a.sign, color: a.color }),
      );
      const planes: GizmoSpec[] = PLANE_SPECS.filter((p) => isPlaneSpecVisible(p, opts)).map(
        (p) => ({
          kind: "plane",
          key: p.key,
          perpAxis: p.perpAxis,
          axisA: p.axisA,
          axisB: p.axisB,
          color: p.color,
        }),
      );
      return [...arrows, ...planes];
    }
    return RING_SPECS.filter((r) => isRingSpecVisible(r, opts)).map((r) => ({
      kind: "ring",
      key: r.key,
      cssAxis: r.cssAxis,
      color: r.color,
    }));
  }

  let activeDragCancel: (() => void) | null = null;

  function cancelActiveDrag(): void {
    const cancel = activeDragCancel;
    activeDragCancel = null;
    cancel?.();
    dragStartPosition = null;
    dragStartRotation = null;
  }

  function teardownGizmos(): void {
    cancelActiveDrag();
    for (const { handle } of gizmos.values()) handle.remove();
    gizmos.clear();
    hoveredKey = null;
    draggingKey = null;
  }

  function buildGizmos(): void {
    teardownGizmos();
    if (!target) return;
    const targetPos = gizmoPosition();
    for (const spec of activeSpecs()) {
      const polys = buildPolygonsFor(spec, alphaFor(spec.key));
      const handle = scene.add(
        { polygons: polys, objectUrls: [], warnings: [], dispose: () => {} },
        {
          excludeFromAutoCenter: true,
          id: `__poly-gizmo-${spec.key}`,
          position: targetPos,
        },
      );
      const classPrefix = classPrefixFor(spec);
      handle.element.setAttribute("data-poly-transform-controls", "");
      handle.element.classList.add(
        "polycss-transform-gizmo",
        classPrefix,
        `${classPrefix}--${spec.key}`,
      );
      if (spec.kind === "ring") {
        handle.element.style.setProperty("--ring-inner-ratio", `${RING_MASK_INNER_RATIO}`);
        handle.element.style.setProperty("--ring-outer-ratio", `${RING_MASK_OUTER_RATIO}`);
      }
      gizmos.set(spec.key, { handle, spec });
    }
  }

  function syncGizmoPositions(): void {
    if (!target) return;
    const pos = gizmoPosition();
    for (const { handle } of gizmos.values()) handle.setTransform({ position: pos });
  }

  function update(): void {
    if (!target) return;
    if (gizmos.size === 0) buildGizmos();
    else syncGizmoPositions();
  }

  function attach(t: PolyMeshHandle | null): void {
    target = t;
    if (!t) {
      centerOffset = [0, 0, 0];
      teardownGizmos();
      return;
    }
    centerOffset = bboxCenterWorld(t.polygons);
    teardownGizmos();
    buildGizmos();
  }

  function detach(): void {
    attach(null);
  }

  function setMode(m: GizmoMode): void {
    if (m === mode) return;
    mode = m;
    if (target) {
      teardownGizmos();
      buildGizmos();
    }
  }

  function commitTransform(next: { position?: Vec3; rotation?: Vec3 }): void {
    if (!target) return;
    if (opts.applyTransform !== false) {
      target.setTransform(next);
      syncGizmoPositions();
    }
    opts.onObjectChange?.({ object: target, ...next });
    opts.onChange?.();
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (!target || opts.enabled === false) return;

    if (mode === "translate") {
      // Plane handles hit-tested first so they win at overlapping corners.
      for (const spec of PLANE_SPECS) {
        if (!isPlaneSpecVisible(spec, opts)) continue;
        const gm = gizmos.get(spec.key);
        if (!gm || !pointInMeshElement(gm.handle.element, event.clientX, event.clientY)) continue;
        event.preventDefault();
        event.stopPropagation();
        cancelActiveDrag();
        draggingKey = spec.key;
        rebuildGizmoColors();
        dragStartPosition = (target.transform.position ?? [0, 0, 0]).slice() as Vec3;
        const cancel = startPlaneDrag({
          axisA: spec.axisA,
          axisB: spec.axisB,
          probeDistanceCss: gizmoLengthForMesh(target.polygons) * size,
          wrapper: gm.handle.element,
          startClientX: event.clientX,
          startClientY: event.clientY,
          translationSnap: opts.translationSnap ?? null,
          onPlaneDelta: (tA, tB, aVec, bVec) => {
            if (!dragStartPosition) return;
            const worldAxisA = WORLD_AXIS_FOR_CSS[spec.axisA];
            const worldAxisB = WORLD_AXIS_FOR_CSS[spec.axisB];
            const next = dragStartPosition.slice() as Vec3;
            next[worldAxisA] += (tA * aVec[spec.axisA]) / SCENE_TILE_SIZE;
            next[worldAxisB] += (tB * bVec[spec.axisB]) / SCENE_TILE_SIZE;
            commitTransform({ position: next });
          },
          onMouseDown: opts.onMouseDown,
          onMouseUp: opts.onMouseUp,
          onDraggingChanged: (d) => {
            if (!d) {
              activeDragCancel = null;
              draggingKey = null;
              dragStartPosition = null;
              rebuildGizmoColors();
            }
            opts.onDraggingChanged?.(d);
          },
        });
        if (!cancel) {
          draggingKey = null;
          dragStartPosition = null;
          rebuildGizmoColors();
        } else {
          activeDragCancel = cancel;
        }
        return;
      }

      for (const spec of ARROW_SPECS) {
        if (!isArrowSpecVisible(spec, opts)) continue;
        const gm = gizmos.get(spec.key);
        if (!gm || !pointInMeshElement(gm.handle.element, event.clientX, event.clientY)) continue;
        event.preventDefault();
        event.stopPropagation();
        cancelActiveDrag();
        draggingKey = spec.key;
        rebuildGizmoColors();
        dragStartPosition = (target.transform.position ?? [0, 0, 0]).slice() as Vec3;
        const cancel = startAxisDrag({
          cssAxis: spec.cssAxis,
          sign: spec.sign,
          shaftLengthCss: gizmoLengthForMesh(target.polygons) * size,
          wrapper: gm.handle.element,
          startClientX: event.clientX,
          startClientY: event.clientY,
          translationSnap: opts.translationSnap ?? null,
          onAxisDelta: (t, axisVec) => {
            if (!dragStartPosition) return;
            const worldAxis = WORLD_AXIS_FOR_CSS[spec.cssAxis];
            const next = dragStartPosition.slice() as Vec3;
            next[worldAxis] =
              dragStartPosition[worldAxis] + (t * axisVec[spec.cssAxis]) / SCENE_TILE_SIZE;
            commitTransform({ position: next });
          },
          onMouseDown: opts.onMouseDown,
          onMouseUp: opts.onMouseUp,
          onDraggingChanged: (d) => {
            if (!d) {
              activeDragCancel = null;
              draggingKey = null;
              dragStartPosition = null;
              rebuildGizmoColors();
            }
            opts.onDraggingChanged?.(d);
          },
        });
        if (!cancel) {
          draggingKey = null;
          dragStartPosition = null;
          rebuildGizmoColors();
        } else {
          activeDragCancel = cancel;
        }
        return;
      }
      return;
    }

    for (const spec of RING_SPECS) {
      if (!isRingSpecVisible(spec, opts)) continue;
      const gm = gizmos.get(spec.key);
      if (!gm || !pointInMeshElement(gm.handle.element, event.clientX, event.clientY)) continue;
      event.preventDefault();
      event.stopPropagation();
      cancelActiveDrag();
      draggingKey = spec.key;
      rebuildGizmoColors();
      dragStartRotation = (target.transform.rotation ?? [0, 0, 0]).slice() as Vec3;
      dragStartPosition = (target.transform.position ?? [0, 0, 0]).slice() as Vec3;
      const worldAxis = WORLD_AXIS_FOR_CSS[spec.cssAxis];
      const axisVec: Vec3 = [0, 0, 0];
      axisVec[worldAxis] = 1;
      const qStart = quatFromEulerXYZ(dragStartRotation);
      activeDragCancel = startRingDrag({
        wrapper: gm.handle.element,
        startClientX: event.clientX,
        startClientY: event.clientY,
        rotationSnap: opts.rotationSnap ?? null,
        onAngleDelta: (degrees) => {
          if (!target || !dragStartRotation || !dragStartPosition) return;
          // Negate screen-derived angle: world↔CSS axis swap is a reflection (det -1).
          const qDelta = quatFromAxisAngle(axisVec, (-degrees * Math.PI) / 180);
          const nextRot = eulerXYZFromQuat(quatMultiply(qDelta, qStart));
          const scaleVal =
            typeof target.transform.scale === "number"
              ? target.transform.scale
              : (target.transform.scale?.[0] ?? 1);
          const startC = rotateVec3(
            centerOffset,
            dragStartRotation[0],
            dragStartRotation[1],
            dragStartRotation[2],
          );
          const nextC = rotateVec3(centerOffset, nextRot[0], nextRot[1], nextRot[2]);
          const nextPos: Vec3 = [
            dragStartPosition[0] + scaleVal * (startC[0] - nextC[0]),
            dragStartPosition[1] + scaleVal * (startC[1] - nextC[1]),
            dragStartPosition[2] + scaleVal * (startC[2] - nextC[2]),
          ];
          commitTransform({ rotation: nextRot, position: nextPos });
        },
        onMouseDown: opts.onMouseDown,
        onMouseUp: opts.onMouseUp,
        onDraggingChanged: (d) => {
          if (!d) {
            activeDragCancel = null;
            draggingKey = null;
            dragStartRotation = null;
            dragStartPosition = null;
            rebuildGizmoColors();
            if (opts.applyTransform !== false) {
              target?.rebakeAtlas();
            }
          }
          opts.onDraggingChanged?.(d);
        },
      });
      return;
    }
  };
  // Capture-phase so gizmo hits beat bubble-phase orbit/map controls on the host.
  scene.host.addEventListener("pointerdown", onPointerDown, { capture: true });

  const onPointerMove = (event: MouseEvent): void => {
    if (!target || draggingKey || opts.enabled === false) return;
    let next: string | null = null;
    for (const [key, gm] of gizmos) {
      if (pointInMeshElement(gm.handle.element, event.clientX, event.clientY)) {
        next = key;
        break;
      }
    }
    if (next === hoveredKey) return;
    hoveredKey = next;
    rebuildGizmoColors();
  };
  scene.host.addEventListener("pointermove", onPointerMove);

  function setOptions(partial: Partial<PolyTransformControlsOptions>): void {
    const prevMode = mode;
    const prevSize = size;
    const prevShowX = opts.showX !== false;
    const prevShowY = opts.showY !== false;
    const prevShowZ = opts.showZ !== false;
    Object.assign(opts, partial);
    if (partial.mode !== undefined) mode = partial.mode;
    if (partial.size !== undefined) size = partial.size;
    const needsRebuild =
      mode !== prevMode ||
      size !== prevSize ||
      (opts.showX !== false) !== prevShowX ||
      (opts.showY !== false) !== prevShowY ||
      (opts.showZ !== false) !== prevShowZ;
    if (needsRebuild && target) {
      teardownGizmos();
      buildGizmos();
    }
  }

  function destroy(): void {
    scene.host.removeEventListener("pointerdown", onPointerDown, { capture: true });
    scene.host.removeEventListener("pointermove", onPointerMove);
    target = null;
    teardownGizmos();
  }

  return { attach, detach, setMode, setOptions, update, destroy };
}
