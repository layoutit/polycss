/**
 * Shared camera DOM snapshot-attribute writer and framework camera-store sync.
 *
 * Used by:
 *   - `createPolyScene` (`@layoutit/polycss`)
 *   - `usePolyCamera` (`@layoutit/polycss-react` & `@layoutit/polycss-vue`)
 */
import {
  buildPolyCameraSceneTransform,
  capturePolyCameraSnapshot,
  type CameraHandle,
  type CameraState,
  type PolyCameraProjection,
  type PolyCameraSnapshot,
  type PolyCameraSnapshotOptions,
  type PolyCameraSnapshotSource,
  type Vec3,
} from "@layoutit/polycss-core";
import {
  createPolyOrthographicCamera,
  createPolyPerspectiveCamera,
  type PolyOrthographicCameraHandle,
  type PolyPerspectiveCameraHandle,
} from "./createPolyCamera";
import type { PolySceneHandle } from "./createPolyScene";

export interface WriteCameraSnapshotAttrsOptions extends PolyCameraSnapshotOptions {
  /** Also write `el.style.perspective = snapshot.appliedPerspectiveStyle`. */
  applyPerspective?: boolean;
}

/**
 * Write canonical `data-polycss-camera-*` dataset attributes (and optionally
 * CSS `perspective`) onto a `.polycss-camera` element.
 */
export function writeCameraSnapshotAttrs(
  el: HTMLElement | null,
  camera: PolyCameraSnapshotSource,
  options?: WriteCameraSnapshotAttrsOptions,
): PolyCameraSnapshot | null {
  if (!el) return null;
  const snapshot = capturePolyCameraSnapshot(camera, options);
  if (options?.applyPerspective) {
    el.style.perspective = snapshot.appliedPerspectiveStyle;
  }
  el.dataset.polycssCameraProjection = snapshot.projection;
  el.dataset.polycssCameraPerspective = snapshot.perspectiveStyle;
  el.dataset.polycssCameraAppliedPerspective = snapshot.appliedPerspectiveStyle;
  el.dataset.polycssCameraZoom = String(snapshot.state.zoom);
  el.dataset.polycssCameraDistance = String(snapshot.state.distance);
  el.dataset.polycssCameraRotX = String(snapshot.state.rotX);
  el.dataset.polycssCameraRotY = String(snapshot.state.rotY);
  el.dataset.polycssCameraTarget = snapshot.state.target.join(",");
  return snapshot;
}

export interface LiveRuntimeCameraOptions {
  zoom?: number;
  target?: Vec3;
  rotX?: number;
  rotY?: number;
  distance?: number;
  initialProjection?: PolyCameraProjection;
  initialPerspectiveStyle?: string;
  getProjection: () => PolyCameraProjection;
  getPerspectiveStyle: () => string;
}

/**
 * Create a runtime camera handle whose `type` and `perspectiveStyle` getters
 * reflect live framework props so `createPolyScene.applyCamera()` stays in sync.
 */
export function createLiveRuntimeCamera(
  options: LiveRuntimeCameraOptions,
): PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle {
  const baseOpts = {
    zoom: options.zoom,
    target: options.target,
    rotX: options.rotX,
    rotY: options.rotY,
    distance: options.distance,
  };
  const inner =
    options.initialProjection === "perspective"
      ? createPolyPerspectiveCamera({
          ...baseOpts,
          perspective: parseFloat(options.initialPerspectiveStyle ?? "32000px") || 32000,
        })
      : createPolyOrthographicCamera(baseOpts);

  return {
    get state() {
      return inner.state;
    },
    update(next: Partial<CameraState>) {
      inner.update(next);
    },
    getStyle(input) {
      return inner.getStyle(input);
    },
    subscribe(listener) {
      return inner.subscribe(listener);
    },
    get type() {
      return options.getProjection() as "perspective" & "orthographic";
    },
    get perspectiveStyle() {
      return options.getPerspectiveStyle() as string & "none";
    },
  } as PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle;
}

export interface CameraSyncStoreLike {
  getState(): { cameraState: CameraState };
  subscribe(listener: () => void): () => void;
  updateCameraFromRef(camera: CameraHandle): void;
}

/**
 * Bind bidirectional synchronization between a runtime camera handle and a
 * framework reactive scene store without feedback loops.
 */
export function bindCameraStoreSync(
  handle: PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle,
  store: CameraSyncStoreLike,
  getRuntimeScene: () => PolySceneHandle | null,
): () => void {
  let syncing = false;
  const unsubHandle = handle.subscribe(() => {
    if (syncing) return;
    syncing = true;
    try {
      store.updateCameraFromRef(handle);
    } finally {
      syncing = false;
    }
  });
  const unsubStore = store.subscribe(() => {
    if (syncing) return;
    const next = store.getState().cameraState;
    const cur = handle.state;
    const changed =
      next.rotX !== cur.rotX ||
      next.rotY !== cur.rotY ||
      next.zoom !== cur.zoom ||
      next.distance !== cur.distance ||
      next.target[0] !== cur.target[0] ||
      next.target[1] !== cur.target[1] ||
      next.target[2] !== cur.target[2];
    if (!changed) return;
    syncing = true;
    try {
      handle.update(next);
      getRuntimeScene()?.applyCamera();
    } finally {
      syncing = false;
    }
  });
  return () => {
    unsubHandle();
    unsubStore();
  };
}

export function applyCameraTransformDirect(opts: {
  runtimeScene: PolySceneHandle | null;
  sceneEl: HTMLElement | null;
  cameraEl: HTMLElement | null;
  handle: CameraHandle;
  autoCenterOffset: Vec3;
  projection: PolyCameraProjection | undefined;
  perspectiveStyle: string | undefined;
}): void {
  if (opts.runtimeScene) {
    opts.runtimeScene.applyCamera();
    writeCameraSnapshotAttrs(opts.cameraEl, opts.handle, {
      projection: opts.projection,
      perspectiveStyle: opts.perspectiveStyle,
    });
    return;
  }
  if (opts.sceneEl) {
    opts.sceneEl.style.transform = buildPolyCameraSceneTransform(opts.handle.state, {
      autoCenterOffset: opts.autoCenterOffset,
    });
  }
  writeCameraSnapshotAttrs(opts.cameraEl, opts.handle, {
    projection: opts.projection,
    perspectiveStyle: opts.perspectiveStyle,
  });
}

/**
 * Wrap a plain `CameraHandle` as a minimal orthographic runtime camera handle
 * when a scene mounts without an explicit runtime camera provider.
 */
export function adaptFallbackCamera(
  camera: CameraHandle,
): PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle {
  return {
    get state() { return camera.state; },
    update(next) { camera.update(next); },
    getStyle(input) { return camera.getStyle(input); },
    subscribe() { return () => {}; },
    type: "orthographic",
    perspectiveStyle: "none",
  };
}

/**
 * Measure an element's height immediately and re-emit on `ResizeObserver`
 * updates; returns a cleanup callback.
 */
export function observeViewportHeight(
  el: HTMLElement,
  onHeight: (height: number) => void,
  fallback = 420,
): () => void {
  const measure = () => {
    onHeight(el.getBoundingClientRect().height || el.clientHeight || fallback);
  };
  measure();
  if (typeof ResizeObserver === "undefined") return () => {};
  const observer = new ResizeObserver(measure);
  observer.observe(el);
  return () => observer.disconnect();
}
