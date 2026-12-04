/**
 * @layoutit/polycss/runtime — side-effect-free DOM rendering runtime.
 *
 * Exposes the public imperative scene, camera, controls, selection, transform
 * gizmo, atlas/voxel renderers, diagnostics, and base stylesheet injector
 * WITHOUT custom-element classes, standalone snapshot export, or primitive
 * shape factories. Framework adapter plumbing lives in `@layoutit/polycss/internal`.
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

export { createTransformControls } from "./api/createTransformControls";
export type {
  PolyTransformControlsHandle,
  PolyTransformControlsObjectChangeEvent,
  PolyTransformControlsOptions,
} from "./api/createTransformControls";
export type { GizmoMode } from "./api/controls/gizmoEngine";
export { pointInMeshElement } from "./api/meshHitTest";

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

// ── Style injection ───────────────────────────────────────────────
export { injectPolyBaseStyles } from "./styles/styles";
