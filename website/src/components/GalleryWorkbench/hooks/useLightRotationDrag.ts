import { useEffect, useRef, useState, type RefObject } from "react";
import type { Vec3 as ReactVec3 } from "@layoutit/polycss-react";
import { screenToWorldOnSphere } from "@layoutit/polycss-core";
import type { SceneOptionsState } from "../../types";
import { responsiveZoomScaleForViewport } from "../helpers/responsivePresentation";

const LIGHT_HELPER_TILE = 50;
const LIGHT_HELPER_SELECTOR = ".dn-light-helper";

function initialResponsiveZoomScale(): number {
  if (typeof window === "undefined") return 1;
  return responsiveZoomScaleForViewport(window.innerWidth, window.innerHeight);
}

export function useResponsiveViewportZoomScale(
  viewportRef: RefObject<HTMLDivElement | null>,
): number {
  const [scale, setScale] = useState(initialResponsiveZoomScale);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const updateScale = (width: number, height: number): void => {
      const next = responsiveZoomScaleForViewport(width, height);
      setScale((current) => Math.abs(current - next) < 0.005 ? current : next);
    };
    const readScale = (): void => {
      const rect = viewport.getBoundingClientRect();
      updateScale(rect.width, rect.height);
    };

    readScale();
    window.addEventListener("resize", readScale);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (rect) updateScale(rect.width, rect.height);
        else readScale();
      });
      observer.observe(viewport);
    }

    return () => {
      window.removeEventListener("resize", readScale);
      observer?.disconnect();
    };
  }, [viewportRef]);

  return scale;
}

function wrapDegrees(value: number): number {
  return ((value % 360) + 360) % 360;
}

function clampLightElevation(value: number): number {
  return Math.max(0, Math.min(90, value));
}

