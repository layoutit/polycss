import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  BASE_TILE,
  PolyMesh,
  PolyOrthographicCamera,
  PolyPerspectiveCamera,
  PolyScene,
} from "@layoutit/polycss-react";
import type { Polygon, Vec3 } from "@layoutit/polycss-react";
import { fitZoom } from "./wordArtPresets";

export interface StageProps {
  polygons: Polygon[];
  preview: { sx: number; sy: number; sz: number };
  onFrameReady: () => void;
  scaleXFrac: number;
  scaleYFrac: number;
  zoomScale: number;
  setZoomScale: (updater: (prev: number) => number) => void;
  perspective: boolean;
  lightDir: Vec3;
  lightIntensity: number;
  lightColor: string;
  ambient: number;
  spin: boolean;
  status: string;
}

/**
 * Isolated render surface. Rotation lives in refs and is written straight to
 * the DOM — no React state per frame, so spinning/dragging stays at full FPS.
 */
export function Stage({
  polygons,
  preview,
  onFrameReady,
  scaleXFrac,
  scaleYFrac,
  zoomScale,
  setZoomScale,
  perspective,
  lightDir,
  lightIntensity,
  lightColor,
  ambient,
  spin,
  status,
}: StageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState({ w: 900, h: 600 });
  const spinRef = useRef(0);
  const tiltRef = useRef(8);
  const draggingRef = useRef(false);
  const lastPtr = useRef({ x: 0, y: 0 });

  const previewRef = useRef(preview);
  previewRef.current = preview;
  const scaleRef = useRef({ x: scaleXFrac, y: scaleYFrac });
  scaleRef.current = { x: scaleXFrac, y: scaleYFrac };
  const applyRotation = () => {
    const el = wrapRef.current;
    const p = previewRef.current;
    const s = scaleRef.current;
    if (el) el.style.transform = `rotateX(${tiltRef.current}deg) rotateY(${spinRef.current}deg) scale3d(${s.x}, ${s.y}, ${p.sz})`;
  };
  useLayoutEffect(applyRotation);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setStage({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!spin) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      if (!draggingRef.current) {
        spinRef.current = (spinRef.current - dt * 32) % 360;
        applyRotation();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [spin]);

  const onPointerDown = (e: React.PointerEvent) => {
    draggingRef.current = true;
    lastPtr.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current) return;
    const dx = e.clientX - lastPtr.current.x;
    const dy = e.clientY - lastPtr.current.y;
    lastPtr.current = { x: e.clientX, y: e.clientY };
    spinRef.current += dx * 0.4;
    tiltRef.current = Math.max(-85, Math.min(85, tiltRef.current - dy * 0.4));
    applyRotation();
  };
  const onPointerUp = (e: React.PointerEvent) => {
    draggingRef.current = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onWheel = (e: React.WheelEvent) => {
    const factor = Math.pow(0.95, e.deltaY * 0.012);
    setZoomScale((z) => Math.max(0.1, Math.min(6, z * factor)));
  };

  const zoom = fitZoom(polygons, stage.w, stage.h, scaleXFrac, scaleYFrac) * zoomScale * BASE_TILE;
  const Cam = perspective ? PolyPerspectiveCamera : PolyOrthographicCamera;

  return (
    <div
      className="wa-stage"
      ref={stageRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={onWheel}
      style={{ cursor: "grab", touchAction: "none" }}
    >
      <Cam zoom={zoom} rotX={0} rotY={0}>
        <PolyScene
          autoCenter
          directionalLight={{ direction: lightDir, intensity: lightIntensity, color: lightColor }}
          ambientLight={{ intensity: ambient }}
        >
          <div ref={wrapRef} style={{ transformStyle: "preserve-3d" }}>
            <PolyMesh polygons={polygons} seamBleed={0.3} atomicAtlas onFrameReady={onFrameReady} />
          </div>
        </PolyScene>
      </Cam>
      <div className="wa-stage-foot">
        {polygons.length.toLocaleString()} polygons{status ? ` · ${status}` : ""}
      </div>
    </div>
  );
}
