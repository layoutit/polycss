import { onScopeDispose, ref, shallowRef, watch } from "vue";
import type { Ref, ShallowRef } from "vue";
import type { CameraState, CameraHandle, PolyCameraProjection, Vec3 } from "@layoutit/polycss-core";
import type {
  PolyOrthographicCameraHandle,
  PolyPerspectiveCameraHandle,
  PolySceneHandle,
} from "@layoutit/polycss/runtime";
import {
  applyCameraTransformDirect,
  bindCameraStoreSync,
  createLiveRuntimeCamera,
  writeCameraSnapshotAttrs,
} from "@layoutit/polycss/internal";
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

export function usePolyCamera(options: Ref<UseCameraOptions>): UseCameraResult {
  const handle = createLiveRuntimeCamera({
    zoom: options.value.zoom,
    target: options.value.target,
    rotX: options.value.rotX,
    rotY: options.value.rotY,
    distance: options.value.distance,
    initialProjection: options.value.projection,
    initialPerspectiveStyle: options.value.perspectiveStyle,
    getProjection: () => options.value.projection ?? "orthographic",
    getPerspectiveStyle: () =>
      options.value.perspectiveStyle ??
      (options.value.projection === "perspective" ? "32000px" : "none"),
  });

  const cameraRef = shallowRef<CameraHandle>(handle);
  const runtimeCameraRef = shallowRef<
    PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle
  >(handle);
  const runtimeSceneRef = shallowRef<PolySceneHandle | null>(null);
  const sceneElRef = ref<HTMLElement | null>(null);
  const cameraElRef = ref<HTMLDivElement | null>(null);
  const autoCenterOffset = ref<Vec3>([0, 0, 0]);
  const store = createSceneStore(handle.state);

  const unbindSync = bindCameraStoreSync(handle, store, () => runtimeSceneRef.value);
  onScopeDispose(unbindSync);

  function applyTransformDirect(): void {
    applyCameraTransformDirect({
      runtimeScene: runtimeSceneRef.value,
      sceneEl: sceneElRef.value,
      cameraEl: cameraElRef.value,
      handle,
      autoCenterOffset: autoCenterOffset.value,
      projection: options.value.projection,
      perspectiveStyle: options.value.perspectiveStyle,
    });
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
      writeCameraSnapshotAttrs(cameraElRef.value, handle, {
        projection: options.value.projection,
        perspectiveStyle: options.value.perspectiveStyle,
      });
    },
  );

  watch(
    cameraElRef,
    (el) =>
      writeCameraSnapshotAttrs(el, handle, {
        projection: options.value.projection,
        perspectiveStyle: options.value.perspectiveStyle,
      }),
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
