import { onScopeDispose, ref, shallowRef, watch } from "vue";
import type { Ref, ShallowRef } from "vue";
import {
  buildPolyCameraSceneTransform,
  capturePolyCameraSnapshot,
} from "@layoutit/polycss-core";
import type { CameraState, CameraHandle, PolyCameraProjection, Vec3 } from "@layoutit/polycss-core";
import {
  createPolyOrthographicCamera,
  createPolyPerspectiveCamera,
  type PolyOrthographicCameraHandle,
  type PolyPerspectiveCameraHandle,
  type PolySceneHandle,
} from "@layoutit/polycss/runtime";
import { createSceneStore, type SceneStore } from "../store";

export interface UseCameraOptions {
  zoom?: number;
  target?: Vec3;
  rotX?: number;
  rotY?: number;
  distance?: number;
  projection?: PolyCameraProjection;
  perspectiveStyle?: string;
}

export interface UseCameraResult {
  store: SceneStore;
  cameraRef: Ref<CameraHandle>;
  runtimeCameraRef: ShallowRef<
    PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle
  >;
  runtimeSceneRef: ShallowRef<PolySceneHandle | null>;
  sceneElRef: Ref<HTMLElement | null>;
  cameraElRef: Ref<HTMLDivElement | null>;
  autoCenterOffset: Ref<Vec3>;
  applyTransformDirect: () => void;
}

function writeCameraSnapshotAttrs(
  el: HTMLElement | null,
  camera: CameraHandle,
  projection: PolyCameraProjection | undefined,
  perspectiveStyle: string | undefined,
): void {
  if (!el) return;
  const snapshot = capturePolyCameraSnapshot(camera, { projection, perspectiveStyle });
  el.dataset.polycssCameraProjection = snapshot.projection;
  el.dataset.polycssCameraPerspective = snapshot.perspectiveStyle;
  el.dataset.polycssCameraAppliedPerspective = snapshot.appliedPerspectiveStyle;
  el.dataset.polycssCameraZoom = String(snapshot.state.zoom);
  el.dataset.polycssCameraDistance = String(snapshot.state.distance);
  el.dataset.polycssCameraRotX = String(snapshot.state.rotX);
  el.dataset.polycssCameraRotY = String(snapshot.state.rotY);
  el.dataset.polycssCameraTarget = snapshot.state.target.join(",");
}

export function usePolyCamera(options: Ref<UseCameraOptions>): UseCameraResult {
  const baseOpts = {
    zoom: options.value.zoom,
    target: options.value.target,
    rotX: options.value.rotX,
    rotY: options.value.rotY,
    distance: options.value.distance,
  };
  const inner =
    options.value.projection === "perspective"
      ? createPolyPerspectiveCamera({
          ...baseOpts,
          perspective: parseFloat(options.value.perspectiveStyle ?? "32000px") || 32000,
        })
      : createPolyOrthographicCamera(baseOpts);

  const handle: PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle = {
    get state() { return inner.state; },
    update(next: Partial<CameraState>) { inner.update(next); },
    getStyle(input) { return inner.getStyle(input); },
    subscribe(listener) { return inner.subscribe(listener); },
    get type() {
      return (options.value.projection ?? "orthographic") as "perspective" & "orthographic";
    },
    get perspectiveStyle() {
      return (
        options.value.perspectiveStyle ??
        (options.value.projection === "perspective" ? "32000px" : "none")
      ) as string & "none";
    },
  } as PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle;

  const cameraRef = shallowRef<CameraHandle>(handle);
  const runtimeCameraRef = shallowRef<
    PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle
  >(handle);
  const runtimeSceneRef = shallowRef<PolySceneHandle | null>(null);
  const sceneElRef = ref<HTMLElement | null>(null);
  const cameraElRef = ref<HTMLDivElement | null>(null);
  const autoCenterOffset = ref<Vec3>([0, 0, 0]);
  const store = createSceneStore(handle.state);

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
      runtimeSceneRef.value?.applyCamera();
    } finally {
      syncing = false;
    }
  });
  onScopeDispose(() => {
    unsubHandle();
    unsubStore();
  });

  function applyTransformDirect(): void {
    const runtimeScene = runtimeSceneRef.value;
    if (runtimeScene) {
      runtimeScene.applyCamera();
      writeCameraSnapshotAttrs(
        cameraElRef.value,
        handle,
        options.value.projection,
        options.value.perspectiveStyle,
      );
      return;
    }
    const el = sceneElRef.value;
    if (el) {
      el.style.transform = buildPolyCameraSceneTransform(handle.state, {
        autoCenterOffset: autoCenterOffset.value,
      });
    }
    writeCameraSnapshotAttrs(
      cameraElRef.value,
      handle,
      options.value.projection,
      options.value.perspectiveStyle,
    );
  }

  watch(
    () => ({
      zoom: options.value.zoom,
      target: options.value.target,
      rotX: options.value.rotX,
      rotY: options.value.rotY,
      distance: options.value.distance,
      projection: options.value.projection,
      perspectiveStyle: options.value.perspectiveStyle,
    }),
    (next, prev) => {
      const partial: Partial<CameraState> = {};
      if (next.zoom !== undefined && next.zoom !== prev?.zoom) partial.zoom = next.zoom;
      if (next.target !== undefined && next.target !== prev?.target) partial.target = next.target;
      if (next.rotX !== undefined && next.rotX !== prev?.rotX) partial.rotX = next.rotX;
      if (next.rotY !== undefined && next.rotY !== prev?.rotY) partial.rotY = next.rotY;
      if (next.distance !== undefined && next.distance !== prev?.distance) partial.distance = next.distance;
      if (Object.keys(partial).length > 0) {
        handle.update(partial);
        applyTransformDirect();
        store.updateCameraFromRef(handle);
        store.notifyAll();
      }
      writeCameraSnapshotAttrs(
        cameraElRef.value,
        handle,
        options.value.projection,
        options.value.perspectiveStyle,
      );
    },
  );

  watch(
    cameraElRef,
    (el) =>
      writeCameraSnapshotAttrs(
        el,
        handle,
        options.value.projection,
        options.value.perspectiveStyle,
      ),
    { flush: "post" },
  );

  return {
    store,
    cameraRef,
    runtimeCameraRef,
    runtimeSceneRef,
    sceneElRef,
    cameraElRef,
    autoCenterOffset,
    applyTransformDirect,
  };
}
