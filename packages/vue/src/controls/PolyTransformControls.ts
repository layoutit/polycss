/**
 * `<PolyTransformControls>` (Vue) — thin Vue wrapper over
 * `@layoutit/polycss/internal`'s shared gizmo drag, geometry, and fallback
 * hit-test engine.
 */
import {
  defineComponent,
  h,
  inject,
  onBeforeUnmount,
  onMounted,
  ref,
  computed,
  watch,
  type ComputedRef,
  type PropType,
  type Ref,
} from "vue";
import type { Vec3 } from "@layoutit/polycss-core";
import type { GizmoMode } from "@layoutit/polycss/runtime";
import {
  RING_MASK_INNER_RATIO,
  RING_MASK_OUTER_RATIO,
  attachDeclarativeGizmoFallback,
  buildTransformGizmoEntries,
  computeGizmoWrapperPositionCss,
  startDeclarativeArrowDrag,
  startDeclarativePlaneDrag,
  startDeclarativeRingDrag,
  type DeclarativeGizmoDragState,
  type GizmoArrowSpec,
  type GizmoPlaneSpec,
  type GizmoRingSpec,
  type TransformGizmoCache,
} from "@layoutit/polycss/internal";
import { PolyMesh } from "../scene/PolyMesh";
import type { PolyMeshHandle, PolyPointerEvent } from "../scene/events";
import { PolyCameraContextKey } from "../camera";

export interface PolyTransformControlsObjectChangeEvent {
  object: PolyMeshHandle;
  position?: Vec3;
  rotation?: Vec3;
}

export interface PolyTransformControlsProps {
  object: PolyTransformControlsObject;
  mode?: GizmoMode;
  space?: "world" | "local";
  size?: number;
  showX?: boolean;
  showY?: boolean;
  showZ?: boolean;
  translationSnap?: number | null;
  rotationSnap?: number | null;
  enabled?: boolean;
  onChange?: () => void;
  onObjectChange?: (event: PolyTransformControlsObjectChangeEvent) => void;
  onMouseDown?: () => void;
  onMouseUp?: () => void;
  onDraggingChanged?: (dragging: boolean) => void;
}

/** `object` prop: either a PolyMeshHandle directly or a Vue ref to one. */
export type PolyTransformControlsObject =
  | PolyMeshHandle
  | Ref<PolyMeshHandle | null | undefined>
  | ComputedRef<PolyMeshHandle | null | undefined>
  | null;

function isVueRef(x: unknown): x is Ref<PolyMeshHandle | null | undefined> {
  return !!x && typeof x === "object" && "value" in (x as object);
}

function resolveObject(o: PolyTransformControlsObject): PolyMeshHandle | null {
  if (!o) return null;
  if (isVueRef(o)) return o.value ?? null;
  return o;
}

