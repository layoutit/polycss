import { useCallback, useEffect, useRef, useState } from "react";
import { ModelsSidebar } from "../ModelsSidebar";
import { StatsOverlay } from "../StatsOverlay";
import { activeMeshResolution, type SceneOptionsState } from "../types";
import "./gallery-workbench.css";
import type { LoadedModel, ParserOptionsState, PresetModel } from "./types";
import {
  ALL_PRESET_IDS,
  parserDefaultsFor,
  parserStateFor,
  randomPreset,
  resolveInitialPreset,
  sceneDefaultsFor,
  sceneDefaultsForPresetId,
} from "./helpers/galleryDefaults";
import { firstSelectableAnimationValue, hasAnimationValue } from "./helpers/animationClips";
import {
  useDroppedFiles,
  usePresetLoader,
  useRouteSync,
  setRoutePresetId,
  setRouteSceneOptions,
  clearRouteSceneOptions,
  routeInitialSceneOptions,
  routeHasSceneOptions,
} from "./hooks";
import { useLightRotationDrag } from "./hooks/useLightRotationDrag";
import { useFpvHost } from "../fpv";
import { useModelPicker } from "./components/useModelPicker";
import { useMeshInteraction } from "./components/useMeshInteraction";
import { useViewportController } from "./components/useViewportController";
import { useGalleryRenderPipeline } from "./components/useGalleryRenderPipeline";
import { useMaterialInspector } from "./components/useMaterialInspector";
import { GalleryViewport } from "./components/GalleryViewport";
import { GalleryDock } from "./components/GalleryDock";
import { GalleryMobileTabs, type MobileGalleryPanel } from "./components/GalleryMobileTabs";

