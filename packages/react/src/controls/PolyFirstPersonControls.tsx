/**
 * <PolyFirstPersonControls> — thin React wrapper over
 * `createPolyFirstPersonControls` from `@layoutit/polycss/runtime`.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { PolyFirstPersonControlsOptions } from "@layoutit/polycss-core";
import {
  createPolyFirstPersonControls,
  type PolyCameraControlTarget,
  type PolyControlsListener,
  type PolyFirstPersonControlsHandle as RuntimeFpvHandle,
} from "@layoutit/polycss/runtime";
import { useCameraContext } from "../camera/context";

export type { PolyFirstPersonControlsOptions } from "@layoutit/polycss-core";

export interface PolyFirstPersonControlsHandle {
  update(partial: PolyFirstPersonControlsOptions): void;
  resume(): void;
  pause(): void;
  destroy(): void;
  lock(): void;
  unlock(): void;
  isLocked(): boolean;
  getOrigin(): [number, number, number];
  setOrigin(origin: [number, number, number]): void;
  addEventListener(type: "change" | "start" | "end", listener: () => void): void;
  removeEventListener(type: "change" | "start" | "end", listener: () => void): void;
  hasEventListener(type: "change" | "start" | "end", listener: () => void): boolean;
}

export interface PolyFirstPersonControlsProps extends PolyFirstPersonControlsOptions {
  onChange?: () => void;
  onInteractionStart?: () => void;
  onInteractionEnd?: () => void;
}

export const PolyFirstPersonControls = forwardRef<
  PolyFirstPersonControlsHandle,
  PolyFirstPersonControlsProps
>(function PolyFirstPersonControls(props, ref): null {
  const { store, cameraRef, runtimeCameraRef, cameraElRef, applyTransformDirect } = useCameraContext();
  const controlsRef = useRef<RuntimeFpvHandle | null>(null);

  const onChangeRef = useRef(props.onChange);
  const onStartRef = useRef(props.onInteractionStart);
  const onEndRef = useRef(props.onInteractionEnd);
  onChangeRef.current = props.onChange;
  onStartRef.current = props.onInteractionStart;
  onEndRef.current = props.onInteractionEnd;

  const {
    onChange: _onChange,
    onInteractionStart: _onStart,
    onInteractionEnd: _onEnd,
    ...fpvOptions
  } = props;

  useImperativeHandle(
    ref,
    () => ({
      update: (partial) => controlsRef.current?.update(partial),
      resume: () => controlsRef.current?.resume(),
      pause: () => controlsRef.current?.pause(),
      destroy: () => controlsRef.current?.destroy(),
      lock: () => controlsRef.current?.lock(),
      unlock: () => controlsRef.current?.unlock(),
      isLocked: () => controlsRef.current?.isLocked() ?? false,
      getOrigin: () => controlsRef.current?.getOrigin() ?? [0, 0, 0],
      setOrigin: (origin) => controlsRef.current?.setOrigin(origin),
      addEventListener: (type, listener) =>
        controlsRef.current?.addEventListener(type, listener as unknown as PolyControlsListener),
      removeEventListener: (type, listener) =>
        controlsRef.current?.removeEventListener(type, listener as unknown as PolyControlsListener),
      hasEventListener: (type, listener) =>
        controlsRef.current?.hasEventListener(type, listener as unknown as PolyControlsListener) ?? false,
    }),
    [],
  );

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
    const controls = createPolyFirstPersonControls(target, fpvOptions);
    controls.addEventListener("change", () => onChangeRef.current?.());
    controls.addEventListener("start", () => onStartRef.current?.());
    controls.addEventListener("end", () => onEndRef.current?.());
    controlsRef.current = controls;
    return () => {
      controlsRef.current = null;
      controls.destroy();
    };
    // Lifecycle bound to camera context; option updates flow through controls.update().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraElRef, cameraRef, runtimeCameraRef, applyTransformDirect, store]);

  useEffect(() => {
    controlsRef.current?.update(fpvOptions);
  });

  return null;
});
