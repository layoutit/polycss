/**
 * @layoutit/polycss/runtime — side-effect-free DOM rendering runtime.
 *
 * Exposes the imperative scene, camera, controls, selection, transform gizmo,
 * atlas/voxel renderers, diagnostics, and base stylesheet injector WITHOUT
 * custom-element classes, standalone snapshot export, or primitive shape
 * factories. Intended for framework adapters (`@layoutit/polycss-react`,
 * `@layoutit/polycss-vue`) and lean imperative bundles.
 */

// ── Imperative scene API ──────────────────────────────────────────
export { createPolyScene } from "./api/createPolyScene";
export type {
  PolyCameraControlTarget,
  PolyMeshHandle,
  PolyMeshTransform,
  PolySceneElements,
  PolySceneHandle,
  PolySceneOptions,
  PolyShadowOptions,
} from "./api/createPolyScene";

// ── Camera factories ──────────────────────────────────────────────
export {
  createPolyCamera,
  createPolyOrthographicCamera,
  createPolyPerspectiveCamera,
} from "./api/createPolyCamera";
export type {
  PolyCameraOptions,
  PolyOrthographicCameraHandle,
  PolyOrthographicCameraOptions,
  PolyPerspectiveCameraHandle,
  PolyPerspectiveCameraOptions,
} from "./api/createPolyCamera";

// ── Camera input ──────────────────────────────────────────────────
export { createPolyOrbitControls } from "./api/createPolyOrbitControls";
export type {
  PolyOrbitControlsHandle,
  PolyOrbitControlsOptions,
} from "./api/createPolyOrbitControls";

export { createPolyMapControls } from "./api/createPolyMapControls";
export type {
  PolyMapControlsHandle,
  PolyMapControlsOptions,
} from "./api/createPolyMapControls";

export { createPolyFirstPersonControls } from "./api/createPolyFirstPersonControls";
export type {
  PolyFirstPersonControlsHandle,
  PolyFirstPersonControlsOptions,
} from "./api/createPolyFirstPersonControls";

export type {
  PolyControlsAnimateOptions,
  PolyControlsBaseOptions,
  PolyControlsCamera,
  PolyControlsChangeEvent,
  PolyControlsEvent,
  PolyControlsHandle,
  PolyControlsInteractionEvent,
  PolyControlsListener,
} from "./api/controls/common";

// ── Mesh selection & transform gizmo ──────────────────────────────
export { createSelect } from "./api/createSelect";
export type { PolySelectOptions, PolySelectionHandle } from "./api/createSelect";

export { createSelectionController } from "./api/controls/selectionEngine";
export type {
  SelectionController,
  SelectionControllerOptions,
} from "./api/controls/selectionEngine";

export { createTransformControls } from "./api/createTransformControls";
export type {
  PolyTransformControlsHandle,
  PolyTransformControlsObjectChangeEvent,
  PolyTransformControlsOptions,
} from "./api/createTransformControls";

export {
  RING_MASK_INNER_RATIO,
  RING_MASK_OUTER_RATIO,
  attachDeclarativeGizmoFallback,
  buildArrowGizmoPolygons,
  buildPlaneGizmoPolygons,
  buildRingGizmoPolygons,
  buildTransformGizmoEntries,
  computeGizmoWrapperPositionCss,
  gizmoAlphaForKey,
  isArrowSpecVisible,
  isPlaneSpecVisible,
  isRingSpecVisible,
  startAxisDrag,
  startDeclarativeArrowDrag,
  startDeclarativePlaneDrag,
  startDeclarativeRingDrag,
  startPlaneDrag,
  startRingDrag,
  swallowNextClick,
} from "./api/controls/gizmoEngine";
export type {
  AxisDragParams,
  BuildTransformGizmoEntriesOptions,
  DeclarativeGizmoCallbacks,
  DeclarativeGizmoDragState,
  DeclarativeGizmoObjectChangeEvent,
  DeclarativeGizmoTarget,
  GizmoArrowSpec,
  GizmoMode,
  GizmoPlaneSpec,
  GizmoPolygonEntry,
  GizmoRingSpec,
  GizmoVisibility,
  PlaneDragParams,
  RingDragParams,
  TransformGizmoCache,
  TransformGizmoEntries,
} from "./api/controls/gizmoEngine";

