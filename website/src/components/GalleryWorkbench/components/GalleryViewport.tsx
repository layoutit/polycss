import { useCallback, useState, type RefObject } from "react";
import type {
  PolyAmbientLight,
  PolyDirectionalLight,
  Polygon,
  Vec3 as ReactVec3,
} from "@layoutit/polycss-react";
import { exportPolySceneSnapshot, type TextureQuality } from "@layoutit/polycss";
import { VanillaScene } from "../../VanillaScene";
import { ReactScene } from "../../ReactScene";
import { DropOverlay } from "../../DropOverlay";
import { openCodePen } from "../../helpers/codePen";
import type { SceneOptionsState } from "../../types";
import type { LoadedModel } from "../types";
import type { GalleryMeshInteraction } from "./useMeshInteraction";

export interface GalleryViewportProps {
  viewportRef: RefObject<HTMLDivElement | null>;
  sceneOptions: SceneOptionsState;
  renderSceneOptions: SceneOptionsState;
  rendererDebugKey: string;
  renderModelPolygons: Polygon[];
  interiorShellPolygons: Polygon[];
  renderLoaded: LoadedModel | null;
  loaded: LoadedModel | null;
  selectedPresetLabel: string;
  directionalLight: PolyDirectionalLight;
  ambientLight: PolyAmbientLight;
  textureQuality: TextureQuality;
  helperScale: number;
  helperTarget: ReactVec3;
  hasActiveAnimation: boolean;
  activeAnimation: { index: number; name: string; duration: number } | null;
  selectedAnimation: string;
  vanillaAnimationFrameFactory: ((timeSeconds: number) => Polygon[]) | undefined;
  onSceneDomChange: () => void;
  onCameraChange: (camera: { rotX: number; rotY: number; zoom: number; target?: ReactVec3 }) => void;
  interaction: GalleryMeshInteraction;
  loadError: string | null;
  dropActive: boolean;
}

export function GalleryViewport({
  viewportRef,
  sceneOptions,
  renderSceneOptions,
  rendererDebugKey,
  renderModelPolygons,
  interiorShellPolygons,
  renderLoaded,
  loaded,
  selectedPresetLabel,
  directionalLight,
  ambientLight,
  textureQuality,
  helperScale,
  helperTarget,
  hasActiveAnimation,
  activeAnimation,
  selectedAnimation,
  vanillaAnimationFrameFactory,
  onSceneDomChange,
  onCameraChange,
  interaction,
  loadError,
  dropActive,
}: GalleryViewportProps) {
  const [codePenState, setCodePenState] = useState<"idle" | "exporting">("idle");
  const [codePenError, setCodePenError] = useState<string | null>(null);

  const handleOpenCodePen = useCallback(async () => {
    const viewport = viewportRef.current;
    if (!viewport || codePenState === "exporting") return;
    setCodePenState("exporting");
    setCodePenError(null);
    try {
      const html = await exportPolySceneSnapshot(viewport);
      openCodePen(
        html,
        `PolyCSS Gallery - ${loaded?.label ?? selectedPresetLabel}`,
        "_blank",
      );
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : "Could not create a CodePen snapshot.";
      setCodePenError(message);
    } finally {
      setCodePenState("idle");
    }
  }, [codePenState, loaded?.label, selectedPresetLabel, viewportRef]);

  return (
    <main className="dn-main">
      <div
        className={`dn-viewport${sceneOptions.outlinePolygons ? " dn-viewport--outline-polygons" : ""}`}
        ref={viewportRef}
      >
        {sceneOptions.renderer === "vanilla" ? (
          <VanillaScene
            key={rendererDebugKey}
            polygons={renderModelPolygons}
            interiorShellPolygons={interiorShellPolygons}
            parseResult={renderLoaded?.parseResult}
            options={renderSceneOptions}
            directionalLight={directionalLight}
            ambientLight={ambientLight}
            showAxes={sceneOptions.showAxes}
            showLight={sceneOptions.showLight}
            showGround={sceneOptions.showGround}
            helperScale={helperScale}
            helperTarget={helperTarget}
            mergePolygonsForMesh={false}
            stableDomForMesh={hasActiveAnimation}
            animationKey={activeAnimation ? `${selectedAnimation}:${renderLoaded?.label ?? ""}` : undefined}
            animationDurationSeconds={activeAnimation?.duration}
            animationFrameFactory={vanillaAnimationFrameFactory}
            onSceneDomChange={onSceneDomChange}
            onCameraChange={onCameraChange}
            enableSelection={sceneOptions.selection}
            meshId={renderLoaded?.label ?? "model"}
            onSelectionChange={interaction.setVanillaSelectedIds}
            gizmoMode={interaction.gizmoMode}
            enableHover={sceneOptions.hoverEffects}
            onHoverChange={interaction.setHoveredMeshId}
            onMeshHandleChange={(h) => { interaction.activeMeshHandleRef.current = h; }}
            onTransientHandleChange={(h) => { interaction.transientSceneHandleRef.current = h; }}
          />
        ) : (
          <ReactScene
            rendererDebugKey={rendererDebugKey}
            sceneOptions={renderSceneOptions}
            scenePolygons={renderModelPolygons}
            interiorShellPolygons={interiorShellPolygons}
            directionalLight={directionalLight}
            ambientLight={ambientLight}
            textureQuality={textureQuality}
            gizmoDragging={interaction.gizmoDragging}
            setGizmoDragging={interaction.setGizmoDragging}
            handleCameraChange={onCameraChange}
            loaded={loaded}
            selectedMeshes={interaction.selectedMeshes}
            setSelectedMeshes={interaction.setSelectedMeshes}
            meshRef={interaction.meshRef}
            meshPosition={interaction.meshPosition}
            setMeshPosition={interaction.setMeshPosition}
            meshRotation={interaction.meshRotation}
            setMeshRotation={interaction.setMeshRotation}
            hoveredMeshId={interaction.hoveredMeshId}
            setHoveredMeshId={interaction.setHoveredMeshId}
            gizmoMode={interaction.gizmoMode}
            helperScale={helperScale}
            helperTarget={helperTarget}
            onSceneDomChange={onSceneDomChange}
          />
        )}
        {loadError ? (
          <div className="dn-viewport-notice dn-viewport-notice--error" role="alert">
            <span className="dn-viewport-notice__title">Import skipped</span>
            <span className="dn-viewport-notice__body">{loadError}</span>
          </div>
        ) : null}
        <div className="dn-codepen">
          <button
            type="button"
            className="dn-codepen__button"
            onClick={handleOpenCodePen}
            disabled={codePenState === "exporting"}
          >
            {codePenState === "exporting" ? "Exporting..." : "Open in CodePen"}
          </button>
          {codePenError ? (
            <div className="dn-codepen__error" role="alert">{codePenError}</div>
          ) : null}
        </div>
      </div>
      <DropOverlay active={dropActive} />
    </main>
  );
}
