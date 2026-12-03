/**
 * createSelect — additive selection layer for vanilla PolyCSS scenes.
 * Delegates selection state and click semantics to the shared
 * `createSelectionController` used across vanilla, React, and Vue.
 */
import type { PolyMeshHandle, PolySceneHandle } from "./createPolyScene";
import { findMeshUnderPoint as findMeshUnderPointInMeshes } from "./meshHitTest";
import { createSelectionController } from "./controls/selectionEngine";

export interface PolySelectOptions {
  /** Allow multiple meshes selected at once. Default false. */
  multiple?: boolean;
  /** When true (default), clicking the background clears selection. */
  clearOnMiss?: boolean;
  /** Optional DOM container restricting selection to meshes contained inside
   *  this element. Meshes outside the scope are ignored on click & hit-test. */
  scopeElement?: HTMLElement;
  /** Optional filter applied to every selection change. */
  filter?: (meshes: PolyMeshHandle[]) => PolyMeshHandle[];
  /** Fires after every selection change with the new array. */
  onChange?: (meshes: PolyMeshHandle[]) => void;
  /** Fires when a click resolves to no mesh (background click). */
  onPointerMissed?: (event: MouseEvent) => void;
}

export interface PolySelectionHandle {
  /** Current selection. Reference is stable until selection changes. */
  readonly selected: ReadonlyArray<PolyMeshHandle>;
  /** Replace selection wholesale. */
  set(next: PolyMeshHandle[]): void;
  /** Add to selection (or replace, when `multiple` is false). */
  add(mesh: PolyMeshHandle): void;
  /** Remove from selection. No-op if not present. */
  remove(mesh: PolyMeshHandle): void;
  /** Toggle membership. */
  toggle(mesh: PolyMeshHandle): void;
  /** Clear selection. */
  clear(): void;
  /** Membership test. */
  has(mesh: PolyMeshHandle): boolean;
  /** Remove the host listener. Idempotent. */
  destroy(): void;
}

export function createSelect(
  scene: PolySceneHandle,
  options: PolySelectOptions = {},
): PolySelectionHandle {
  const subscribers = new Set<(meshes: PolyMeshHandle[]) => void>();
  if (options.onChange) subscribers.add(options.onChange);

  function isSelectableMesh(mesh: PolyMeshHandle): boolean {
    if (mesh.element.classList.contains("polycss-transform-gizmo")) return false;
    if (options.scopeElement && !options.scopeElement.contains(mesh.element)) return false;
    return true;
  }

  const controller = createSelectionController<PolyMeshHandle>({
    getMultiple: () => Boolean(options.multiple),
    getClearOnMiss: () => options.clearOnMiss !== false,
    getFilter: () => options.filter,
    shouldIgnoreTarget: (target) => Boolean(target?.closest(".polycss-transform-gizmo")),
    resolveTarget: (target, clientX, clientY) => {
      const direct = scene.findMeshByElement(target);
      return (
        (direct && isSelectableMesh(direct) ? direct : null) ??
        findMeshUnderPointInMeshes(scene.meshes(), clientX, clientY, isSelectableMesh)
      );
    },
    onChange: (next) => {
      for (const fn of subscribers) {
        try {
          fn(next);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.error("[polycss/createSelect] onChange threw:", err);
        }
      }
    },
    onPointerMissed: (event) => options.onPointerMissed?.(event),
    skipEmptyClear: true,
  });

  const detach = controller.attach(scene.host);

  function destroy(): void {
    detach();
    subscribers.clear();
  }

  return {
    get selected() {
      return controller.selected;
    },
    set: controller.set,
    add: controller.add,
    remove: controller.remove,
    toggle: controller.toggle,
    clear: controller.clear,
    has: controller.has,
    destroy,
  };
}
