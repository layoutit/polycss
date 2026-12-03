/**
 * Shared prop types and hook for PolyOrbitControls and PolyMapControls.
 */
import { useEffect, useRef } from "react";
import type {
  PolyControlsAnimateOptions,
  PolyControlsCamera,
} from "@layoutit/polycss-core";
import type {
  PolyCameraControlTarget,
  PolyControlsBaseOptions,
  PolyControlsHandle,
} from "@layoutit/polycss/runtime";
import { useCameraContext } from "../camera/context";

export type { PolyControlsAnimateOptions, PolyControlsCamera } from "@layoutit/polycss-core";

export interface SharedControlsProps {
  /** Pointer-drag. Default true. */
  drag?: boolean;
  /** Wheel / pinch zoom. Default true. */
  wheel?: boolean;
  /** Dolly mode: wheel changes `distance` instead of `zoom`. Default false. */
  dolly?: boolean;
  /** Drag-direction inversion. Number = sensitivity multiplier. Default false. */
  invert?: boolean | number;
  /** Minimum zoom (CSS scale). Default 0.1. */
  minZoom?: number;
  /** Maximum zoom (CSS scale). Default 10. */
  maxZoom?: number;
  /** Minimum camera distance in CSS pixels when dolly is enabled. Default 0. */
  minDistance?: number;
  /** Maximum camera distance in CSS pixels when dolly is enabled. Default Infinity. */
  maxDistance?: number;
  /** Auto-rotate. Pass false (or omit) to disable. */
  animate?: false | PolyControlsAnimateOptions;
  /** Fires whenever the controls mutate camera state. */
  onChange?: (camera: PolyControlsCamera) => void;
  onInteractionStart?: (camera: PolyControlsCamera) => void;
  onInteractionEnd?: (camera: PolyControlsCamera) => void;
}

export function usePointerControls(
  factory: (target: PolyCameraControlTarget, options: PolyControlsBaseOptions) => PolyControlsHandle,
  {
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
  }: SharedControlsProps,
): null {
  const { store, cameraRef, runtimeCameraRef, cameraElRef, applyTransformDirect } = useCameraContext();
  const controlsRef = useRef<PolyControlsHandle | null>(null);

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
    const controls = factory(target, {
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
  }, [factory, cameraElRef, cameraRef, runtimeCameraRef, applyTransformDirect, store]);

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
