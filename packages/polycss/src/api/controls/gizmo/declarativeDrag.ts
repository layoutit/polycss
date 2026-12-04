import {
  eulerXYZFromQuat,
  quatFromAxisAngle,
  quatFromEulerXYZ,
  quatMultiply,
} from "@layoutit/polycss-core";
import type { Vec3 } from "@layoutit/polycss-core";
import { startAxisDrag, startPlaneDrag, startRingDrag } from "./pointerDrag";
import type {
  DeclarativeGizmoDragState,
  DeclarativeGizmoTarget,
  GizmoArrowSpec,
  GizmoPlaneSpec,
  GizmoRingSpec,
} from "./types";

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