export const PolyTransformControls = defineComponent({
  name: "PolyTransformControls",
  props: {
    object: { type: null as unknown as PropType<PolyTransformControlsObject>, default: null },
    mode: { type: String as PropType<GizmoMode>, default: "translate" },
    space: { type: String as PropType<"world" | "local">, default: "world" },
    size: { type: Number, default: 1 },
    showX: { type: Boolean, default: true },
    showY: { type: Boolean, default: true },
    showZ: { type: Boolean, default: true },
    translationSnap: { type: Number as PropType<number | null>, default: null },
    rotationSnap: { type: Number as PropType<number | null>, default: null },
    enabled: { type: Boolean, default: true },
  },
  emits: {
    change: () => true,
    objectChange: (_e: PolyTransformControlsObjectChangeEvent) => true,
    mouseDown: () => true,
    mouseUp: () => true,
    draggingChanged: (_d: boolean) => true,
  },
  setup(props, { emit }) {
    const hoveredKey = ref<string | null>(null);
    const draggingKey = ref<string | null>(null);
    const gizmoCache: TransformGizmoCache = new Map();
    const target = computed(() => resolveObject(props.object));

    // Re-evaluate once after mount so ref-based `object` props resolve.
    const tick = ref(0);
    const cameraTick = ref(0);
    const cameraCtx = inject(PolyCameraContextKey, undefined);

    let unsubscribeCamera: (() => void) | null = null;
    let detachFallback: (() => void) | null = null;

    const entries = computed(() => {
      void tick.value;
      void cameraTick.value;
      const t = target.value;
      if (!t) return null;
      const s = cameraCtx?.store.getState().cameraState;
      return buildTransformGizmoEntries({
        mode: props.mode,
        polygons: t.getPolygons(),
        size: props.size,
        showX: props.showX,
        showY: props.showY,
        showZ: props.showZ,
        rotX: s?.rotX ?? 65,
        rotY: s?.rotY ?? 45,
        hoveredKey: hoveredKey.value,
        draggingKey: draggingKey.value,
        cache: gizmoCache,
      });
    });

    function getDragState(): DeclarativeGizmoDragState<PolyMeshHandle> {
      return {
        target: target.value,
        mode: props.mode,
        shaftLengthCss: entries.value?.shaftLengthCss ?? 0,
        enabled: props.enabled,
        showX: props.showX,
        showY: props.showY,
        showZ: props.showZ,
        translationSnap: props.translationSnap,
        rotationSnap: props.rotationSnap,
        onChange: () => emit("change"),
        onObjectChange: (e) => emit("objectChange", e),
        onMouseDown: () => emit("mouseDown"),
        onMouseUp: () => emit("mouseUp"),
        onDraggingChanged: (d) => emit("draggingChanged", d),
        onDraggingKeyChange: (key) => {
          draggingKey.value = key;
        },
      };
    }

    onMounted(() => {
      tick.value++;
      const store = cameraCtx?.store;
      if (store) {
        unsubscribeCamera = store.subscribe(() => {
          cameraTick.value++;
        });
      }
      const cameraEl = cameraCtx?.cameraElRef.value;
      if (cameraEl) {
        detachFallback = attachDeclarativeGizmoFallback(cameraEl, getDragState);
      }
    });

    let activeDragCancel: (() => void) | null = null;

    watch([target, () => props.enabled], ([nextTarget, nextEnabled]) => {
      if (!nextTarget || !nextEnabled) {
        activeDragCancel?.();
        activeDragCancel = null;
      }
    });

    onBeforeUnmount(() => {
      unsubscribeCamera?.();
      detachFallback?.();
      activeDragCancel?.();
      activeDragCancel = null;
    });

    function startFromMeshEvent(
      e: PolyPointerEvent<PointerEvent>,
      run: (wrapper: HTMLElement) => (() => void) | null,
    ): void {
      if (!props.enabled || !target.value) return;
      e.stopPropagation();
      const wrapper = e.eventObject.element?.closest(
        "[data-poly-transform-controls]",
      ) as HTMLElement | null;
      if (!wrapper) return;
      activeDragCancel?.();
      activeDragCancel = run(wrapper);
    }

    function makeArrowPointerDown(spec: GizmoArrowSpec) {
      return (e: PolyPointerEvent<PointerEvent>) =>
        startFromMeshEvent(e, (wrapper) =>
          startDeclarativeArrowDrag(
            spec,
            wrapper,
            e.nativeEvent.clientX,
            e.nativeEvent.clientY,
            getDragState,
          ),
        );
    }

    function makePlanePointerDown(spec: GizmoPlaneSpec) {
      return (e: PolyPointerEvent<PointerEvent>) =>
        startFromMeshEvent(e, (wrapper) =>
          startDeclarativePlaneDrag(
            spec,
            wrapper,
            e.nativeEvent.clientX,
            e.nativeEvent.clientY,
            getDragState,
          ),
        );
    }

    function makeRingPointerDown(spec: GizmoRingSpec) {
      return (e: PolyPointerEvent<PointerEvent>) =>
        startFromMeshEvent(e, (wrapper) =>
          startDeclarativeRingDrag(
            spec,
            wrapper,
            e.nativeEvent.clientX,
            e.nativeEvent.clientY,
            getDragState,
          ),
        );
    }

    function makeHoverHandlers(key: string) {
      return {
        onPointerOver: () => {
          hoveredKey.value = key;
        },
        onPointerOut: () => {
          if (hoveredKey.value === key) hoveredKey.value = null;
        },
      };
    }

    const ringStyle = {
      ["--ring-inner-ratio" as string]: RING_MASK_INNER_RATIO,
      ["--ring-outer-ratio" as string]: RING_MASK_OUTER_RATIO,
    };

    return () => {
      const t = target.value;
      const current = entries.value;
      if (!t || !current) return null;

      const wrapperPos = computeGizmoWrapperPositionCss(t.getPosition(), t.getPolygons());
      const wrapperStyle: Record<string, string | number> = {
        transform: `translate3d(${wrapperPos[0]}px, ${wrapperPos[1]}px, ${wrapperPos[2]}px)`,
        position: "absolute",
        transformStyle: "preserve-3d",
        zIndex: 1000,
      };

      const children = [
        ...current.arrows.map(({ spec, polygons }) =>
          h(PolyMesh, {
            key: `arrow-${spec.key}`,
            polygons,
            class: `polycss-transform-gizmo polycss-transform-arrow polycss-transform-arrow--${spec.key}`,
            textureLighting: "baked",
            onPointerDown: makeArrowPointerDown(spec),
            ...makeHoverHandlers(spec.key),
          }),
        ),
        ...current.planes.map(({ spec, polygons }) =>
          h(PolyMesh, {
            key: `plane-${spec.key}`,
            polygons,
            class: `polycss-transform-gizmo polycss-transform-plane polycss-transform-plane--${spec.key}`,
            textureLighting: "baked",
            onPointerDown: makePlanePointerDown(spec),
            ...makeHoverHandlers(spec.key),
          }),
        ),
        ...current.rings.map(({ spec, polygons }) =>
          h(PolyMesh, {
            key: spec.key,
            polygons,
            class: `polycss-transform-gizmo polycss-transform-ring polycss-transform-ring--${spec.key}`,
            style: ringStyle,
            textureLighting: "baked",
            onPointerDown: makeRingPointerDown(spec),
            ...makeHoverHandlers(spec.key),
          }),
        ),
      ];

      return h(
        "div",
        {
          class: "polycss-transform-controls",
          "data-poly-transform-controls": "",
          "data-poly-mode": props.mode,
          "data-poly-space": props.space,
          style: wrapperStyle,
        },
        children,
      );
    };
  },
});
