/**
 * <PolySelect> — thin React wrapper over `@layoutit/polycss/runtime`'s shared
 * `createSelectionController`.
 */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { createSelectionController } from "@layoutit/polycss/runtime";
import {
  findPolyMeshHandle,
  findMeshUnderPoint as findMeshUnderPointShared,
  type PolyMeshHandle,
} from "../scene/events";
import { PolyCameraContext } from "../camera/context";

export interface PolySelectionApi {
  /** Current selection. Stable reference between renders unless changed. */
  selected: PolyMeshHandle[];
  /** Replace selection wholesale. */
  set(next: PolyMeshHandle[]): void;
  /** Add to selection (or replace, when `multiple` is false). */
  add(handle: PolyMeshHandle): void;
  /** Remove from selection. No-op if not present. */
  remove(handle: PolyMeshHandle): void;
  /** Toggle membership. */
  toggle(handle: PolyMeshHandle): void;
  /** Clear selection. */
  clear(): void;
  /** Membership test. */
  has(handle: PolyMeshHandle): boolean;
}

const SelectContext = createContext<PolySelectionApi | null>(null);

export interface PolySelectProps {
  /** Allow multiple meshes selected at once. Default false. */
  multiple?: boolean;
  /** Optional filter applied to every selection change. */
  filter?: (meshes: PolyMeshHandle[]) => PolyMeshHandle[];
  /** Fires after every selection change with the new array. */
  onChange?: (meshes: PolyMeshHandle[]) => void;
  /** Fires when a click resolves to no mesh ancestor (background click). */
  onPointerMissed?: (event: ReactMouseEvent<HTMLDivElement>) => void;
  /** When true (default), clicking the background clears selection. */
  clearOnMiss?: boolean;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

export function PolySelect({
  multiple = false,
  filter,
  onChange,
  onPointerMissed,
  clearOnMiss = true,
  children,
  className,
  style,
}: PolySelectProps) {
  const [selected, setSelectedState] = useState<PolyMeshHandle[]>([]);

  const propsRef = useRef({ multiple, filter, onChange, onPointerMissed, clearOnMiss });
  propsRef.current = { multiple, filter, onChange, onPointerMissed, clearOnMiss };

  const controllerRef = useRef<ReturnType<typeof createSelectionController<PolyMeshHandle>> | null>(
    null,
  );
  if (!controllerRef.current) {
    controllerRef.current = createSelectionController<PolyMeshHandle>({
      getMultiple: () => propsRef.current.multiple,
      getClearOnMiss: () => propsRef.current.clearOnMiss,
      getFilter: () => propsRef.current.filter,
      shouldIgnoreTarget: (target) => Boolean(target?.closest?.("[data-poly-transform-controls]")),
      resolveTarget: (target, clientX, clientY) =>
        findPolyMeshHandle(target) ??
        findMeshUnderPointShared(
          clientX,
          clientY,
          (meshEl) => !meshEl.closest("[data-poly-transform-controls]"),
        ),
      onChange: (next) => {
        setSelectedState(next);
        propsRef.current.onChange?.(next);
      },
      onPointerMissed: (event) => {
        propsRef.current.onPointerMissed?.(
          event as unknown as ReactMouseEvent<HTMLDivElement>,
        );
      },
    });
  }
  const controller = controllerRef.current;

  const api = useMemo<PolySelectionApi>(
    () => ({
      selected,
      set: controller.set,
      add: controller.add,
      remove: controller.remove,
      toggle: controller.toggle,
      clear: controller.clear,
      has: (h) => selected.includes(h),
    }),
    [selected, controller],
  );

  const cameraCtx = useContext(PolyCameraContext);
  const cameraElRef = cameraCtx?.cameraElRef;

  useEffect(() => {
    const cameraEl = cameraElRef?.current;
    if (!cameraEl) return;
    return controller.attach(cameraEl);
  }, [cameraElRef, controller]);

  const handleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (cameraCtx) return;
    controller.handleClick(e.nativeEvent);
  };

  // display:contents keeps the wrapper invisible to CSS 3D preserve-3d nesting.
  const wrapperStyle: CSSProperties = { display: "contents", ...style };

  return (
    <SelectContext.Provider value={api}>
      <div
        className={className}
        style={wrapperStyle}
        onClick={handleClick}
        data-poly-select
      >
        {children}
      </div>
    </SelectContext.Provider>
  );
}

/** Read the current selection from the nearest enclosing `<PolySelect>`. */
export function usePolySelect(): PolyMeshHandle[] {
  return useContext(SelectContext)?.selected ?? [];
}

/** Read the imperative selection API. Throws when used outside `<PolySelect>`. */
export function usePolySelectionApi(): PolySelectionApi {
  const ctx = useContext(SelectContext);
  if (!ctx) {
    throw new Error("polycss: usePolySelectionApi must be used inside <PolySelect>.");
  }
  return ctx;
}