export {
  buildPolyPointerEvent,
  createMeshElementRegistry,
  pointInMeshElement,
} from "./api/meshHitTest";
export type {
  MeshElementRegistry,
  SynthesizedPolyPointerEvent,
} from "./api/meshHitTest";

export {
  adaptFallbackCamera,
  applyCameraTransformDirect,
  bindCameraStoreSync,
  createLiveRuntimeCamera,
  observeViewportHeight,
  writeCameraSnapshotAttrs,
} from "./api/cameraSnapshotAttrs";
export type {
  CameraSyncStoreLike,
  LiveRuntimeCameraOptions,
  WriteCameraSnapshotAttrsOptions,
} from "./api/cameraSnapshotAttrs";

export {
  clearOwnedDomNodes,
  renderStandaloneMeshIntoWrapper,
  restoreVoxelMeshClass,
} from "./api/standaloneMesh";
export type { StandaloneMeshMountResult } from "./api/standaloneMesh";

export {
  buildDirectMaterialLeafDescriptor,
  buildFallbackLeafDescriptor,
  buildPolyWrapperTransform,
  cssPropToCamel,
  isAxisAlignedRectUVs,
  readElementDataAttrs,
  readElementStyleRecord,
  syncLeafBorderShapeStyle,
} from "./render/polyLeafDescriptor";
export type {
  DirectMaterialLeafDescriptor,
  FallbackLeafDescriptor,
  PolyUvRect,
} from "./render/polyLeafDescriptor";

// ── Low-level atlas & voxel renderers ─────────────────────────────
export {
  buildAtlasPages,
  buildTextureEdgeRepairSets,
  computeTextureAtlasPlanPublic,
  cssBorderShapeForPlan,
  filterAtlasPlans,
  formatBorderShapeEntryMatrix,
  formatCssLengthPx,
  formatMatrix3d,
  formatSolidQuadEntryMatrix,
  getSolidPaintDefaults,
  getSolidPaintDefaultsFromPlans,
  isBorderShapeSupported,
  isFullRectSolid,
  isProjectiveQuadPlan,
  isSolidTrianglePlan,
  isSolidTriangleSupported,
  packTextureAtlasPlansWithScale,
  renderPolygonsWithStableTriangles,
  renderPolygonsWithTextureAtlas,
  renderPolygonsWithTextureAtlasAsync,
  updatePolygonsWithStableTopology,
  updatePolygonsWithStableTriangles,
  updateStableTriangleFrame,
} from "./render/textureAtlas";
export type {
  ComputeTextureAtlasPlanOptions,
  PackedAtlas,
  PackedPage,
  PackedTextureAtlasEntry,
  PolyRenderStrategiesOption,
  PolyRenderStrategy,
  RenderTextureAtlasAsyncResult,
  RenderTextureAtlasOptions,
  RenderTextureAtlasResult,
  RenderedPoly,
  SolidPaintDefaults,
  SolidTriangleFrame,
  TextureAtlasPage,
  TextureAtlasPlan,
  TextureQuality,
} from "./render/textureAtlas";

export { createPolyVoxelRenderer } from "./render/voxelRenderer";
export type {
  PolyVoxelRenderer,
  PolyVoxelRendererOptions,
} from "./render/voxelRenderer";

// ── Render diagnostics ────────────────────────────────────────────
export {
  collectPolyRenderStats,
  collectPolyTextureReadiness,
  queryPolyLeaves,
} from "./render/renderStats";
export type {
  PolyCameraSnapshotStats,
  PolyLeafInfo,
  PolyRenderLeafStrategy,
  PolyRenderStats,
  PolyRenderStatsOptions,
  PolyRenderSurfaceLeafCounts,
  PolySnapshotRenderStats,
  PolyTextureReadiness,
  PolyTextureRenderStats,
} from "./render/renderStats";

/**
 * @internal Adapter-plumbing exports below are consumed by the lockstep
 * `@layoutit/polycss-react` and `@layoutit/polycss-vue` packages and are not
 * part of the public semver-stable imperative API surface.
 */
export { setInlineStyleProperty } from "./render/atlas/paintDefaults";

// ── Style injection ───────────────────────────────────────────────
export { injectPolyBaseStyles } from "./styles/styles";
