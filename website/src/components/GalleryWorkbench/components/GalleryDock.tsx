import { useMemo } from "react";
import type { Polygon } from "@layoutit/polycss-react";
import type { InspectorColorGroup, InspectorMesh } from "../../Inspector";
import {
  Dock,
  DockModel,
  DockRendering,
  DockAnimation,
  DockInteraction,
  DockCamera,
  DockLighting,
  DockMaterials,
} from "../../Dock";
import {
  POLYCSS_DEFAULT_PERSPECTIVE,
  type DomMetrics,
  type GizmoMode,
  type SceneOptionsState,
} from "../../types";
import type { LoadedModel, PresetModel } from "../types";
import { defaultZoomForModel } from "../helpers/smartDefaults";
import { displayAnimationName } from "../helpers/animationClips";

export interface GalleryDockProps {
  className?: string;
  loading: boolean;
  metrics: DomMetrics;
  sceneOptions: SceneOptionsState;
  inspectorMeshes: InspectorMesh[];
  onInspectorColorChange: (mesh: InspectorMesh, group: InspectorColorGroup, next: string) => void;
  hasActiveAnimation: boolean;
  hasSpriteLeaves: boolean;
  selectedAnimation: string;
  selectableAnimationClips: ReadonlyArray<{ index: number; name: string; duration: number }>;
  onAnimationChange: (value: string) => void;
  onResetAnimatedPolygons: () => void;
  onSelectAnimationClear: () => void;
  gizmoMode: GizmoMode;
  onGizmoModeChange: (mode: GizmoMode) => void;
  loaded: LoadedModel | null;
  selectedPreset: PresetModel;
  onUpdateScene: (partial: Partial<SceneOptionsState>) => void;
}

export function GalleryDock({
  className,
  loading,
  metrics,
  sceneOptions,
  inspectorMeshes,
  onInspectorColorChange,
  hasActiveAnimation,
  hasSpriteLeaves,
  selectedAnimation,
  selectableAnimationClips,
  onAnimationChange,
  onResetAnimatedPolygons,
  onSelectAnimationClear,
  gizmoMode,
  onGizmoModeChange,
  loaded,
  selectedPreset,
  onUpdateScene,
}: GalleryDockProps) {
  const animationOptions = useMemo(() => {
    const options: Record<string, string> = { None: "" };
    for (const clip of selectableAnimationClips) {
      options[`${displayAnimationName(clip.name)} (${clip.duration.toFixed(2)}s)`] = String(clip.index);
    }
    return options;
  }, [selectableAnimationClips]);

  const perspectiveMode = sceneOptions.perspective === false ? "orthographic" : "perspective";
  const perspectivePx = typeof sceneOptions.perspective === "number"
    ? sceneOptions.perspective
    : POLYCSS_DEFAULT_PERSPECTIVE;

  return (
    <Dock
      id="gallery-controls-panel"
      className={className}
      loading={loading}
    >
      <DockModel
        metrics={metrics}
        disableStrategies={sceneOptions.disableStrategies}
        onUpdateScene={onUpdateScene}
      />
      <DockMaterials
        meshes={inspectorMeshes}
        onColorChange={onInspectorColorChange}
      />
      <DockRendering
        meshResolution={sceneOptions.meshResolution}
        interiorFill={sceneOptions.interiorFill}
        solidMaterials={sceneOptions.solidMaterials}
        textureLighting={sceneOptions.textureLighting}
        textureQuality={sceneOptions.textureQuality}
        hasActiveAnimation={hasActiveAnimation}
        hasSpriteLeaves={hasSpriteLeaves}
        onUpdateScene={onUpdateScene}
      />
      <DockAnimation
        selectedAnimation={selectedAnimation}
        animationOptions={animationOptions}
        animationPaused={sceneOptions.animationPaused}
        animationTimeScale={sceneOptions.animationTimeScale}
        animationClipCount={selectableAnimationClips.length}
        onAnimationChange={onAnimationChange}
        onResetAnimatedPolygons={onResetAnimatedPolygons}
        onSelectAnimationClear={onSelectAnimationClear}
        onUpdateScene={onUpdateScene}
      />
      <DockInteraction
        interactive={sceneOptions.interactive}
        hoverEffects={sceneOptions.hoverEffects}
        selection={sceneOptions.selection}
        gizmoMode={gizmoMode}
        onUpdateScene={onUpdateScene}
        onGizmoModeChange={onGizmoModeChange}
      />
      <DockCamera
        autoCenter={sceneOptions.autoCenter}
        showAxes={sceneOptions.showAxes}
        animate={sceneOptions.animate}
        dragMode={sceneOptions.dragMode}
        fpvLook={sceneOptions.fpvLook}
        fpvMove={sceneOptions.fpvMove}
        fpvJump={sceneOptions.fpvJump}
        fpvCrouch={sceneOptions.fpvCrouch}
        fpvMoveSpeed={sceneOptions.fpvMoveSpeed}
        fpvJumpVelocity={sceneOptions.fpvJumpVelocity}
        fpvGravity={sceneOptions.fpvGravity}
        fpvEyeHeight={sceneOptions.fpvEyeHeight}
        fpvCrouchHeight={sceneOptions.fpvCrouchHeight}
        fpvLookSensitivity={sceneOptions.fpvLookSensitivity}
        fpvInvertY={sceneOptions.fpvInvertY}
        fpvRenderDistance={sceneOptions.fpvRenderDistance}
        perspectiveMode={perspectiveMode}
        perspectivePx={perspectivePx}
        perspective={sceneOptions.perspective}
        zoom={sceneOptions.zoom}
        rotX={sceneOptions.rotX}
        rotY={sceneOptions.rotY}
        target={sceneOptions.target}
        loaded={loaded}
        selectedPreset={selectedPreset}
        defaultZoomForModel={(preset, polys) => defaultZoomForModel(preset as PresetModel, polys as Polygon[])}
        onUpdateScene={onUpdateScene}
      />
      <DockLighting
        castShadow={sceneOptions.castShadow}
        selfShadow={sceneOptions.selfShadow}
        shadowMaxExtend={sceneOptions.shadowMaxExtend}
        shadowParametric={sceneOptions.shadowParametric}
        shadowDefinition={sceneOptions.shadowDefinition}
        shadowStyle={sceneOptions.shadowStyle}
        shadowFollowAnimation={sceneOptions.shadowFollowAnimation}
        shadowOpacity={sceneOptions.shadowOpacity}
        showGround={sceneOptions.showGround}
        groundColor={sceneOptions.groundColor}
        showLight={sceneOptions.showLight}
        lightAzimuth={sceneOptions.lightAzimuth}
        lightElevation={sceneOptions.lightElevation}
        lightIntensity={sceneOptions.lightIntensity}
        lightColor={sceneOptions.lightColor}
        ambientIntensity={sceneOptions.ambientIntensity}
        ambientColor={sceneOptions.ambientColor}
        onUpdateScene={onUpdateScene}
      />
    </Dock>
  );
}
