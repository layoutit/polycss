import { useRef, useCallback, useEffect, useMemo } from "react";
import type { CameraState, CameraHandle, PolyCameraProjection, Vec3 } from "@layoutit/polycss-core";
import {
  applyCameraTransformDirect,
  bindCameraStoreSync,
  createLiveRuntimeCamera,
  writeCameraSnapshotAttrs,
} from "@layoutit/polycss/internal";
import type {
  PolyOrthographicCameraHandle,
  PolyPerspectiveCameraHandle,
  PolySceneHandle,
} from "@layoutit/polycss/runtime";
import { createSceneStore, type SceneStore } from "../store/sceneStore";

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
  cameraRef: React.MutableRefObject<CameraHandle>;
  runtimeCameraRef: React.MutableRefObject<
    PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle
  >;
  runtimeSceneRef: React.MutableRefObject<PolySceneHandle | null>;
  sceneElRef: React.MutableRefObject<HTMLElement | null>;
  cameraElRef: React.MutableRefObject<HTMLDivElement | null>;
  applyTransformDirect: () => void;
}

export function usePolyCamera(options: UseCameraOptions): UseCameraResult {
  const projectionRef = useRef<PolyCameraProjection>(options.projection ?? "orthographic");
  projectionRef.current = options.projection ?? "orthographic";
  const perspectiveStyleRef = useRef<string>(
    options.perspectiveStyle ?? (options.projection === "perspective" ? "32000px" : "none"),
  );
  perspectiveStyleRef.current =
    options.perspectiveStyle ?? (options.projection === "perspective" ? "32000px" : "none");

  const handleRef = useRef<PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle | null>(null);
  if (!handleRef.current) {
    handleRef.current = createLiveRuntimeCamera({
      zoom: options.zoom,
      target: options.target,
      rotX: options.rotX,
      rotY: options.rotY,
      distance: options.distance,
      initialProjection: options.projection,
      initialPerspectiveStyle: perspectiveStyleRef.current,
      getProjection: () => projectionRef.current,
      getPerspectiveStyle: () => perspectiveStyleRef.current,
    });
  }

  const sceneElRef = useRef<HTMLElement | null>(null);
  const cameraElRef = useRef<HTMLDivElement | null>(null);
  const runtimeSceneRef = useRef<PolySceneHandle | null>(null);

  const store = useMemo(() => createSceneStore(handleRef.current!.state), []);

  useEffect(
    () => bindCameraStoreSync(handleRef.current!, store, () => runtimeSceneRef.current),
    [store],
  );

  const applyTransformDirect = useCallback(() => {
    applyCameraTransformDirect({
      runtimeScene: runtimeSceneRef.current,
      sceneEl: sceneElRef.current,
      cameraEl: cameraElRef.current,
      handle: handleRef.current!,
      autoCenterOffset: store.getState().autoCenterOffset,
      projection: projectionRef.current,
      perspectiveStyle: perspectiveStyleRef.current,
    });
  }, [store]);

  useEffect(() => {
    const handle = handleRef.current!;
    const next: Partial<CameraState> = {};
    if (options.zoom !== undefined) next.zoom = options.zoom;
    if (options.target !== undefined) next.target = options.target;
    if (options.rotX !== undefined) next.rotX = options.rotX;
    if (options.rotY !== undefined) next.rotY = options.rotY;
    if (options.distance !== undefined) next.distance = options.distance;
    if (Object.keys(next).length > 0) {
      handle.update(next);
      applyTransformDirect();
      store.updateCameraFromRef(handle);
      store.notifyAll();
    } else {
      writeCameraSnapshotAttrs(cameraElRef.current, handle, {
        projection: projectionRef.current,
        perspectiveStyle: perspectiveStyleRef.current,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    options.zoom,
    options.target,
    options.rotX,
    options.rotY,
    options.distance,
    options.projection,
    options.perspectiveStyle,
    store,
    applyTransformDirect,
  ]);

  return {
    store,
    cameraRef: handleRef as React.MutableRefObject<CameraHandle>,
    runtimeCameraRef: handleRef as React.MutableRefObject<
      PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle
    >,
    runtimeSceneRef,
    sceneElRef,
    cameraElRef,
    applyTransformDirect,
  };
}
