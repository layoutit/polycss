import { useCameraContext } from "@layoutit/polycss-react";
import { useEffect, useRef } from "react";
import type { SceneOptionsState } from "../../../types";
import { projectScreenToWorldGround } from "../../geometry/screenToWorld";
import type { BuilderPlacementTarget, BuilderToolMode } from "../../types";
import { LEGACY_ZOOM_COMPAT } from "./constants";
import {
  clampHitToSurface,
  computeSidePlacementTarget,
  highestSurfaceWorldZAt,
  paintLeafFace,
  snapPlacementHit,
  type PlacementSurface,
} from "./placementSurface";

function isUiOverlay(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el?.closest) return false;
  return Boolean(el.closest(".builder-tool-ribbon, .shape-picker, .builder-camera-mode, .dn-floating-controls"));
}

export interface BuilderViewportToolControlsProps {
  tool: BuilderToolMode;
  sceneOptions: SceneOptionsState;
  placementSurfaceById: Map<string, PlacementSurface>;
  onAddShapeAt: (target: BuilderPlacementTarget) => void;
  onRemoveItem: (id: string) => void;
  onDraggingChanged: (dragging: boolean) => void;
}

export function BuilderViewportToolControls({
  tool,
  sceneOptions,
  placementSurfaceById,
  onAddShapeAt,
  onRemoveItem,
  onDraggingChanged,
}: BuilderViewportToolControlsProps): null {
  const { store, cameraElRef } = useCameraContext();
  const stateRef = useRef({
    tool,
    sceneOptions,
    placementSurfaceById,
    onAddShapeAt,
    onRemoveItem,
    onDraggingChanged,
  });
  stateRef.current = {
    tool,
    sceneOptions,
    placementSurfaceById,
    onAddShapeAt,
    onRemoveItem,
    onDraggingChanged,
  };
  const downRef = useRef<{ x: number; y: number; target: EventTarget | null } | null>(null);

  useEffect(() => {
    const cameraEl = cameraElRef.current;
    if (!cameraEl) return;

    const projectAt = (clientX: number, clientY: number, planeWorldZ = 0): [number, number] | null => {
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

    const surfaceForTarget = (target: EventTarget | null): PlacementSurface | null => {
      const el = target as Element | null;
      const meshEl = el?.closest(".builder-placed") as HTMLElement | null;
      const id = meshEl?.dataset.polyMeshId;
      if (!id) return null;
      return stateRef.current.placementSurfaceById.get(id) ?? null;
    };

    const onPointerDown = (event: PointerEvent): void => {
      if (stateRef.current.tool === "move") return;
      if (event.button !== 0 || event.isPrimary === false) return;
      if (isUiOverlay(event.target)) return;
      downRef.current = { x: event.clientX, y: event.clientY, target: event.target };
    };

    const onClick = (event: MouseEvent): void => {
      const state = stateRef.current;
      if (state.tool === "move") return;
      if (isUiOverlay(event.target)) return;
      const down = downRef.current;
      downRef.current = null;
      if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 8) return;

      if (state.tool === "remove") {
        const el = event.target as Element | null;
        const meshEl = el?.closest(".builder-placed") as HTMLElement | null;
        const id = meshEl?.dataset.polyMeshId;
        if (!id) return;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        state.onRemoveItem(id);
        return;
      }

      const face = paintLeafFace(event.target);
      const surface = face !== "other" ? surfaceForTarget(event.target) : null;
      let hit: [number, number] | null = null;
      let surfaceWorldZ: number | null = null;
      if (surface && face === "top") {
        const projected = projectAt(event.clientX, event.clientY, surface.surfaceWorldZ);
        if (!projected) return;
        hit = clampHitToSurface(snapPlacementHit(projected, state.sceneOptions), surface, state.sceneOptions);
        surfaceWorldZ = highestSurfaceWorldZAt(
          hit[0],
          hit[1],
          surface,
          state.placementSurfaceById,
          state.sceneOptions.gridResolution,
        );
      } else if (surface && face === "side") {
        const projected = projectAt(event.clientX, event.clientY, surface.baseWorldZ);
        if (!projected) return;
        hit = computeSidePlacementTarget(projected, surface, state.sceneOptions);
        surfaceWorldZ = surface.baseWorldZ;
      } else {
        const projected = projectAt(event.clientX, event.clientY);
        if (!projected) return;
        hit = snapPlacementHit(projected, state.sceneOptions);
      }
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      state.onAddShapeAt({
        worldX: hit[0],
        worldY: hit[1],
        ...(surfaceWorldZ !== null ? { surfaceWorldZ } : null),
      });
    };

    cameraEl.addEventListener("pointerdown", onPointerDown, true);
    cameraEl.addEventListener("click", onClick, true);
    return () => {
      cameraEl.removeEventListener("pointerdown", onPointerDown, true);
      cameraEl.removeEventListener("click", onClick, true);
      downRef.current = null;
      stateRef.current.onDraggingChanged(false);
    };
  }, [cameraElRef, store]);

  return null;
}
