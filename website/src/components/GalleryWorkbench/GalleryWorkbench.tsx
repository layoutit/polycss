import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  PolyMeshHandle as ReactPolyMeshHandle,
  Polygon,
  Vec3 as ReactVec3,
} from "@layoutit/polycss-react";
import type {
  PolyMeshHandle as VanillaPolyMeshHandle,
} from "@layoutit/polycss";
import { exportPolySceneSnapshot, normalizeSolidColorKey as inspectorColorKey, optimizeAnimatedMeshPolygons } from "@layoutit/polycss";
import type { InspectorColorGroup, InspectorMesh } from "../Inspector";
import { VanillaScene, type VanillaSceneTransientHandle } from "../VanillaScene";
import { ReactScene } from "../ReactScene";
import {
  Dock,
  DockModel,
  DockRendering,
  DockAnimation,
  DockInteraction,
  DockCamera,
  DockLighting,
  DockMaterials,
} from "../Dock";
import { ModelsSidebar } from "../ModelsSidebar";
import { DropOverlay } from "../DropOverlay";
import { StatsOverlay } from "../StatsOverlay";
import { openCodePen } from "../helpers/codePen";
import {
  activeMeshResolution,
  POLYCSS_DEFAULT_PERSPECTIVE,
  type GizmoMode,
  type SceneOptionsState,
  type DomMetrics,
} from "../types";
import "./gallery-workbench.css";
import type {
  PresetModel,
  LoadedModel,
  ParserOptionsState,
} from "./types";
import {
  PRESETS,
  GALLERY_BUCKET_ORDER,
  galleryBucketForPreset,
  galleryBucketRank,
} from "./presets";
import {
  EMPTY_METRICS,
  measureDom,
} from "./helpers/domMetrics";
import {
  ALL_PRESET_IDS,
  PRESET_PICKER_ITEMS,
  applyGalleryDebugDom,
  compareInspectorColors,
  parserDefaultsFor,
  parserStateFor,
  polygonHasTextureData,
  polygonHasTexturePaint,
  presetPickerItem,
  randomPreset,
  resolveInitialPreset,
  responsiveShadowMaxExtend,
  responsiveShadowPreviewMaxExtend,
  sceneDefaultsFor,
  sceneDefaultsForPresetId,
  withSolidMaterials,
} from "./helpers/galleryDefaults";
import { defaultZoomForModel } from "./helpers/smartDefaults";
import { directionalFromOptions, ambientFromOptions } from "./helpers/lighting";
import {
  dedupeAnimationClips,
  displayAnimationName,
  firstSelectableAnimationValue,
  hasAnimationValue,
} from "./helpers/animationClips";
import {
  useDroppedFiles,
  usePresetLoader,
  useScenePolygons,
  useAnimationFrames,
  useRouteSync,
  useGuiCameraSync,
  setRoutePresetId,
  setRouteSceneOptions,
  clearRouteSceneOptions,
  routeInitialSceneOptions,
  routeHasSceneOptions,
} from "./hooks";
import { useLightRotationDrag, useResponsiveViewportZoomScale } from "./hooks/useLightRotationDrag";
import { useFpvHost } from "../fpv";

