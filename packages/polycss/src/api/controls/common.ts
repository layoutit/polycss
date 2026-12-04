/**
 * Shared types, constants, and utilities for orbit/map controls factories.
 * Not part of the public API surface — use createPolyOrbitControls or
 * createPolyMapControls.
 *
 * The pure orbit/pan/zoom/dolly math and the shared numeric tunables live in
 * `@layoutit/polycss-core` (`controls/orbit`); this module owns the
 * scene-handle glue (option resolution, listener registry, wheel handler,
 * rAF animate loop).
 */
import type { PolyCameraControlTarget } from "../scene/types";
import {
  ANIM_DT_CLAMP_MS,
  ANIM_FRAME_MS,
  WHEEL_IDLE_END_MS,
  applyWheelDolly,
  applyWheelZoom,
  normalizeWheelDelta,
} from "@layoutit/polycss-core";
import type { PolyControlsAnimateOptions, PolyControlsCamera } from "@layoutit/polycss-core";

export type { PolyControlsAnimateOptions, PolyControlsCamera } from "@layoutit/polycss-core";

// ── Shared base options ───────────────────────────────────────────────────
export interface PolyControlsBaseOptions {
  /** Pointer-drag. Default: true. */
  drag?: boolean;
  /** Wheel / pinch zoom. Default: true. */
  wheel?: boolean;
  /**
   * When `true`, wheel events change `distance` (camera pull-back in CSS px)
   * instead of `zoom`. Mirrors Three.js OrbitControls dolly behaviour.
   * Default: false (zoom mode).
   */
  dolly?: boolean;
  /**
   * Drag-direction inversion. `false` = natural, `true` = invert (×-1),
   * a number multiplies sensitivity (negative inverts). Default: false.
   */
  invert?: boolean | number;
  /** Minimum CSS zoom. Default: 0.1. */
  minZoom?: number;
  /** Maximum CSS zoom. Default: 10. */
  maxZoom?: number;
  /** Minimum dolly distance in CSS pixels. Default: 0. Only used when `dolly: true`. */
  minDistance?: number;
  /** Maximum dolly distance in CSS pixels. Default: Infinity. Only used when `dolly: true`. */
  maxDistance?: number;
  /** Auto-rotate. Pass false (or omit) to disable. */
  animate?: false | PolyControlsAnimateOptions;
}

export interface PolyControlsChangeEvent {
  type: "change";
  camera: PolyControlsCamera;
}

export type PolyControlsInteractionEvent =
  | { type: "start"; camera: PolyControlsCamera }
  | { type: "end"; camera: PolyControlsCamera };

export type PolyControlsEvent = PolyControlsChangeEvent | PolyControlsInteractionEvent;
export type PolyControlsListener<E extends PolyControlsEvent = PolyControlsEvent> = (event: E) => void;

// ── Handle base shape ─────────────────────────────────────────────────────
export interface PolyControlsHandle {
  update(partial: PolyControlsBaseOptions): void;
  resume(): void;
  pause(): void;
  destroy(): void;
  addEventListener<T extends PolyControlsEvent["type"]>(
    type: T,
    listener: PolyControlsListener<Extract<PolyControlsEvent, { type: T }>>,
  ): void;
  removeEventListener<T extends PolyControlsEvent["type"]>(
    type: T,
    listener: PolyControlsListener<Extract<PolyControlsEvent, { type: T }>>,
  ): void;
  hasEventListener<T extends PolyControlsEvent["type"]>(
    type: T,
    listener: PolyControlsListener<Extract<PolyControlsEvent, { type: T }>>,
  ): boolean;
}

// ── Resolved options ──────────────────────────────────────────────────────
export interface ResolvedOptions {
  drag: boolean;
  wheel: boolean;
  dolly: boolean;
  invert: boolean | number;
  minZoom: number;
  maxZoom: number;
  minDistance: number;
  maxDistance: number;
  animate: false | Required<PolyControlsAnimateOptions>;
}

