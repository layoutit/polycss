import { computed, defineComponent, h, provide, ref, watch } from "vue";
import type { PropType } from "vue";
import {
  PerspectiveCamera,
  applyThreePerspectiveCameraProps as applyCameraProps,
} from "@layoutit/polycss-core/three";
import type { Vector3Tuple } from "@layoutit/polycss-core/three";
import { usePolyCamera } from "../camera/useCamera";
import { PolyCameraContextKey } from "../camera/context";

export interface PolyThreePerspectiveCameraProps {
  camera?: PerspectiveCamera;
  fov?: number;
  aspect?: number;
  near?: number;
  far?: number;
  zoom?: number;
  polyZoom?: number;
  perspective?: number;
  viewportHeight?: number;
  position?: Vector3Tuple;
  lookAt?: Vector3Tuple;
  up?: Vector3Tuple;
  class?: string;
}

export const PolyThreePerspectiveCamera = defineComponent({
  name: "PolyThreePerspectiveCamera",
  props: {
    camera: { type: Object as PropType<PerspectiveCamera>, default: undefined },
    fov: { type: Number, default: 50 },
    aspect: { type: Number, default: 1 },
    near: { type: Number, default: 0.1 },
    far: { type: Number, default: 2000 },
    zoom: { type: Number, default: undefined },
    polyZoom: { type: Number, default: undefined },
    perspective: { type: Number, default: undefined },
    viewportHeight: { type: Number, default: undefined },
    position: { type: Array as unknown as PropType<Vector3Tuple>, default: undefined },
    lookAt: { type: Array as unknown as PropType<Vector3Tuple>, default: undefined },
    up: { type: Array as unknown as PropType<Vector3Tuple>, default: undefined },
    class: { type: String, default: undefined },
  },
  setup(props, { slots }) {
    const localCamera = new PerspectiveCamera(props.fov, props.aspect, props.near, props.far);
    const measuredHeight = ref(props.viewportHeight ?? 420);

    const polyCamera = computed(() => applyCameraProps(props.camera ?? localCamera, props).toPolyCameraState({
      zoom: props.polyZoom,
      perspective: props.perspective,
      viewportHeight: props.viewportHeight ?? measuredHeight.value,
    }));
    const cameraOptions = computed(() => ({
      zoom: polyCamera.value.zoom,
      target: polyCamera.value.target,
      rotX: polyCamera.value.rotX,
      rotY: polyCamera.value.rotY,
      distance: polyCamera.value.distance,
      projection: "perspective" as const,
      perspectiveStyle: `${polyCamera.value.perspective}px`,
    }));

    const {
      store,
      cameraRef,
      runtimeCameraRef,
      runtimeSceneRef,
      sceneElRef,
      cameraElRef,
      autoCenterOffset,
      applyTransformDirect,
    } = usePolyCamera(cameraOptions);

    provide(PolyCameraContextKey, { store, cameraRef, runtimeCameraRef, runtimeSceneRef, sceneElRef, cameraElRef, autoCenterOffset, applyTransformDirect });

    watch(cameraElRef, (el, _prev, onCleanup) => {
      if (props.viewportHeight !== undefined || !el) return;
      const measure = () => {
        measuredHeight.value = el.getBoundingClientRect().height || el.clientHeight || 420;
      };
      measure();
      if (typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      onCleanup(() => observer.disconnect());
    }, { flush: "post" });

    return () => {
      const perspectiveStyle = `${polyCamera.value.perspective}px`;
      return h(
        "div",
        {
          ref: cameraElRef,
          class: `polycss-camera${props.class ? ` ${props.class}` : ""}`,
          style: { perspective: perspectiveStyle },
          "data-polycss-camera-projection": "perspective",
          "data-polycss-camera-perspective": perspectiveStyle,
          "data-polycss-camera-applied-perspective": perspectiveStyle,
          "data-polycss-camera-zoom": cameraRef.value.state.zoom,
          "data-polycss-camera-distance": cameraRef.value.state.distance,
          "data-polycss-camera-rot-x": cameraRef.value.state.rotX,
          "data-polycss-camera-rot-y": cameraRef.value.state.rotY,
          "data-polycss-camera-target": cameraRef.value.state.target.join(","),
        },
        slots.default?.(),
      );
    };
  },
});
