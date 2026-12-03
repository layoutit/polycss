/**
 * <PolyOrbitControls> — thin Vue 3 wrapper over `createPolyOrbitControls`
 * from `@layoutit/polycss/runtime`.
 */
import {
  defineComponent,
  inject,
  onBeforeUnmount,
  onMounted,
  watch,
} from "vue";
import type { PropType } from "vue";
import type { PolyControlsAnimateOptions, Vec3 } from "@layoutit/polycss-core";
import {
  createPolyOrbitControls,
  type PolyCameraControlTarget,
  type PolyOrbitControlsHandle,
} from "@layoutit/polycss/runtime";
import { PolyCameraContextKey } from "../camera/context";

export type { PolyControlsAnimateOptions } from "@layoutit/polycss-core";

export interface PolyOrbitControlsCamera {
  rotX: number;
  rotY: number;
  zoom: number;
  target: Vec3;
  distance: number;
}

export interface PolyOrbitControlsProps {
  drag?: boolean;
  wheel?: boolean;
  dolly?: boolean;
  invert?: boolean | number;
  minZoom?: number;
  maxZoom?: number;
  minDistance?: number;
  maxDistance?: number;
  animate?: false | PolyControlsAnimateOptions;
}

export const PolyOrbitControls = defineComponent({
  name: "PolyOrbitControls",
  props: {
    drag: { type: Boolean, default: true },
    wheel: { type: Boolean, default: true },
    dolly: { type: Boolean, default: false },
    invert: { type: [Boolean, Number] as PropType<boolean | number>, default: false },
    minZoom: { type: Number, default: 0.1 },
    maxZoom: { type: Number, default: 10 },
    minDistance: { type: Number, default: 0 },
    maxDistance: { type: Number, default: Infinity },
    animate: {
      type: [Boolean, Object] as PropType<false | PolyControlsAnimateOptions>,
      default: false,
    },
  },
  emits: {
    change: (_camera: PolyOrbitControlsCamera) => true,
    "interaction-start": (_camera: PolyOrbitControlsCamera) => true,
    "interaction-end": (_camera: PolyOrbitControlsCamera) => true,
  },
  setup(props, { emit }) {
    const ctx = inject(PolyCameraContextKey, null);
    if (!ctx) {
      if (typeof console !== "undefined") {
        console.warn("[polycss] <PolyOrbitControls> must be used inside <PolyCamera>.");
      }
      return () => null;
    }

    const { store, cameraRef, runtimeCameraRef, cameraElRef, applyTransformDirect } = ctx;
    let controls: PolyOrbitControlsHandle | null = null;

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
      controls = createPolyOrbitControls(target, {
        drag: props.drag,
        wheel: props.wheel,
        dolly: props.dolly,
        invert: props.invert,
        minZoom: props.minZoom,
        maxZoom: props.maxZoom,
        minDistance: props.minDistance,
        maxDistance: props.maxDistance,
        animate: props.animate,
      });
      controls.addEventListener("change", (ev) => emit("change", ev.camera));
      controls.addEventListener("start", (ev) => emit("interaction-start", ev.camera));
      controls.addEventListener("end", (ev) => emit("interaction-end", ev.camera));
    });

    watch(
      () => [
        props.drag,
        props.wheel,
        props.dolly,
        props.invert,
        props.minZoom,
        props.maxZoom,
        props.minDistance,
        props.maxDistance,
        props.animate,
      ],
      () => {
        controls?.update({
          drag: props.drag,
          wheel: props.wheel,
          dolly: props.dolly,
          invert: props.invert,
          minZoom: props.minZoom,
          maxZoom: props.maxZoom,
          minDistance: props.minDistance,
          maxDistance: props.maxDistance,
          animate: props.animate,
        });
      },
    );

    onBeforeUnmount(() => {
      controls?.destroy();
      controls = null;
    });

    return () => null;
  },
});
