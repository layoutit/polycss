import type { InjectionKey, Ref, ShallowRef } from "vue";
import type { CameraHandle, Vec3 } from "@layoutit/polycss-core";
import type {
  PolyOrthographicCameraHandle,
  PolyPerspectiveCameraHandle,
  PolySceneHandle,
} from "@layoutit/polycss/runtime";
import type { SceneStore } from "../store";

export interface PolyCameraContextValue {
  store: SceneStore;
  cameraRef: Ref<CameraHandle>;
  runtimeCameraRef?: ShallowRef<
    PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle
  >;
  runtimeSceneRef?: ShallowRef<PolySceneHandle | null>;
  sceneElRef: Ref<HTMLElement | null>;
  /**
   * Camera root element ref. Exposed so layered components like
   * <PolyControls> can attach pointer/wheel listeners.
   */
  cameraElRef: Ref<HTMLElement | null>;
  /**
   * Bbox-center of all centerable meshes in world coords, written by
   * <PolyScene> when `autoCenter` is enabled.
   */
  autoCenterOffset: Ref<Vec3>;
  /**
   * Apply the current camera state (from cameraRef.value.state) directly
   * to sceneEl.style.transform.
   */
  applyTransformDirect: () => void;
}

export const PolyCameraContextKey: InjectionKey<PolyCameraContextValue> = Symbol("polycss-camera");