export const BASE_DEFAULTS: ResolvedOptions = {
  drag: true,
  wheel: true,
  dolly: false,
  invert: false,
  minZoom: 0.1,
  maxZoom: 10,
  minDistance: 0,
  maxDistance: Infinity,
  animate: false,
};

export function resolveOptions(
  base: ResolvedOptions,
  partial: PolyControlsBaseOptions,
): ResolvedOptions {
  let animate: ResolvedOptions["animate"];
  if (partial.animate === false) {
    animate = false;
  } else if (partial.animate) {
    animate = {
      speed: partial.animate.speed ?? 0.3,
      axis: partial.animate.axis ?? "y",
      pauseOnInteraction: partial.animate.pauseOnInteraction ?? true,
    };
  } else {
    animate = base.animate;
  }
  return {
    drag: partial.drag ?? base.drag,
    wheel: partial.wheel ?? base.wheel,
    dolly: partial.dolly ?? base.dolly,
    invert: partial.invert ?? base.invert,
    minZoom: partial.minZoom ?? base.minZoom,
    maxZoom: partial.maxZoom ?? base.maxZoom,
    minDistance: partial.minDistance ?? base.minDistance,
    maxDistance: partial.maxDistance ?? base.maxDistance,
    animate,
  };
}

// ── Event subscription registry ───────────────────────────────────────────
export function makeListenerRegistry(): {
  changeListeners: PolyControlsListener<PolyControlsChangeEvent>[];
  startListeners: PolyControlsListener<PolyControlsInteractionEvent>[];
  endListeners: PolyControlsListener<PolyControlsInteractionEvent>[];
  listenerArray: (type: PolyControlsEvent["type"]) => PolyControlsListener[];
  emitChange: (cameraSnapshot: () => PolyControlsCamera) => void;
  emitInteraction: (type: "start" | "end", cameraSnapshot: () => PolyControlsCamera) => void;
} {
  const changeListeners: PolyControlsListener<PolyControlsChangeEvent>[] = [];
  const startListeners: PolyControlsListener<PolyControlsInteractionEvent>[] = [];
  const endListeners: PolyControlsListener<PolyControlsInteractionEvent>[] = [];

  function listenerArray(type: PolyControlsEvent["type"]): PolyControlsListener[] {
    if (type === "change") return changeListeners as PolyControlsListener[];
    if (type === "start") return startListeners as PolyControlsListener[];
    return endListeners as PolyControlsListener[];
  }

  function emitChange(snapshot: () => PolyControlsCamera): void {
    if (changeListeners.length === 0) return;
    const event: PolyControlsChangeEvent = { type: "change", camera: snapshot() };
    const copy = changeListeners.slice();
    for (const fn of copy) {
      try { fn(event); } catch (err) { console.error("[polycss] controls 'change' listener threw:", err); }
    }
  }

  function emitInteraction(type: "start" | "end", snapshot: () => PolyControlsCamera): void {
    const list = type === "start" ? startListeners : endListeners;
    if (list.length === 0) return;
    const event: PolyControlsInteractionEvent = { type, camera: snapshot() };
    const copy = list.slice();
    for (const fn of copy) {
      try { fn(event); } catch (err) { console.error(`[polycss] controls '${type}' listener threw:`, err); }
    }
  }

  return { changeListeners, startListeners, endListeners, listenerArray, emitChange, emitInteraction };
}

export function makeCameraSnapshot(scene: PolyCameraControlTarget): () => PolyControlsCamera {
  return (): PolyControlsCamera => {
    const state = scene.camera.state;
    const t = state.target ?? [0, 0, 0];
    return {
      rotX: state.rotX ?? 0,
      rotY: state.rotY ?? 0,
      zoom: state.zoom ?? 1,
      target: [t[0], t[1], t[2]],
      distance: state.distance ?? 0,
    };
  };
}

