/**
 * <PolyOrbitControls> — thin React wrapper over `createPolyOrbitControls`
 * from `@layoutit/polycss/runtime`.
 */
import { useEffect, useRef } from "react";
import {
  createPolyOrbitControls,
  type PolyCameraControlTarget,
  type PolyOrbitControlsHandle,
} from "@layoutit/polycss/runtime";
import { useCameraContext } from "../camera/context";
import type { SharedControlsProps, PolyControlsCamera } from "./sharedControls";

export type { PolyControlsCamera as PolyOrbitControlsCamera };
export interface PolyOrbitControlsProps extends SharedControlsProps {}

export function PolyOrbitControls({
  drag = true,
  wheel = true,
  dolly = false,
  invert = false,
  minZoom = 0.1,
  maxZoom = 10,
  minDistance = 0,
  maxDistance = Infinity,
  animate = false,
  onChange,
  onInteractionStart,
  onInteractionEnd,
}: PolyOrbitControlsProps): null {
  const { store, cameraRef, runtimeCameraRef, cameraElRef, applyTransformDirect } = useCameraContext();
  const controlsRef = useRef<PolyOrbitControlsHandle | null>(null);

  const onChangeRef = useRef(onChange);
  const onStartRef = useRef(onInteractionStart);
  const onEndRef = useRef(onInteractionEnd);
  onChangeRef.current = onChange;
  onStartRef.current = onInteractionStart;
  onEndRef.current = onInteractionEnd;

  useEffect(() => {
    const el = cameraElRef.current;
    if (!el) return;
    const target: PolyCameraControlTarget = {
      host: el,
      cameraEl: el,
      camera: (runtimeCameraRef?.current ?? cameraRef.current) as PolyCameraControlTarget["camera"],
      applyCamera: () => {
        applyTransformDirect();
        store.updateCameraFromRef(cameraRef.current);
      },
    };
    const controls = createPolyOrbitControls(target, {
      drag,
      wheel,
      dolly,
      invert,
      minZoom,
      maxZoom,
      minDistance,
      maxDistance,
      animate,
    });
    controls.addEventListener("change", (ev) => onChangeRef.current?.(ev.camera));
    controls.addEventListener("start", (ev) => onStartRef.current?.(ev.camera));
    controls.addEventListener("end", (ev) => onEndRef.current?.(ev.camera));
    controlsRef.current = controls;
    return () => {
      controlsRef.current = null;
      controls.destroy();
    };
    // Lifecycle bound to camera context; option updates flow through controls.update().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraElRef, cameraRef, runtimeCameraRef, applyTransformDirect, store]);

  useEffect(() => {
    controlsRef.current?.update({
      drag,
      wheel,
      dolly,
      invert,
      minZoom,
      maxZoom,
      minDistance,
      maxDistance,
      animate,
    });
  }, [drag, wheel, dolly, invert, minZoom, maxZoom, minDistance, maxDistance, animate]);

  return null;
}
