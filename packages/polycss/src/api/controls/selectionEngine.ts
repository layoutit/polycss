/**
 * Shared mesh selection state and click-delegation controller.
 *
 * Used by:
 *   - `createSelect` (`@layoutit/polycss`)
 *   - `<PolySelect>` (`@layoutit/polycss-react`)
 *   - `<PolySelect>` (`@layoutit/polycss-vue`)
 */

export interface SelectionControllerOptions<TMesh> {
  /** Whether multi-selection (shift/meta/ctrl + click, `add`) is enabled. */
  getMultiple: () => boolean;
  /** Whether clicking background clears selection. Default true. */
  getClearOnMiss: () => boolean;
  /** Optional filter applied to every selection update. */
  getFilter: () => ((meshes: TMesh[]) => TMesh[]) | undefined;
  /** Resolve a clicked DOM target or viewport coordinate to a mesh handle. */
  resolveTarget: (target: Element | null, clientX: number, clientY: number) => TMesh | null;
  /** Optional predicate to ignore clicks (e.g. transform gizmo elements). */
  shouldIgnoreTarget?: (target: Element | null) => boolean;
  /** Called whenever selection is committed. */
  onChange: (meshes: TMesh[]) => void;
  /** Called when a click resolves to no mesh. */
  onPointerMissed?: (event: MouseEvent) => void;
  /** When true, `clear()` is a no-op if selection is already empty. Default false. */
  skipEmptyClear?: boolean;
}

export interface SelectionController<TMesh> {
  readonly selected: TMesh[];
  set(next: TMesh[]): void;
  add(mesh: TMesh): void;
  remove(mesh: TMesh): void;
  toggle(mesh: TMesh): void;
  clear(): void;
  has(mesh: TMesh): boolean;
  handleClick(event: MouseEvent): void;
  attach(el: HTMLElement): () => void;
}

export function createSelectionController<TMesh>(
  options: SelectionControllerOptions<TMesh>,
): SelectionController<TMesh> {
  let selected: TMesh[] = [];

  function commit(next: TMesh[]): void {
    const filter = options.getFilter();
    const filtered = filter ? filter(next) : next;
    selected = filtered;
    options.onChange(filtered);
  }

  function set(next: TMesh[]): void {
    commit(next);
  }

  function add(mesh: TMesh): void {
    if (options.getMultiple()) {
      if (selected.includes(mesh)) {
        commit(selected);
        return;
      }
      commit([...selected, mesh]);
    } else {
      commit([mesh]);
    }
  }

  function remove(mesh: TMesh): void {
    if (!selected.includes(mesh)) return;
    commit(selected.filter((item) => item !== mesh));
  }

  function toggle(mesh: TMesh): void {
    if (selected.includes(mesh)) {
      commit(selected.filter((item) => item !== mesh));
    } else if (options.getMultiple()) {
      commit([...selected, mesh]);
    } else {
      commit([mesh]);
    }
  }

  function clear(): void {
    if (options.skipEmptyClear && selected.length === 0) return;
    commit([]);
  }

  function has(mesh: TMesh): boolean {
    return selected.includes(mesh);
  }

  function handleClick(event: MouseEvent): void {
    const target = event.target as Element | null;
    if (options.shouldIgnoreTarget?.(target)) return;
    const handle = options.resolveTarget(target, event.clientX, event.clientY);
    if (!handle) {
      options.onPointerMissed?.(event);
      if (options.getClearOnMiss()) clear();
      return;
    }
    const additive =
      options.getMultiple() && (event.shiftKey || event.metaKey || event.ctrlKey);
    if (additive) {
      toggle(handle);
    } else if (selected.length === 1 && selected[0] === handle) {
      clear();
    } else {
      set([handle]);
    }
  }

  function attach(el: HTMLElement): () => void {
    el.addEventListener("click", handleClick);
    return () => el.removeEventListener("click", handleClick);
  }

  return {
    get selected() {
      return selected;
    },
    set,
    add,
    remove,
    toggle,
    clear,
    has,
    handleClick,
    attach,
  };
}