// ── Shared wheel handler builder ──────────────────────────────────────────
export function makeWheelHandler(
  scene: PolyCameraControlTarget,
  getOpts: () => ResolvedOptions,
  isStopped: () => boolean,
  snapshot: () => PolyControlsCamera,
  emitChange: (s: () => PolyControlsCamera) => void,
  emitInteraction: (type: "start" | "end", s: () => PolyControlsCamera) => void,
): {
  onWheel: (e: WheelEvent) => void;
  teardown: () => void;
} {
  let wheelActive = false;
  let wheelIdleTimer: ReturnType<typeof setTimeout> | null = null;

  const onWheel = (e: WheelEvent): void => {
    const opts = getOpts();
    if (!opts.wheel || isStopped()) return;
    e.preventDefault();
    const delta = normalizeWheelDelta(e.deltaY, e.deltaMode, e.ctrlKey);
    const cameraState = scene.camera.state;
    if (opts.dolly) {
      const next = applyWheelDolly(cameraState.distance ?? 0, delta, opts.minDistance, opts.maxDistance);
      scene.camera.update({ distance: next });
    } else {
      const next = applyWheelZoom(cameraState.zoom ?? 1, delta, opts.minZoom, opts.maxZoom);
      scene.camera.update({ zoom: next });
    }
    scene.applyCamera();
    if (!wheelActive) {
      wheelActive = true;
      emitInteraction("start", snapshot);
    }
    emitChange(snapshot);
    if (wheelIdleTimer !== null) clearTimeout(wheelIdleTimer);
    wheelIdleTimer = setTimeout(() => {
      wheelIdleTimer = null;
      wheelActive = false;
      emitInteraction("end", snapshot);
    }, WHEEL_IDLE_END_MS);
  };

  const teardown = (): void => {
    if (wheelIdleTimer !== null) {
      clearTimeout(wheelIdleTimer);
      wheelIdleTimer = null;
    }
    wheelActive = false;
  };

  return { onWheel, teardown };
}

// ── Shared animate (rAF) loop builder ────────────────────────────────────
export function makeAnimLoop(
  win: typeof globalThis,
  scene: PolyCameraControlTarget,
  getOpts: () => ResolvedOptions,
  isStopped: () => boolean,
  isAnimPaused: () => boolean,
  snapshot: () => PolyControlsCamera,
  emitChange: (s: () => PolyControlsCamera) => void,
): {
  start: () => void;
  stop: () => void;
  isRunning: () => boolean;
} {
  let animFrameId: number | null = null;
  let animLastTime = 0;
  let loopGen = 0;

  const start = (): void => {
    if (animFrameId !== null || !getOpts().animate || isStopped()) return;
    animLastTime = 0;
    const gen = ++loopGen;
    const animTick = (now: number): void => {
      if (gen !== loopGen || animFrameId === null || isStopped()) {
        if (gen === loopGen) animFrameId = null;
        return;
      }
      const opts = getOpts();
      if (!opts.animate) {
        animFrameId = null;
        return;
      }
      if (!isAnimPaused()) {
        const dt = Math.min(ANIM_DT_CLAMP_MS, animLastTime ? now - animLastTime : ANIM_FRAME_MS);
        animLastTime = now;
        const delta = opts.animate.speed * (dt / ANIM_FRAME_MS);
        const cameraState = scene.camera.state;
        if (opts.animate.axis === "x") {
          const next = (((cameraState.rotX ?? 65) + delta) % 360 + 360) % 360;
          scene.camera.update({ rotX: next });
        } else {
          const next = (((cameraState.rotY ?? 45) + delta) % 360 + 360) % 360;
          scene.camera.update({ rotY: next });
        }
        scene.applyCamera();
        emitChange(snapshot);
      } else {
        animLastTime = now;
      }
      if (gen !== loopGen || animFrameId === null || isStopped() || !getOpts().animate) {
        if (gen === loopGen) animFrameId = null;
        return;
      }
      animFrameId = win.requestAnimationFrame(animTick);
    };
    animFrameId = win.requestAnimationFrame(animTick);
  };

  const stop = (): void => {
    loopGen++;
    if (animFrameId === null) return;
    win.cancelAnimationFrame(animFrameId);
    animFrameId = null;
  };

  const isRunning = (): boolean => animFrameId !== null;

  return { start, stop, isRunning };
}
