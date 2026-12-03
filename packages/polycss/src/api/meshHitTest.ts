import type { PolyMeshHandle } from "./createPolyScene";

export function pointInMeshElement(
  meshEl: HTMLElement,
  clientX: number,
  clientY: number,
): boolean {
  const polys = Array.from(meshEl.querySelectorAll("i,b,s,u")) as HTMLElement[];
  for (const p of polys) {
    const r = p.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (
      clientX >= r.left &&
      clientX <= r.right &&
      clientY >= r.top &&
      clientY <= r.bottom
    ) {
      return true;
    }
  }
  return false;
}

export function findMeshUnderPoint(
  meshes: Iterable<PolyMeshHandle>,
  clientX: number,
  clientY: number,
  filter?: (mesh: PolyMeshHandle) => boolean,
): PolyMeshHandle | null {
  for (const mesh of meshes) {
    if (filter && !filter(mesh)) continue;
    if (pointInMeshElement(mesh.element, clientX, clientY)) return mesh;
  }
  return null;
}

export interface MeshElementRegistry<THandle> {
  registerMeshElement(el: HTMLElement, handle: THandle): void;
  unregisterMeshElement(el: HTMLElement): void;
  findPolyMeshHandle(el: Element | null): THandle | null;
  findMeshUnderPoint(
    clientX: number,
    clientY: number,
    filter?: (meshEl: HTMLElement) => boolean,
  ): THandle | null;
}

/**
 * Create a WeakMap-backed DOM-element → mesh-handle registry with ancestor
 * lookup and JS bounding-rect hit-test fallback. Shared by React and Vue.
 */
export function createMeshElementRegistry<THandle>(): MeshElementRegistry<THandle> {
  const registry = new WeakMap<HTMLElement, THandle>();

  function registerMeshElement(el: HTMLElement, handle: THandle): void {
    registry.set(el, handle);
  }

  function unregisterMeshElement(el: HTMLElement): void {
    registry.delete(el);
  }

  function findPolyMeshHandle(el: Element | null): THandle | null {
    let cur: Element | null = el;
    while (cur) {
      if (cur instanceof HTMLElement) {
        const h = registry.get(cur);
        if (h) return h;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function findRegisteredMeshUnderPoint(
    clientX: number,
    clientY: number,
    filter?: (meshEl: HTMLElement) => boolean,
  ): THandle | null {
    if (typeof document === "undefined") return null;
    const meshEls = Array.from(
      document.querySelectorAll(".polycss-mesh"),
    ) as HTMLElement[];
    for (const meshEl of meshEls) {
      if (filter && !filter(meshEl)) continue;
      const handle = findPolyMeshHandle(meshEl);
      if (!handle) continue;
      if (pointInMeshElement(meshEl, clientX, clientY)) return handle;
    }
    return null;
  }

  return {
    registerMeshElement,
    unregisterMeshElement,
    findPolyMeshHandle,
    findMeshUnderPoint: findRegisteredMeshUnderPoint,
  };
}

export interface SynthesizedPolyPointerEvent<THandle, E extends Event = PointerEvent> {
  object: THandle;
  eventObject: THandle;
  intersections: Array<{ object: THandle }>;
  pointer: { x: number; y: number };
  delta: number;
  nativeEvent: E;
  stopPropagation(): void;
}

/**
 * Build a r3f-shaped pointer/mouse/wheel event payload from native DOM inputs,
 * using `document.elementsFromPoint`, camera viewport NDC, and pointerdown delta.
 */
export function buildPolyPointerEvent<THandle, E extends Event>(opts: {
  handle: THandle;
  nativeEvent: E;
  clientX: number;
  clientY: number;
  cameraEl: HTMLElement | null | undefined;
  pointerDownAt: { x: number; y: number } | null;
  resolveHandle: (el: Element | null) => THandle | null;
}): SynthesizedPolyPointerEvent<THandle, E> {
  const { handle, nativeEvent, clientX, clientY, cameraEl, pointerDownAt, resolveHandle } = opts;
  const intersections: Array<{ object: THandle }> = [];
  if (typeof document !== "undefined" && typeof document.elementsFromPoint === "function") {
    const stacked = document.elementsFromPoint(clientX, clientY);
    const seen = new Set<THandle>();
    for (const el of stacked) {
      const h = resolveHandle(el);
      if (h && !seen.has(h)) {
        seen.add(h);
        intersections.push({ object: h });
      }
    }
  }
  let nx = 0;
  let ny = 0;
  if (cameraEl) {
    const r = cameraEl.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      nx = ((clientX - r.left) / r.width) * 2 - 1;
      ny = -(((clientY - r.top) / r.height) * 2 - 1);
    }
  }
  const delta = pointerDownAt
    ? Math.hypot(clientX - pointerDownAt.x, clientY - pointerDownAt.y)
    : 0;
  return {
    object: intersections[0]?.object ?? handle,
    eventObject: handle,
    intersections,
    pointer: { x: nx, y: ny },
    delta,
    nativeEvent,
    stopPropagation: () => nativeEvent.stopPropagation(),
  };
}