export function useLightRotationDrag(
  viewportRef: RefObject<HTMLDivElement | null>,
  sceneOptions: SceneOptionsState,
  helperScale: number,
  helperTarget: [number, number, number],
  gizmoDragging: boolean,
  onCommitScene: (partial: Partial<SceneOptionsState>) => void,
  canPreviewSceneOptions: (options: SceneOptionsState) => boolean,
  onPreviewSceneOptions: (options: SceneOptionsState) => void,
): void {
  const sceneOptionsRef = useRef(sceneOptions);
  const helperScaleRef = useRef(helperScale);
  const helperTargetRef = useRef(helperTarget);
  const gizmoDraggingRef = useRef(gizmoDragging);
  const onCommitSceneRef = useRef(onCommitScene);
  const canPreviewSceneOptionsRef = useRef(canPreviewSceneOptions);
  const onPreviewSceneOptionsRef = useRef(onPreviewSceneOptions);
  sceneOptionsRef.current = sceneOptions;
  helperScaleRef.current = helperScale;
  helperTargetRef.current = helperTarget;
  gizmoDraggingRef.current = gizmoDragging;
  onCommitSceneRef.current = onCommitScene;
  canPreviewSceneOptionsRef.current = canPreviewSceneOptions;
  onPreviewSceneOptionsRef.current = onPreviewSceneOptions;

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    let activePointerId: number | null = null;
    let sphereRadius = 1;
    let previewRaf = 0;
    let dragOptions: SceneOptionsState | null = null;
    let pendingPreviewOptions: SceneOptionsState | null = null;
    let pendingCommit: Pick<SceneOptionsState, "lightAzimuth" | "lightElevation"> | null = null;

    const flushPreview = (): void => {
      previewRaf = 0;
      const options = pendingPreviewOptions;
      pendingPreviewOptions = null;
      if (options) onPreviewSceneOptionsRef.current(options);
    };

    const schedulePreview = (options: SceneOptionsState): void => {
      pendingPreviewOptions = options;
      if (!previewRaf) previewRaf = requestAnimationFrame(flushPreview);
    };

    const cancelPreview = (): void => {
      if (previewRaf) cancelAnimationFrame(previewRaf);
      previewRaf = 0;
      pendingPreviewOptions = null;
    };

    const helperDragEnabled = (): boolean => {
      const options = sceneOptionsRef.current;
      return options.interactive && options.showLight && !gizmoDraggingRef.current;
    };

    const computeAnglesFromCursor = (
      options: SceneOptionsState,
      clientX: number,
      clientY: number,
    ): { lightAzimuth: number; lightElevation: number } | null => {
      const rect = viewport.getBoundingClientRect();
      const ht = helperTargetRef.current;
      const t = options.target as ReactVec3;
      const camArg = {
        rotX: options.rotX,
        rotY: options.rotY,
        zoom: options.zoom * LIGHT_HELPER_TILE,
        target: [t[0] + ht[0], t[1] + ht[1], t[2] + ht[2]] as ReactVec3,
      };
      const hit = screenToWorldOnSphere({
        camera: camArg as unknown as Parameters<typeof screenToWorldOnSphere>[0]["camera"],
        tileSize: LIGHT_HELPER_TILE,
        viewportCenterX: rect.left + rect.width / 2,
        viewportCenterY: rect.top + rect.height / 2,
        mouseX: clientX,
        mouseY: clientY,
        sphereCenter: helperTargetRef.current,
        sphereRadius,
      });
      if (!hit) return null;
      const target = helperTargetRef.current;
      const ox = hit[0] - target[0];
      const oy = hit[1] - target[1];
      const oz = hit[2] - target[2];
      const len = Math.hypot(ox, oy, oz) || 1;
      const nx = ox / len, ny = oy / len, nz = oz / len;
      return {
        lightAzimuth: wrapDegrees((Math.atan2(nx, ny) * 180) / Math.PI),
        lightElevation: clampLightElevation((Math.asin(Math.max(-1, Math.min(1, nz))) * 180) / Math.PI),
      };
    };

    const stopDrag = (event: PointerEvent): void => {
      if (activePointerId !== event.pointerId) return;
      const commit = pendingCommit;
      if (pendingPreviewOptions) {
        if (previewRaf) cancelAnimationFrame(previewRaf);
        flushPreview();
      }
      if (commit) onCommitSceneRef.current(commit);
      activePointerId = null;
      dragOptions = null;
      pendingCommit = null;
      cancelPreview();
      viewport.classList.remove("is-light-rotating");
      try { viewport.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    };

    const onPointerDown = (event: PointerEvent): void => {
      if (activePointerId !== null) return;
      if (event.isPrimary === false) return;
      if (event.button !== 0) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("[data-poly-transform-controls]")) return;
      const helper = target?.closest<HTMLElement>(LIGHT_HELPER_SELECTOR) ?? null;
      if (!helper || !helperDragEnabled()) return;
      event.preventDefault();
      event.stopPropagation();
      activePointerId = event.pointerId;
      dragOptions = sceneOptionsRef.current;
      pendingCommit = null;
      sphereRadius = Math.max(0.001, helperScaleRef.current * 0.7);
      viewport.classList.add("is-light-rotating");
      try { viewport.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    };

    const onPointerMove = (event: PointerEvent): void => {
      if (activePointerId !== event.pointerId) return;
      if (!helperDragEnabled()) {
        stopDrag(event);
        return;
      }
      event.preventDefault();
      const baseOptions = dragOptions ?? sceneOptionsRef.current;
      const nextAngles = computeAnglesFromCursor(baseOptions, event.clientX, event.clientY);
      if (!nextAngles) return;
      if (!canPreviewSceneOptionsRef.current(baseOptions)) {
        onCommitSceneRef.current(nextAngles);
        dragOptions = { ...baseOptions, ...nextAngles };
        pendingCommit = null;
        return;
      }
      const nextOptions = { ...baseOptions, ...nextAngles };
      dragOptions = nextOptions;
      pendingCommit = nextAngles;
      schedulePreview(nextOptions);
    };

    viewport.addEventListener("pointerdown", onPointerDown, { capture: true });
    viewport.addEventListener("pointermove", onPointerMove);
    viewport.addEventListener("pointerup", stopDrag);
    viewport.addEventListener("pointercancel", stopDrag);
    return () => {
      viewport.removeEventListener("pointerdown", onPointerDown, { capture: true });
      viewport.removeEventListener("pointermove", onPointerMove);
      viewport.removeEventListener("pointerup", stopDrag);
      viewport.removeEventListener("pointercancel", stopDrag);
      viewport.classList.remove("is-light-rotating");
      cancelPreview();
    };
  }, [viewportRef]);
}
