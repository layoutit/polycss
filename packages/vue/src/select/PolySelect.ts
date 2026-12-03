/**
 * `<PolySelect>` (Vue) — thin Vue wrapper over `@layoutit/polycss/internal`'s
 * shared `createSelectionController`.
 */
import {
  defineComponent,
  h,
  inject,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  computed,
  type ComputedRef,
  type InjectionKey,
  type PropType,
} from "vue";
import { createSelectionController } from "@layoutit/polycss/internal";
import {
  findPolyMeshHandle,
  findMeshUnderPoint as findMeshUnderPointShared,
  type PolyMeshHandle,
} from "../scene/events";
import { PolyCameraContextKey } from "../camera";

export interface PolySelectProps {
  multiple?: boolean;
  clearOnMiss?: boolean;
  filter?: (meshes: PolyMeshHandle[]) => PolyMeshHandle[];
  onChange?: (meshes: PolyMeshHandle[]) => void;
  onPointerMissed?: (event: MouseEvent) => void;
}

export interface PolySelectionApi {
  selected: ReadonlyArray<PolyMeshHandle>;
  set(next: PolyMeshHandle[]): void;
  add(handle: PolyMeshHandle): void;
  remove(handle: PolyMeshHandle): void;
  toggle(handle: PolyMeshHandle): void;
  clear(): void;
  has(handle: PolyMeshHandle): boolean;
}

export const PolySelectionContextKey: InjectionKey<{
  selected: ComputedRef<PolyMeshHandle[]>;
  api: PolySelectionApi;
}> = Symbol("polycss.selection");

export const PolySelect = defineComponent({
  name: "PolySelect",
  props: {
    multiple: { type: Boolean, default: false },
    clearOnMiss: { type: Boolean, default: true },
    filter: {
      type: Function as PropType<(meshes: PolyMeshHandle[]) => PolyMeshHandle[]>,
      default: undefined,
    },
  },
  emits: {
    change: (_meshes: PolyMeshHandle[]) => true,
    pointerMissed: (_event: MouseEvent) => true,
  },
  setup(props, { emit, slots }) {
    const selectedRef = shallowRef<PolyMeshHandle[]>([]);
    const selected = computed(() => selectedRef.value);

    const controller = createSelectionController<PolyMeshHandle>({
      getMultiple: () => props.multiple,
      getClearOnMiss: () => props.clearOnMiss,
      getFilter: () => props.filter,
      shouldIgnoreTarget: (target) => Boolean(target?.closest?.("[data-poly-transform-controls]")),
      resolveTarget: (target, clientX, clientY) =>
        findPolyMeshHandle(target) ??
        findMeshUnderPointShared(
          clientX,
          clientY,
          (meshEl) => !meshEl.closest("[data-poly-transform-controls]"),
        ),
      onChange: (next) => {
        selectedRef.value = next;
        emit("change", next);
      },
      onPointerMissed: (event) => emit("pointerMissed", event),
    });

    const api: PolySelectionApi = {
      get selected() {
        return selectedRef.value;
      },
      set: controller.set,
      add: controller.add,
      remove: controller.remove,
      toggle: controller.toggle,
      clear: controller.clear,
      has: controller.has,
    };

    provide(PolySelectionContextKey, { selected, api });

    const cameraCtx = inject(PolyCameraContextKey, undefined);
    let detach: (() => void) | null = null;
    onMounted(() => {
      const cameraEl = cameraCtx?.cameraElRef.value;
      if (!cameraEl) return;
      detach = controller.attach(cameraEl);
    });
    onBeforeUnmount(() => {
      detach?.();
    });

    return () =>
      h(
        "div",
        {
          style: { display: "contents" },
          "data-poly-select": "",
        },
        slots.default?.(),
      );
  },
});

/** Read the current selection from the nearest enclosing `<PolySelect>`. */
export function usePolySelect(): ComputedRef<PolyMeshHandle[]> {
  const ctx = inject(PolySelectionContextKey, undefined);
  if (!ctx) return ref<PolyMeshHandle[]>([]) as unknown as ComputedRef<PolyMeshHandle[]>;
  return ctx.selected;
}

/** Read the imperative selection API. Throws when used outside `<PolySelect>`. */
export function usePolySelectionApi(): PolySelectionApi {
  const ctx = inject(PolySelectionContextKey, undefined);
  if (!ctx) {
    throw new Error("polycss: usePolySelectionApi must be used inside <PolySelect>.");
  }
  return ctx.api;
}