type MobileGalleryPanel = "models" | "controls" | null;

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
  const [metrics, setMetrics] = useState<DomMetrics>(EMPTY_METRICS);
  const [modelSearch, setModelSearch] = useState("");
  const [openModelCategory, setOpenModelCategory] = useState<string | null>(null);
  const [mobilePanel, setMobilePanel] = useState<MobileGalleryPanel>(null);
  const [codePenState, setCodePenState] = useState<"idle" | "exporting">("idle");
  const [codePenError, setCodePenError] = useState<string | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const autoZoomPresetRef = useRef<string | null>(initialRouteHasSceneOptions ? initialPreset.id : null);
  const autoAmbientPresetRef = useRef<string | null>(initialRouteHasSceneOptions ? initialPreset.id : null);
  const autoKeyPresetRef = useRef<string | null>(initialRouteHasSceneOptions ? initialPreset.id : null);
  const loadedModelKeyRef = useRef<string | null>(null);

  // Selection + drag state for the React renderer's <PolyMesh> wrapper.
  // Lives at this level so a model swap can reset both — the gizmo
  // shouldn't follow a stale handle, and a freshly loaded mesh should
  // sit at its authored origin.
  const meshRef = useRef<ReactPolyMeshHandle>(null);
  const [meshPosition, setMeshPosition] = useState<ReactVec3>([0, 0, 0]);
  const [meshRotation, setMeshRotation] = useState<ReactVec3>([0, 0, 0]);
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>("translate");
  const [selectedMeshes, setSelectedMeshes] = useState<ReactPolyMeshHandle[]>([]);
  // Mirror of PolyTransformControls' drag state — three.js convention is to
  // disable OrbitControls while a transform gizmo is being dragged so
  // the camera doesn't co-rotate. Same idea here: gate PolyOrbitControls'
  // drag/wheel on this flag.
  const [gizmoDragging, setGizmoDragging] = useState(false);
  // Hover state for the mesh — wired the r3f / three.js way via
  // onPointerOver / onPointerOut on <PolyMesh>. Demonstrates the
  // mesh-event API (events.ts → InteractionProps) — same shape as
  // r3f, no raycasting needed because PolyCSS uses DOM events.
  const [hoveredMeshId, setHoveredMeshId] = useState<string | null>(null);
  // Mesh handle for the currently rendered model (vanilla path only). The
  // Inspector folder uses this to push color-group edits back into the
  // scene via setPolygons. Set by VanillaScene's onMeshHandleChange.
  const activeMeshHandleRef = useRef<VanillaPolyMeshHandle | null>(null);
  const transientSceneHandleRef = useRef<VanillaSceneTransientHandle | null>(null);
  const [materialEditVersion, setMaterialEditVersion] = useState(0);
  // Vanilla selection state — kept separate from React's
  // `selectedMeshes` because vanilla MeshHandles aren't comparable to
  // React PolyMeshHandles. Stored as IDs since that's what both paths
  // can agree on for the toolbar display.
  const [, setVanillaSelectedIds] = useState<string[]>([]);
  const sceneOptionsRef = useRef(sceneOptions);
  sceneOptionsRef.current = sceneOptions;
  const domRefreshRafRef = useRef<number>(0);
  const sceneRouteTouchedRef = useRef(false);
  const [sceneRouteRevision, setSceneRouteRevision] = useState(0);

  const requestGalleryDomRefresh = useCallback(() => {
    if (domRefreshRafRef.current) return;
    domRefreshRafRef.current = requestAnimationFrame(() => {
      domRefreshRafRef.current = 0;
      const root = viewportRef.current;
      if (!root) return;
      applyGalleryDebugDom(root, sceneOptionsRef.current);
      setMetrics(measureDom(root));
    });
  }, []);

  useEffect(() => {
    return () => {
      if (domRefreshRafRef.current) cancelAnimationFrame(domRefreshRafRef.current);
    };
  }, []);

  const markSceneRouteDirty = useCallback(() => {
    sceneRouteTouchedRef.current = true;
    setSceneRouteRevision((revision) => revision + 1);
  }, []);

  const updateScene = useCallback((partial: Partial<SceneOptionsState>) => {
    markSceneRouteDirty();
    setSceneOptions((current) => ({ ...current, ...partial }));
  }, [markSceneRouteDirty]);
  const responsiveZoomScale = useResponsiveViewportZoomScale(viewportRef);
  const canPreviewSceneOptions = useCallback(
    (options: SceneOptionsState) =>
      options.renderer === "vanilla" && transientSceneHandleRef.current !== null,
    [],
  );
  const previewSceneOptions = useCallback((options: SceneOptionsState) => {
    const previewShadow = responsiveZoomScale >= 0.995 || options.textureLighting === "dynamic";
    transientSceneHandleRef.current?.applyLightOptions({
      ...options,
      shadowMaxExtend: responsiveShadowPreviewMaxExtend(options.shadowMaxExtend, responsiveZoomScale),
    }, { shadow: previewShadow });
  }, [responsiveZoomScale]);

  const { handleCameraChange } = useGuiCameraSync({ setSceneOptions });
  const renderSceneOptions = useMemo<SceneOptionsState>(() => {
    const shadowMaxExtend = responsiveShadowMaxExtend(sceneOptions.shadowMaxExtend, responsiveZoomScale);
    if (responsiveZoomScale === 1 && shadowMaxExtend === sceneOptions.shadowMaxExtend) return sceneOptions;
    return {
      ...sceneOptions,
      zoom: sceneOptions.zoom * responsiveZoomScale,
      shadowMaxExtend,
    };
  }, [sceneOptions, responsiveZoomScale]);
  const handleRenderCameraChange = useCallback(
    (camera: { rotX: number; rotY: number; zoom: number; target?: ReactVec3 }) => {
      markSceneRouteDirty();
      handleCameraChange({
        ...camera,
        zoom: camera.zoom / Math.max(responsiveZoomScale, 0.001),
      });
    },
    [handleCameraChange, markSceneRouteDirty, responsiveZoomScale],
  );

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

  const availablePresets = useMemo(
    () => dropped.droppedSource ? [dropped.droppedSource.preset, ...PRESETS] : PRESETS,
    [dropped.droppedSource],
  );
  const pickerItems = useMemo(
    () => dropped.droppedSource ? [presetPickerItem(dropped.droppedSource.preset, true), ...PRESET_PICKER_ITEMS] : PRESET_PICKER_ITEMS,
    [dropped.droppedSource],
  );
  const selectedPreset = availablePresets.find((preset) => preset.id === presetId) ?? PRESETS[0];
  const selectedDroppedSource = dropped.droppedSource?.id === selectedPreset.id ? dropped.droppedSource : null;
  const selectedSceneDefaults = useMemo(() => sceneDefaultsFor(selectedPreset), [selectedPreset]);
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
  const selectedPresetPickerCategory =
    pickerItems.find((preset) => preset.id === selectedPreset.id)?.category ??
    galleryBucketForPreset(selectedPreset);
  const trimmedModelSearch = modelSearch.trim().toLowerCase();
  const filteredPresetItems = useMemo(() => {
    if (!trimmedModelSearch) return pickerItems;
    return pickerItems.filter((preset) =>
      preset.searchText.includes(trimmedModelSearch),
    );
  }, [pickerItems, trimmedModelSearch]);
  const modelCategories = useMemo(() => {
    const buckets = new Map<string, { id: string; label: string; models: typeof PRESET_PICKER_ITEMS }>();
    if (!trimmedModelSearch) {
      for (const category of GALLERY_BUCKET_ORDER) {
        buckets.set(category, { id: category, label: category, models: [] as typeof PRESET_PICKER_ITEMS });
      }
    }
    for (const preset of filteredPresetItems) {
      const category = preset.category || "Other";
      if (!buckets.has(category)) {
        buckets.set(category, { id: category, label: category, models: [] as typeof PRESET_PICKER_ITEMS });
      }
      buckets.get(category)!.models.push(preset);
    }
    const orderedCategories = Array.from(buckets.values()).sort((a, b) =>
      galleryBucketRank(a.id) - galleryBucketRank(b.id)
    );
    for (const category of orderedCategories) {
      category.models.sort((a, b) => a.label.localeCompare(b.label));
    }
    return orderedCategories;
  }, [filteredPresetItems, trimmedModelSearch]);
  const defaultCategoryId = modelCategories.find((category) => category.models.length > 0)?.id ?? modelCategories[0]?.id;
  const isCategoryOpen = useCallback(
    (categoryId: string): boolean => {
      if (trimmedModelSearch) return true;
      if (openModelCategory !== null) return categoryId === openModelCategory;
      return categoryId === selectedPresetPickerCategory || categoryId === defaultCategoryId;
    },
    [trimmedModelSearch, openModelCategory, selectedPresetPickerCategory, defaultCategoryId],
  );
  const handleToggleCategory = useCallback((categoryId: string) => {
    setOpenModelCategory((prev) => (prev === categoryId ? null : categoryId));
  }, []);
  const modelTreeId = useMemo(() => {
    const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/gi, "-").replace(/(^-|-$)/g, "");
    return modelCategories.map((category) => `debug-model-cat-${slug(category.id) || "category"}`);
  }, [modelCategories]);

  useEffect(() => {
    if (trimmedModelSearch) {
      return;
    }
    setOpenModelCategory((prev) => (prev === selectedPresetPickerCategory ? prev : selectedPresetPickerCategory));
  }, [trimmedModelSearch, selectedPresetPickerCategory]);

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

  // Drop selection + reset gizmo position when the model changes. The
  // PolyMesh wrapper persists across model swaps, so without this the
  // user would inherit the previous model's drag offset.
  useEffect(() => {
    setSelectedMeshes([]);
    setVanillaSelectedIds([]);
    setMeshPosition([0, 0, 0]);
    setMeshRotation([0, 0, 0]);
  }, [loaded?.label]);

  const directionalLight = useMemo(
    () => directionalFromOptions(sceneOptions),
    [
      sceneOptions.lightAzimuth,
      sceneOptions.lightElevation,
      sceneOptions.lightColor,
      sceneOptions.lightIntensity,
    ],
  );
  const ambientLight = useMemo(
    () => ambientFromOptions(sceneOptions),
    [sceneOptions.ambientColor, sceneOptions.ambientIntensity],
  );
  const textureQuality = sceneOptions.textureQuality;

  const animationClips = loaded?.animation?.clips ?? [];
  const selectableAnimationClips = useMemo(
    () => dedupeAnimationClips(animationClips),
    [animationClips],
  );
  const activeAnimation = useMemo(
    () => animationClips.find((clip) => String(clip.index) === selectedAnimation) ?? null,
    [animationClips, selectedAnimation],
  );
  const hasActiveAnimation = activeAnimation !== null;
  const effectiveMeshResolution = activeMeshResolution(sceneOptions.meshResolution);
  const renderLoaded = useMemo(() => {
    if (!loaded || !activeAnimation || effectiveMeshResolution !== "lossy") return loaded;
    const optimized = optimizeAnimatedMeshPolygons(loaded.parseResult, {
      meshResolution: effectiveMeshResolution,
    });
    if (optimized === loaded.parseResult) return loaded;
    return {
      ...loaded,
      parseResult: optimized,
      rawPolygons: optimized.polygons,
      polygons: optimized.polygons,
      animation: optimized.animation,
    };
  }, [loaded, activeAnimation, effectiveMeshResolution]);

  const animation = useAnimationFrames({
    loaded: renderLoaded,
    activeAnimation,
    renderer: sceneOptions.renderer,
    animationPaused: sceneOptions.animationPaused,
    animationTimeScale: sceneOptions.animationTimeScale,
    reactMeshRef: meshRef,
  });

  const {
    modelPolygons,
    interiorShellPolygons,
    scenePolygons,
    helperScale,
    helperTarget,
  } = useScenePolygons({
    loaded: renderLoaded,
    hasActiveAnimation,
    meshResolution: sceneOptions.meshResolution,
    renderer: sceneOptions.renderer,
    reactAnimatedPolygons: animation.reactAnimatedPolygons,
    interiorFill: sceneOptions.interiorFill,
  });
  useLightRotationDrag(
    viewportRef,
    renderSceneOptions,
    helperScale,
    helperTarget,
    gizmoDragging,
    updateScene,
    canPreviewSceneOptions,
    previewSceneOptions,
  );
  const renderModelPolygons = useMemo(
    () => sceneOptions.solidMaterials
      ? withSolidMaterials(modelPolygons, parserOptions.defaultColor)
      : modelPolygons,
    [modelPolygons, sceneOptions.solidMaterials, parserOptions.defaultColor],
  );
  const hasSpriteLeaves = useMemo(
    () => metrics.sprites > 0 || scenePolygons.some(polygonHasTextureData),
    [metrics.sprites, scenePolygons],
  );
  const vanillaAnimationFrameFactory = useMemo(() => {
    if (!animation.vanillaAnimationFrameFactory) return undefined;
    if (!sceneOptions.solidMaterials) return animation.vanillaAnimationFrameFactory;
    return (timeSeconds: number) =>
      withSolidMaterials(animation.vanillaAnimationFrameFactory!(timeSeconds), parserOptions.defaultColor);
  }, [
    animation.vanillaAnimationFrameFactory,
    sceneOptions.solidMaterials,
    parserOptions.defaultColor,
  ]);

  useFpvHost({
    dragMode: sceneOptions.dragMode,
    autoCenter: sceneOptions.autoCenter,
    perspective: sceneOptions.perspective,
    rotY: sceneOptions.rotY,
    scenePolygons,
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
    animation.setReactAnimatedPolygons(null);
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
  }, [availablePresets, dropped.droppedSource, animation.setReactAnimatedPolygons, markSceneRouteDirty]);

  const handleRandomPreset = useCallback(() => {
    const next = randomPreset();
    resetToPreset(next.id, { updateRoute: true });
    setMobilePanel(null);
  }, [resetToPreset]);

  const handlePresetClick = useCallback((id: string) => {
    resetToPreset(id, { updateRoute: true });
    setMobilePanel(null);
  }, [resetToPreset]);

  const handleOpenCodePen = useCallback(async () => {
    const viewport = viewportRef.current;
    if (!viewport || codePenState === "exporting") return;
    setCodePenState("exporting");
    setCodePenError(null);
    try {
      const html = await exportPolySceneSnapshot(viewport);
      openCodePen(
        html,
        `PolyCSS Gallery - ${loaded?.label ?? selectedPreset.label}`,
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
  }, [codePenState, loaded?.label, selectedPreset.label]);

  useEffect(() => {
    if (!mobilePanel) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobilePanel(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobilePanel]);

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

  useEffect(() => {
    requestGalleryDomRefresh();
  }, [
    requestGalleryDomRefresh,
    sceneOptions.matrixPrecision,
    sceneOptions.borderShapePrecision,
  ]);

  const rendererDebugKey = useMemo(
    () => [
      sceneOptions.renderer,
      sceneOptions.matrixPrecision,
      sceneOptions.borderShapePrecision,
      sceneOptions.textureLighting,
      sceneOptions.textureQuality,
      sceneOptions.solidMaterials ? "solid-materials" : "authored-materials",
      sceneOptions.meshResolution,
      sceneOptions.interiorFill ? "interior-fill" : "no-interior-fill",
      sceneOptions.autoCenter,
      sceneOptions.perspective === false ? "none" : sceneOptions.perspective,
      loaded?.label ?? "none",
    ].join(":"),
    [
      sceneOptions.renderer,
      sceneOptions.matrixPrecision,
      sceneOptions.borderShapePrecision,
      sceneOptions.textureLighting,
      sceneOptions.textureQuality,
      sceneOptions.solidMaterials,
      sceneOptions.meshResolution,
      sceneOptions.interiorFill,
      sceneOptions.autoCenter,
      sceneOptions.perspective,
      loaded?.label,
    ],
  );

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

  // Materials data — grouped by mesh, then by canonical polygon color.
  const inspectorMeshes = useMemo<InspectorMesh[]>(() => {
    if (renderModelPolygons.length === 0) return [];
    const colorGroups = new Map<string, Polygon[]>();
    const textured: Polygon[] = [];
    for (const p of renderModelPolygons) {
      if (polygonHasTexturePaint(p)) {
        textured.push(p);
        continue;
      }
      if (!p.color) continue;
      const key = inspectorColorKey(p.color);
      let arr = colorGroups.get(key);
      if (!arr) {
        arr = [];
        colorGroups.set(key, arr);
      }
      arr.push(p);
    }
    if (colorGroups.size === 0 && textured.length === 0) return [];
    const sortedColors = [...colorGroups.entries()]
      .sort((a, b) => compareInspectorColors(a[0], b[0]) || b[1].length - a[1].length)
      .map(([color, polys]) => ({
        color,
        count: polys.length,
        editable: true,
        polygons: polys,
      }));
    const groups: InspectorColorGroup[] = sortedColors;
    if (textured.length > 0) {
      groups.push({
        color: "textured",
        count: textured.length,
        editable: false,
        polygons: textured,
      });
    }
    const label = loaded?.label ?? "model";
    return [{ id: label, label, groups }];
  }, [renderModelPolygons, loaded?.label, materialEditVersion]);

  const handleInspectorColorChange = useCallback(
    (
      _mesh: InspectorMesh,
      group: InspectorColorGroup,
      next: string,
    ) => {
      for (const p of group.polygons) p.color = next;
      const handle = activeMeshHandleRef.current;
      // Pass the *source* polygons (pre-merge) — the renderer holds a
      // merged copy that doesn't see in-place edits. setPolygons without
      // an explicit merge flag reuses the mesh's current merge setting
      // (true for static models, false during animation playback).
      if (handle) handle.setPolygons(renderModelPolygons);
      requestGalleryDomRefresh();
      setMaterialEditVersion((version) => version + 1);
    },
    [renderModelPolygons, requestGalleryDomRefresh],
  );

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
        modelSearch={modelSearch}
        onModelSearchChange={setModelSearch}
        onImportClick={() => dropped.fileInputRef.current?.click()}
        fileInputRef={dropped.fileInputRef}
        onFileInputChange={dropped.handleFileInputChange}
        onRandomPreset={handleRandomPreset}
        modelCategories={modelCategories}
        isCategoryOpen={isCategoryOpen}
        onToggleCategory={handleToggleCategory}
        modelTreeId={modelTreeId}
        presetId={presetId}
        onPresetClick={handlePresetClick}
        attribution={selectedPreset.attribution}
      />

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
              onSceneDomChange={requestGalleryDomRefresh}
              onCameraChange={handleRenderCameraChange}
              enableSelection={sceneOptions.selection}
              meshId={renderLoaded?.label ?? "model"}
              onSelectionChange={setVanillaSelectedIds}
              gizmoMode={gizmoMode}
              enableHover={sceneOptions.hoverEffects}
              onHoverChange={setHoveredMeshId}
              onMeshHandleChange={(h) => { activeMeshHandleRef.current = h; }}
              onTransientHandleChange={(h) => { transientSceneHandleRef.current = h; }}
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
              gizmoDragging={gizmoDragging}
              setGizmoDragging={setGizmoDragging}
              handleCameraChange={handleRenderCameraChange}
              loaded={loaded}
              selectedMeshes={selectedMeshes}
              setSelectedMeshes={setSelectedMeshes}
              meshRef={meshRef}
              meshPosition={meshPosition}
              setMeshPosition={setMeshPosition}
              meshRotation={meshRotation}
              setMeshRotation={setMeshRotation}
              hoveredMeshId={hoveredMeshId}
              setHoveredMeshId={setHoveredMeshId}
              gizmoMode={gizmoMode}
              helperScale={helperScale}
              helperTarget={helperTarget}
              onSceneDomChange={requestGalleryDomRefresh}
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
        <DropOverlay active={dropped.dropActive} />
      </main>

      <StatsOverlay />

      <Dock
        id="gallery-controls-panel"
        className={mobilePanel === "controls" ? "is-mobile-open" : ""}
        loading={loading}
      >
        <DockModel
          metrics={metrics}
          disableStrategies={sceneOptions.disableStrategies}
          onUpdateScene={updateScene}
        />
        <DockMaterials
          meshes={inspectorMeshes}
          onColorChange={handleInspectorColorChange}
        />
        <DockRendering
          meshResolution={sceneOptions.meshResolution}
          interiorFill={sceneOptions.interiorFill}
          solidMaterials={sceneOptions.solidMaterials}
          textureLighting={sceneOptions.textureLighting}
          textureQuality={sceneOptions.textureQuality}
          hasActiveAnimation={hasActiveAnimation}
          hasSpriteLeaves={hasSpriteLeaves}
          onUpdateScene={updateScene}
        />
        <DockAnimation
          selectedAnimation={selectedAnimation}
          animationOptions={animationOptions}
          animationPaused={sceneOptions.animationPaused}
          animationTimeScale={sceneOptions.animationTimeScale}
          animationClipCount={selectableAnimationClips.length}
          onAnimationChange={setSelectedAnimation}
          onResetAnimatedPolygons={() => animation.setReactAnimatedPolygons(null)}
          onSelectAnimationClear={() => setSelectedAnimation("")}
          onUpdateScene={updateScene}
        />
        <DockInteraction
          interactive={sceneOptions.interactive}
          hoverEffects={sceneOptions.hoverEffects}
          selection={sceneOptions.selection}
          gizmoMode={gizmoMode}
          onUpdateScene={updateScene}
          onGizmoModeChange={setGizmoMode}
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
          onUpdateScene={updateScene}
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
          onUpdateScene={updateScene}
        />
      </Dock>

      <nav className="dn-mobile-tabs" aria-label="Gallery panels">
        <button
          type="button"
          className={`dn-mobile-tabs__button${mobilePanel === "models" ? " is-active" : ""}`}
          aria-controls="gallery-models-panel"
          aria-expanded={mobilePanel === "models"}
          onClick={() => setMobilePanel((current) => current === "models" ? null : "models")}
        >
          Models
        </button>
        <button
          type="button"
          className="dn-mobile-tabs__button dn-mobile-tabs__button--random"
          aria-label="Load random model"
          onClick={handleRandomPreset}
        >
          Random
        </button>
        <button
          type="button"
          className={`dn-mobile-tabs__button${mobilePanel === "controls" ? " is-active" : ""}`}
          aria-controls="gallery-controls-panel"
          aria-expanded={mobilePanel === "controls"}
          onClick={() => setMobilePanel((current) => current === "controls" ? null : "controls")}
        >
          Controls
        </button>
      </nav>
    </div>
  );
}
