import { useRef, useCallback, useEffect, useMemo } from "react";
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
    const baseOpts = {
      zoom: options.zoom,
      target: options.target,
      rotX: options.rotX,
      rotY: options.rotY,
      distance: options.distance,
    };
    const inner =
      options.projection === "perspective"
        ? createPolyPerspectiveCamera({
            ...baseOpts,
            perspective: parseFloat(perspectiveStyleRef.current) || 32000,
          })
        : createPolyOrthographicCamera(baseOpts);
    // Wrap with live projection/perspectiveStyle getters so prop updates to
    // `perspective` flow into createPolyScene's `applyCamera()`.
    handleRef.current = {
      get state() { return inner.state; },
      update(next: Partial<CameraState>) { inner.update(next); },
      getStyle(input) { return inner.getStyle(input); },
      subscribe(listener) { return inner.subscribe(listener); },
      get type() { return projectionRef.current as "perspective" & "orthographic"; },
      get perspectiveStyle() { return perspectiveStyleRef.current as string & "none"; },
    } as PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle;
  }

  const sceneElRef = useRef<HTMLElement | null>(null);
  const cameraElRef = useRef<HTMLDivElement | null>(null);
  const runtimeSceneRef = useRef<PolySceneHandle | null>(null);

  const store = useMemo(
    () => createSceneStore(handleRef.current!.state),
    [],
  );

  // Sync camera handle mutations (from runtime controls or direct handle.update)
  // back into the reactive store, AND sync direct store.setState({ cameraState })
  // mutations back into the camera handle + runtime scene (for receiver shadow
  // camera-boundary crossings and external store drivers).
  useEffect(() => {
    const handle = handleRef.current!;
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
        runtimeSceneRef.current?.applyCamera();
      } finally {
        syncing = false;
      }
    });
    return () => {
      unsubHandle();
      unsubStore();
    };
  }, [store]);

  // Apply camera transform directly to scene element (bypasses React).
  // Delegates to the mounted runtime scene when present so voxel culling and
  // receiver-shadow camera crossings stay in sync; falls back to direct DOM
  // transform for standalone camera tests without a <PolyScene>.
  const applyTransformDirect = useCallback(() => {
    const handle = handleRef.current!;
    const runtimeScene = runtimeSceneRef.current;
    if (runtimeScene) {
      runtimeScene.applyCamera();
      writeCameraSnapshotAttrs(
        cameraElRef.current,
        handle,
        projectionRef.current,
        perspectiveStyleRef.current,
      );
      return;
    }
    const el = sceneElRef.current;
    if (el) {
      el.style.transform = buildPolyCameraSceneTransform(handle.state, {
        autoCenterOffset: store.getState().autoCenterOffset,
      });
    }
    writeCameraSnapshotAttrs(
      cameraElRef.current,
      handle,
      projectionRef.current,
      perspectiveStyleRef.current,
    );
  }, [store]);

  // Sync prop changes to camera handle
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
      writeCameraSnapshotAttrs(
        cameraElRef.current,
        handle,
        projectionRef.current,
        perspectiveStyleRef.current,
      );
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