export default function GalleryWorkbench() {
  const [initialPreset] = useState<PresetModel>(resolveInitialPreset);
  const [initialRouteSceneOptions] = useState(routeInitialSceneOptions);
  const [initialRouteHasSceneOptions] = useState(routeHasSceneOptions);
  const [sceneOptions, setSceneOptions] = useState<SceneOptionsState>(() => ({
    ...sceneDefaultsFor(initialPreset),
    ...initialRouteSceneOptions,
  }));
  const [parserOptions, setParserOptions] = useState<ParserOptionsState>(() => parserStateFor(initialPreset));
  const [presetId, setPresetId] = useState(initialPreset.id);
  const [loaded, setLoaded] = useState<LoadedModel | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedAnimation, setSelectedAnimation] = useState("");
  const [mobilePanel, setMobilePanel] = useState<MobileGalleryPanel>(null);
  const autoZoomPresetRef = useRef<string | null>(initialRouteHasSceneOptions ? initialPreset.id : null);
  const autoAmbientPresetRef = useRef<string | null>(initialRouteHasSceneOptions ? initialPreset.id : null);
  const autoKeyPresetRef = useRef<string | null>(initialRouteHasSceneOptions ? initialPreset.id : null);
  const loadedModelKeyRef = useRef<string | null>(null);
  const sceneRouteTouchedRef = useRef(false);
  const [sceneRouteRevision, setSceneRouteRevision] = useState(0);

  const interaction = useMeshInteraction(loaded?.label);

  const markSceneRouteDirty = useCallback(() => {
    sceneRouteTouchedRef.current = true;
    setSceneRouteRevision((revision) => revision + 1);
  }, []);

  const updateScene = useCallback((partial: Partial<SceneOptionsState>) => {
    markSceneRouteDirty();
    setSceneOptions((current) => ({ ...current, ...partial }));
  }, [markSceneRouteDirty]);

  const viewport = useViewportController({
    sceneOptions,
    setSceneOptions,
    transientSceneHandleRef: interaction.transientSceneHandleRef,
    markSceneRouteDirty,
  });

  const dropped = useDroppedFiles({
    onDroppedSource: (source) => {
      autoZoomPresetRef.current = null;
      autoAmbientPresetRef.current = null;
      autoKeyPresetRef.current = null;
      setRoutePresetId(null);
      clearRouteSceneOptions();
      setPresetId(source.id);
      if (loadedModelKeyRef.current !== source.id) loadedModelKeyRef.current = null;
      setSelectedAnimation("");
      setParserOptions((current) => ({
        ...current,
        ...parserDefaultsFor(source.preset),
      }));
      setSceneOptions((current) => ({
        ...current,
        rotX: source.preset.rotX ?? current.rotX,
        rotY: source.preset.rotY ?? current.rotY,
      }));
    },
    onDropError: (message) => setLoadError(message),
  });

  const modelPicker = useModelPicker({
    presetId,
    droppedSource: dropped.droppedSource,
  });
  const {
    availablePresets,
    selectedPreset,
    selectedDroppedSource,
    selectedSceneDefaults,
  } = modelPicker;

  const loadMeshResolution = activeMeshResolution(sceneOptions.meshResolution);
  const handleLoaded = useCallback((model: LoadedModel) => {
    const modelKey = selectedPreset.id;
    const modelChanged = loadedModelKeyRef.current !== modelKey;
    loadedModelKeyRef.current = modelKey;
    setLoaded(model);
    setSelectedAnimation((current) => {
      const first = firstSelectableAnimationValue(model);
      if (!first) return "";
      if (!modelChanged && hasAnimationValue(model, current)) return current;
      return first;
    });
  }, [selectedPreset.id]);

  usePresetLoader({
    selectedPreset,
    selectedDroppedSource,
    parserOptions,
    meshResolution: loadMeshResolution,
    onLoaded: handleLoaded,
    onLoadError: (msg) => {
      setLoaded(null);
      setLoadError(msg || null);
    },
    onLoadingChange: setLoading,
    onSceneDefaults: (zoom, ambientIntensity, lightIntensity) => {
      setSceneOptions((current) => {
        const nextZoom = zoom ?? current.zoom;
        const nextAmbient = ambientIntensity ?? current.ambientIntensity;
        const nextKey = lightIntensity ?? current.lightIntensity;
        if (
          current.zoom === nextZoom &&
          current.ambientIntensity === nextAmbient &&
          current.lightIntensity === nextKey
        ) return current;
        return { ...current, zoom: nextZoom, ambientIntensity: nextAmbient, lightIntensity: nextKey };
      });
    },
    autoZoomPresetRef,
    autoAmbientPresetRef,
    autoKeyPresetRef,
  });

  const pipeline = useGalleryRenderPipeline({
    loaded,
    selectedAnimation,
    sceneOptions,
    defaultColor: parserOptions.defaultColor,
    metricsSprites: viewport.metrics.sprites,
    meshRef: interaction.meshRef,
  });

  useLightRotationDrag(
    viewport.viewportRef,
    viewport.renderSceneOptions,
    pipeline.helperScale,
    pipeline.helperTarget,
    interaction.gizmoDragging,
    updateScene,
    viewport.canPreviewSceneOptions,
    viewport.previewSceneOptions,
  );

  useFpvHost({
    dragMode: sceneOptions.dragMode,
    autoCenter: sceneOptions.autoCenter,
    perspective: sceneOptions.perspective,
    rotY: sceneOptions.rotY,
    scenePolygons: pipeline.scenePolygons,
    updateScene,
  });

  const resetToPreset = useCallback((id: string, options: { updateRoute?: boolean } = {}) => {
    const next = availablePresets.find((preset) => preset.id === id);
    if (sceneRouteTouchedRef.current || routeHasSceneOptions()) markSceneRouteDirty();
    autoZoomPresetRef.current = null;
    autoAmbientPresetRef.current = null;
    autoKeyPresetRef.current = null;
    setPresetId(id);
    if (loadedModelKeyRef.current !== id) loadedModelKeyRef.current = null;
    setSelectedAnimation("");
    pipeline.setReactAnimatedPolygons(null);
    if (!next) return;
    if (options.updateRoute) {
      if (dropped.droppedSource?.id === next.id) setRoutePresetId(null);
      else setRoutePresetId(next.id);
    }
    setParserOptions((current) => ({
      ...current,
      ...parserDefaultsFor(next),
    }));
    setSceneOptions((current) => ({
      ...current,
      rotX: next.rotX ?? current.rotX,
      rotY: next.rotY ?? current.rotY,
    }));
  }, [availablePresets, dropped.droppedSource, pipeline.setReactAnimatedPolygons, markSceneRouteDirty]);

  const handleRandomPreset = useCallback(() => {
    const next = randomPreset();
    resetToPreset(next.id, { updateRoute: true });
    setMobilePanel(null);
  }, [resetToPreset]);

  const handlePresetClick = useCallback((id: string) => {
    resetToPreset(id, { updateRoute: true });
    setMobilePanel(null);
  }, [resetToPreset]);

  useRouteSync({
    presetId,
    presetIds: ALL_PRESET_IDS,
    resetToPreset,
    sceneDefaultsForPreset: sceneDefaultsForPresetId,
    setSceneOptions,
  });

  useEffect(() => {
    if (!sceneRouteTouchedRef.current) return;
    if (selectedDroppedSource) {
      clearRouteSceneOptions();
      return;
    }
    setRouteSceneOptions({
      sceneOptions,
      sceneDefaults: selectedSceneDefaults,
      presetId: selectedPreset.id,
    });
  }, [
    sceneOptions,
    sceneRouteRevision,
    selectedDroppedSource,
    selectedPreset.id,
    selectedSceneDefaults,
  ]);

  const { inspectorMeshes, handleInspectorColorChange } = useMaterialInspector({
    renderModelPolygons: pipeline.renderModelPolygons,
    loadedLabel: loaded?.label,
    activeMeshHandleRef: interaction.activeMeshHandleRef,
    requestGalleryDomRefresh: viewport.requestGalleryDomRefresh,
  });

  return (
    <div
      className={[
        "dn-root",
        "dn-root--gallery",
        dropped.dropActive ? "dn-root--drop-active" : "",
      ].filter(Boolean).join(" ")}
      onDragEnter={dropped.handleDragEnter}
      onDragOver={dropped.handleDragOver}
      onDragLeave={dropped.handleDragLeave}
      onDrop={dropped.handleDrop}
    >
      <ModelsSidebar
        id="gallery-models-panel"
        className={mobilePanel === "models" ? "is-mobile-open" : ""}
        modelSearch={modelPicker.modelSearch}
        onModelSearchChange={modelPicker.setModelSearch}
        onImportClick={() => dropped.fileInputRef.current?.click()}
        fileInputRef={dropped.fileInputRef}
        onFileInputChange={dropped.handleFileInputChange}
        onRandomPreset={handleRandomPreset}
        modelCategories={modelPicker.modelCategories}
        isCategoryOpen={modelPicker.isCategoryOpen}
        onToggleCategory={modelPicker.handleToggleCategory}
        modelTreeId={modelPicker.modelTreeId}
        presetId={presetId}
        onPresetClick={handlePresetClick}
        attribution={selectedPreset.attribution}
      />

      <GalleryViewport
        viewportRef={viewport.viewportRef}
        sceneOptions={sceneOptions}
        renderSceneOptions={viewport.renderSceneOptions}
        rendererDebugKey={pipeline.rendererDebugKey}
        renderModelPolygons={pipeline.renderModelPolygons}
        interiorShellPolygons={pipeline.interiorShellPolygons}
        renderLoaded={pipeline.renderLoaded}
        loaded={loaded}
        selectedPresetLabel={selectedPreset.label}
        directionalLight={pipeline.directionalLight}
        ambientLight={pipeline.ambientLight}
        textureQuality={sceneOptions.textureQuality}
        helperScale={pipeline.helperScale}
        helperTarget={pipeline.helperTarget}
        hasActiveAnimation={pipeline.hasActiveAnimation}
        activeAnimation={pipeline.activeAnimation}
        selectedAnimation={selectedAnimation}
        vanillaAnimationFrameFactory={pipeline.vanillaAnimationFrameFactory}
        onSceneDomChange={viewport.requestGalleryDomRefresh}
        onCameraChange={viewport.handleRenderCameraChange}
        interaction={interaction}
        loadError={loadError}
        dropActive={dropped.dropActive}
      />

      <StatsOverlay />

      <GalleryDock
        className={mobilePanel === "controls" ? "is-mobile-open" : ""}
        loading={loading}
        metrics={viewport.metrics}
        sceneOptions={sceneOptions}
        inspectorMeshes={inspectorMeshes}
        onInspectorColorChange={handleInspectorColorChange}
        hasActiveAnimation={pipeline.hasActiveAnimation}
        hasSpriteLeaves={pipeline.hasSpriteLeaves}
        selectedAnimation={selectedAnimation}
        selectableAnimationClips={pipeline.selectableAnimationClips}
        onAnimationChange={setSelectedAnimation}
        onResetAnimatedPolygons={() => pipeline.setReactAnimatedPolygons(null)}
        onSelectAnimationClear={() => setSelectedAnimation("")}
        gizmoMode={interaction.gizmoMode}
        onGizmoModeChange={interaction.setGizmoMode}
        loaded={loaded}
        selectedPreset={selectedPreset}
        onUpdateScene={updateScene}
      />

      <GalleryMobileTabs
        mobilePanel={mobilePanel}
        onMobilePanelChange={setMobilePanel}
        onRandomPreset={handleRandomPreset}
      />
    </div>
  );
}
