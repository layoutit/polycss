import { useCameraContext } from "@layoutit/polycss-react";
import { useEffect, useRef } from "react";
import type { SceneOptionsState } from "../../../types";
import { projectScreenToWorldGround } from "../../geometry/screenToWorld";
import type { PlacedItem } from "../../types";
import { LEGACY_ZOOM_COMPAT } from "./constants";
import { selectedSurfaceWorldZ } from "./placementSurface";

function swallowNextClick(): void {
  const swallow = (e: Event): void => {
    e.stopPropagation();
    e.stopImmediatePropagation();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", swallow, true), 0);
}

function zArrowDirectionFromTarget(target: Element | null): 1 | -1 | null {
  const arrow = target?.closest(".polycss-transform-arrow--z, .polycss-transform-arrow---z");
  if (!arrow) return null;
  return arrow.classList.contains("polycss-transform-arrow---z") ? -1 : 1;
}

function zArrowDirectionFromPoint(clientX: number, clientY: number): 1 | -1 | null {
  for (const [selector, direction] of [
    [".polycss-transform-arrow--z", 1],
    [".polycss-transform-arrow---z", -1],
  ] as const) {
    const arrow = document.querySelector(selector);
    if (!arrow) continue;
    const leaves = arrow.querySelectorAll("b,i,s,u,q,svg");
    for (const leaf of leaves) {
      const rect = leaf.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) continue;
      if (
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      ) {
        return direction;
      }
    }
  }
  return null;
}

export interface BuilderSelectedMeshInteractionControlsProps {
  selected: PlacedItem | null;
  sceneOptions: SceneOptionsState;
  enabled: boolean;
  onSelectedMeshDrag: (id: string, worldX: number, worldY: number) => void;
  onDraggingChanged: (dragging: boolean) => void;
  onStepSelectedElevation: (direction: 1 | -1) => void;
}

export function BuilderSelectedMeshInteractionControls({
  selected,
  sceneOptions,
  enabled,
  onSelectedMeshDrag,
  onDraggingChanged,
  onStepSelectedElevation,
}: BuilderSelectedMeshInteractionControlsProps): null {
  const { store, cameraElRef } = useCameraContext();
  const stateRef = useRef({
    selected,
    sceneOptions,
    enabled,
    onSelectedMeshDrag,
    onDraggingChanged,
    onStepSelectedElevation,
  });
  stateRef.current = {
    selected,
    sceneOptions,
    enabled,
    onSelectedMeshDrag,
    onDraggingChanged,
    onStepSelectedElevation,
  };
  const dragRef = useRef<{
    id: string;
    pointerId: number;
    planeWorldZ: number;
    offsetX: number;
    offsetY: number;
    startX: number;
    startY: number;
  } | null>(null);

  useEffect(() => {
    const cameraEl = cameraElRef.current;
    if (!cameraEl) return;

    const armClickSwallow = swallowNextClick;

    const projectAt = (clientX: number, clientY: number, planeWorldZ: number): [number, number] | null => {
      const opts = stateRef.current.sceneOptions;
      return projectScreenToWorldGround({
        clientX,
        clientY,
        cameraEl,
        sceneOptions: { ...opts, zoom: opts.zoom * LEGACY_ZOOM_COMPAT },
        autoCenterOffset: store.getState().autoCenterOffset,
        planeWorldZ,
      });
    };

    const armZClickSwallow = (pointerId: number): void => {
      const onUp = (event: PointerEvent): void => {
        if (event.pointerId !== pointerId) return;
        window.removeEventListener("pointerup", onUp, true);
        window.removeEventListener("pointercancel", onUp, true);
        armClickSwallow();
      };
      window.addEventListener("pointerup", onUp, true);
      window.addEventListener("pointercancel", onUp, true);
    };

    const onPointerDown = (event: PointerEvent): void => {
      if (!stateRef.current.enabled) return;
      if (event.button !== 0 || event.isPrimary === false) return;
      const target = event.target as Element | null;

      const zDirection = zArrowDirectionFromTarget(target) ?? zArrowDirectionFromPoint(event.clientX, event.clientY);
      if (zDirection) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        stateRef.current.onStepSelectedElevation(zDirection);
        armZClickSwallow(event.pointerId);
        return;
      }

      if (target?.closest(".polycss-transform-gizmo")) return;
      const current = stateRef.current.selected;
      if (!current) return;
      const meshEl = target?.closest(".builder-placed.is-selected") as HTMLElement | null;
      if (!meshEl || meshEl.dataset.polyMeshId !== current.id) return;

      const planeWorldZ = selectedSurfaceWorldZ(current);
      const hit = projectAt(event.clientX, event.clientY, planeWorldZ);
      if (!hit) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      dragRef.current = {
        id: current.id,
        pointerId: event.pointerId,
        planeWorldZ,
        offsetX: current.worldX - hit[0],
        offsetY: current.worldY - hit[1],
        startX: event.clientX,
        startY: event.clientY,
      };
      cameraEl.style.cursor = "grabbing";
      stateRef.current.onDraggingChanged(true);
    };

    const onPointerMove = (event: PointerEvent): void => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      const hit = projectAt(event.clientX, event.clientY, drag.planeWorldZ);
      if (!hit) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      stateRef.current.onSelectedMeshDrag(drag.id, hit[0] + drag.offsetX, hit[1] + drag.offsetY);
    };

    const onPointerDone = (event: PointerEvent): void => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      dragRef.current = null;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      cameraEl.style.cursor = stateRef.current.sceneOptions.interactive ? "grab" : "";
      stateRef.current.onDraggingChanged(false);
      armClickSwallow();
    };

    cameraEl.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerDone, true);
    window.addEventListener("pointercancel", onPointerDone, true);

    return () => {
      cameraEl.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", onPointerDone, true);
      window.removeEventListener("pointercancel", onPointerDone, true);
      if (dragRef.current) {
        dragRef.current = null;
        stateRef.current.onDraggingChanged(false);
      }
    };
  }, [cameraElRef, store]);

  return null;
}
