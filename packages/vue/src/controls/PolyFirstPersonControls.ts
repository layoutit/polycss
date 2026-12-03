/**
 * <PolyFirstPersonControls> — thin Vue 3 wrapper over
 * `createPolyFirstPersonControls` from `@layoutit/polycss/runtime`.
 */
import {
  defineComponent,
  inject,
  onBeforeUnmount,
  onMounted,
  watch,
} from "vue";
import type { PolyFirstPersonControlsOptions } from "@layoutit/polycss-core";
import {
  createPolyFirstPersonControls,
  type PolyCameraControlTarget,
  type PolyControlsListener,
  type PolyFirstPersonControlsHandle as RuntimeFpvHandle,
} from "@layoutit/polycss/runtime";
import { PolyCameraContextKey } from "../camera/context";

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

export const PolyFirstPersonControls = defineComponent({
  name: "PolyFirstPersonControls",
  props: {
    enabled: { type: Boolean, default: true },
    lookEnabled: { type: Boolean, default: true },
    moveEnabled: { type: Boolean, default: true },
    jumpEnabled: { type: Boolean, default: true },
    crouchEnabled: { type: Boolean, default: true },
    lookSensitivity: { type: Number, default: 0.15 },
    invertY: { type: Boolean, default: false },
    moveSpeed: { type: Number, default: 5 },
    jumpVelocity: { type: Number, default: 7 },
    gravity: { type: Number, default: 18 },
    eyeHeight: { type: Number, default: 1.7 },
    crouchHeight: { type: Number, default: 1 },
    groundZ: { type: Number, default: 0 },
    minPitch: { type: Number, default: 5 },
    maxPitch: { type: Number, default: 175 },
  },
  emits: {
    change: (_origin: [number, number, number]) => true,
    "interaction-start": (_origin: [number, number, number]) => true,
    "interaction-end": (_origin: [number, number, number]) => true,
  },
  setup(props, { emit, expose }) {
    const ctx = inject(PolyCameraContextKey, null);
    if (!ctx) {
      if (typeof console !== "undefined") {
        console.warn("[polycss] <PolyFirstPersonControls> must be used inside <PolyCamera>.");
      }
      expose({});
      return () => null;
    }

    const { store, cameraRef, runtimeCameraRef, cameraElRef, applyTransformDirect } = ctx;
    let controls: RuntimeFpvHandle | null = null;

    const handle: PolyFirstPersonControlsHandle = {
      update: (partial) => controls?.update(partial),
      resume: () => controls?.resume(),
      pause: () => controls?.pause(),
      destroy: () => controls?.destroy(),
      lock: () => controls?.lock(),
      unlock: () => controls?.unlock(),
      isLocked: () => controls?.isLocked() ?? false,
      getOrigin: () => controls?.getOrigin() ?? [0, 0, 0],
      setOrigin: (origin) => controls?.setOrigin(origin),
      addEventListener: (type, listener) =>
        controls?.addEventListener(type, listener as unknown as PolyControlsListener),
      removeEventListener: (type, listener) =>
        controls?.removeEventListener(type, listener as unknown as PolyControlsListener),
      hasEventListener: (type, listener) =>
        controls?.hasEventListener(type, listener as unknown as PolyControlsListener) ?? false,
    };
    expose(handle);

    onMounted(() => {
      const el = cameraElRef.value;
      if (!el) return;
      const target: PolyCameraControlTarget = {
        host: el,
        cameraEl: el,
        camera: (runtimeCameraRef?.value ?? cameraRef.value) as PolyCameraControlTarget["camera"],
        applyCamera: () => {
          applyTransformDirect();
          store.updateCameraFromRef(cameraRef.value);
        },
      };
      controls = createPolyFirstPersonControls(target, { ...props });
      controls.addEventListener("change", () => emit("change", controls!.getOrigin()));
      controls.addEventListener("start", () => emit("interaction-start", controls!.getOrigin()));
      controls.addEventListener("end", () => emit("interaction-end", controls!.getOrigin()));
    });

    watch(
      () => ({ ...props }),
      (next) => {
        controls?.update(next);
      },
    );

    onBeforeUnmount(() => {
      controls?.destroy();
      controls = null;
    });

    return () => null;
  },
});
