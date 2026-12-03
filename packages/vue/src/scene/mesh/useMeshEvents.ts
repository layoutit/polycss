/**
 * useMeshEvents — pointer-event synthesis over `@layoutit/polycss/internal`'s
 * `buildPolyPointerEvent` and wrapper DOM handler wiring for Vue `<PolyMesh>`.
 */
import { buildPolyPointerEvent } from "@layoutit/polycss/internal";
import type { PolyCameraContextValue } from "../../camera/context";
import {
  findPolyMeshHandle,
  type PolyEventHandler,
  type PolyMeshHandle,
} from "../events";

export interface MeshEventsProps {
  onClick?: PolyEventHandler<MouseEvent>;
  onContextMenu?: PolyEventHandler<MouseEvent>;
  onDoubleClick?: PolyEventHandler<MouseEvent>;
  onWheel?: PolyEventHandler<WheelEvent>;
  onPointerDown?: PolyEventHandler<PointerEvent>;
  onPointerUp?: PolyEventHandler<PointerEvent>;
  onPointerMove?: PolyEventHandler<PointerEvent>;
  onPointerOver?: PolyEventHandler<PointerEvent>;
  onPointerOut?: PolyEventHandler<PointerEvent>;
  onPointerEnter?: PolyEventHandler<PointerEvent>;
  onPointerLeave?: PolyEventHandler<PointerEvent>;
  onPointerCancel?: PolyEventHandler<PointerEvent>;
}

export function useMeshEvents({
  props,
  cameraCtx,
  handle,
}: {
  props: MeshEventsProps;
  cameraCtx: PolyCameraContextValue | null;
  handle: PolyMeshHandle;
}) {
  let pointerDownAt: { x: number; y: number } | null = null;

  function dispatch<E extends Event>(
    handler: PolyEventHandler<E> | undefined,
    nativeEvent: E,
    clientX: number,
    clientY: number,
  ): void {
    if (!handler) return;
    handler(
      buildPolyPointerEvent({
        handle,
        nativeEvent,
        clientX,
        clientY,
        cameraEl: cameraCtx?.cameraElRef.value,
        pointerDownAt,
        resolveHandle: findPolyMeshHandle,
      }),
    );
  }

  const buildHandlers = (): Record<string, (e: Event) => void> => {
    const handlers: Record<string, (e: Event) => void> = {};
    if (props.onClick) {
      handlers.onClick = (e) => {
        const m = e as MouseEvent;
        dispatch(props.onClick, m, m.clientX, m.clientY);
      };
    }
    if (props.onContextMenu) {
      handlers.onContextmenu = (e) => {
        const m = e as MouseEvent;
        dispatch(props.onContextMenu, m, m.clientX, m.clientY);
      };
    }
    if (props.onDoubleClick) {
      handlers.onDblclick = (e) => {
        const m = e as MouseEvent;
        dispatch(props.onDoubleClick, m, m.clientX, m.clientY);
      };
    }
    if (props.onWheel) {
      handlers.onWheel = (e) => {
        const m = e as WheelEvent;
        dispatch(props.onWheel, m, m.clientX, m.clientY);
      };
    }
    handlers.onPointerdown = (e) => {
      const p = e as PointerEvent;
      pointerDownAt = { x: p.clientX, y: p.clientY };
      dispatch(props.onPointerDown, p, p.clientX, p.clientY);
    };
    handlers.onPointerup = (e) => {
      const p = e as PointerEvent;
      dispatch(props.onPointerUp, p, p.clientX, p.clientY);
      pointerDownAt = null;
    };
    if (props.onPointerMove) {
      handlers.onPointermove = (e) => {
        const p = e as PointerEvent;
        dispatch(props.onPointerMove, p, p.clientX, p.clientY);
      };
    }
    if (props.onPointerOver || props.onPointerEnter) {
      handlers.onPointerenter = (e) => {
        const p = e as PointerEvent;
        dispatch(props.onPointerOver, p, p.clientX, p.clientY);
        dispatch(props.onPointerEnter, p, p.clientX, p.clientY);
      };
    }
    if (props.onPointerOut || props.onPointerLeave) {
      handlers.onPointerleave = (e) => {
        const p = e as PointerEvent;
        dispatch(props.onPointerOut, p, p.clientX, p.clientY);
        dispatch(props.onPointerLeave, p, p.clientX, p.clientY);
      };
    }
    if (props.onPointerCancel) {
      handlers.onPointercancel = (e) => {
        const p = e as PointerEvent;
        dispatch(props.onPointerCancel, p, p.clientX, p.clientY);
        pointerDownAt = null;
      };
    }
    return handlers;
  };

  return { buildHandlers };
}
