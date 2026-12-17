// @layoutit/polycss-core — Pure-math polygon rendering engine (zero browser globals).
//
// Organized into two tiers so callers and agents can distinguish user-facing
// headless APIs from internal renderer/morph plumbing without changing import paths:
//   - PART 1: Public User & Headless API (types, parsers, mesh ops, helpers, camera, animation, stats)
//   - PART 2: Renderer & Morph Contract (atlas/strategy planning, controls math, shadows, transforms)
//
// WARNING: @layoutit/polycss-morph pins core exports against the npm-published version
// (checked by `pnpm check:packs`). Never remove or rename morph-pinned symbols in Part 2.

// ═══════════════════════════════════════════════════════════════════
// PART 1 — PUBLIC USER & HEADLESS API
// ═══════════════════════════════════════════════════════════════════

// ── Types ─────────────────────────────────────────────────────────
export type {
  Vec2,
  Vec3,
  TextureTriangle,
  PolyTextureAlphaMode,
  PolyTextureWrap,
  PolyTextureWrapMode,
  PolyTextureLeafSizing,
  PolyTextureBackend,
  PolyTextureImageRendering,
  PolyTextureImageLighting,
  PolyTextureProjection,
  PolyTextureImageSource,
  PolyTexturePresentation,
  Polygon,
  PolyMaterial,
  PolyDirectionalLight,
  PolyPointLight,
  PolyAmbientLight,
  PolyTextureLightingMode,
  MeshResolution,
} from "./types";

// ── Scene context + normalization ────────────────────────────────
export {
  buildSceneContext,
  computeSceneBbox,
  normalizePolygons,
  recenterPolygons,
} from "./scene/context";
export type {
  SceneContext,
  SceneContextBuildArgs,
  SceneContextBuildResult,
  SceneBbox,
  NormalizeResult,
} from "./scene/context";

// ── Polygon geometry & rotation math ─────────────────────────────
export { polygonFaces } from "./scene/polygonGeometry";
export type { PolygonFace } from "./scene/polygonGeometry";
export { rotateVec3, inverseRotateVec3, rotateVec3InWrapperCssFrame } from "./math/rotation";
export {
  quatFromAxisAngle,
  quatFromEulerXYZ,
  quatMultiply,
  eulerXYZFromQuat,
  QUAT_IDENTITY,
} from "./math/quaternion";
export type { Quat } from "./math/quaternion";

// ── Camera ────────────────────────────────────────────────────────
export {
  createIsometricCamera,
  buildPolyCameraSceneTransform,
  polyCameraTargetToCss,
  resolvePolyCameraAppliedPerspectiveStyle,
  capturePolyCameraSnapshot,
  DEFAULT_CAMERA_STATE,
  BASE_TILE,
} from "./camera/camera";
export type {
  CameraState,
  CameraHandle,
  AutoRotateOption,
  AutoRotateConfig,
  CameraStyleInput,
  PolyCameraSceneTransformOptions,
  PolyCameraProjection,
  PolyCameraSnapshot,
  PolyCameraSnapshotOptions,
  PolyCameraSnapshotSource,
} from "./camera/camera";
export { screenToWorldRay, screenToWorldOnSphere } from "./camera/unproject";
export type { ScreenToWorldOptions } from "./camera/unproject";

// ── Color ─────────────────────────────────────────────────────────
export { parseColor } from "./color/lighting";
export type { ParsedColor } from "./color/lighting";
export {
  parsePureColor,
  parseHexColor,
  parseRgbColor,
  clampChannel,
  formatColor,
  normalizeSolidColorKey,
} from "./color/color";

// ── Parsers ───────────────────────────────────────────────────────
export type {
  ParseAnimationClip,
  ParseAnimationController,
  PolyVoxelCell,
  PolyVoxelFace,
  PolyVoxelSource,
  ParseStlColor,
  ParseStlSolid,
  ParseStlTopology,
  ParseResult,
} from "./parser/types";
export { parseObj } from "./parser/parseObj";
export type { ObjParseOptions } from "./parser/parseObj";
export { parseMtl } from "./parser/parseMtl";
export type { MtlParseResult } from "./parser/parseMtl";
export { parseGltf } from "./parser/parseGltf";
export type { GltfParseOptions } from "./parser/parseGltf";
export { bakeSolidTextureSamples } from "./parser/solidTextureSamples";
export type { SolidTextureSampleOptions } from "./parser/solidTextureSamples";
export { parseVox } from "./parser/parseVox";
export type { VoxParseOptions } from "./parser/parseVox";
export { parseStl } from "./parser/parseStl";
export type { StlParseOptions } from "./parser/parseStl";
export { loadMesh } from "./parser/loadMesh";
export type { LoadMeshOptions } from "./parser/loadMesh";

// ── Mesh post-processing & culling ───────────────────────────────
export { mergePolygons } from "./merge/mergePolygons";
export {
  dedupeOverlappingPolygons,
  findOverlappingPolygonDuplicates,
} from "./merge/dedupeOverlappingPolygons";
export type { DedupeOverlappingPolygonsOptions } from "./merge/dedupeOverlappingPolygons";
export { coverPlanarPolygons } from "./merge/coverPlanarPolygons";
export type { CoverPlanarPolygonsOptions } from "./merge/coverPlanarPolygons";
export { optimizeMeshPolygons } from "./merge/optimizePolygons";
export type { OptimizeMeshPolygonsOptions } from "./merge/optimizePolygons";
export { optimizeMeshParseResult } from "./parser/optimizeMeshParseResult";
export type { OptimizeMeshParseResultOptions } from "./parser/optimizeMeshParseResult";
export { simplifyTriangleMeshPolygons } from "./merge/simplifyTriangleMesh";
export type { SimplifyTriangleMeshPolygonsOptions } from "./merge/simplifyTriangleMesh";
export {
  DEFAULT_SEAM_OVERLAP_OPTIONS,
  seamOverlapDiagnostics,
} from "./merge/seamRepair";
export type {
  SeamOverlapDiagnostics,
  SeamOverlapOptions,
} from "./merge/seamRepair";
export { cullInteriorPolygons } from "./cull/cullInteriorPolygons";
export type { CullInteriorOptions } from "./cull/cullInteriorPolygons";
export {
  CAMERA_BACKFACE_CULL_EPS,
  VOXEL_CAMERA_CULL_AXIS_EPS,
  VOXEL_CAMERA_CULL_NORMAL_LIMIT,
  cameraCullNormalGroups,
  cameraCullNormalGroupsFromPolygons,
  cameraCullNormalKey,
  cameraCullVisibleSignature,
  cameraFacingDepth,
  isAxisAlignedSurfaceNormal,
  isVoxelCameraCullableNormalGroups,
  normalFacesCamera,
  polygonCssSurfaceNormal,
  polygonFacesCamera,
} from "./cull/cameraBackfaceCulling";
export type {
  CameraCullNormalGroup,
  CameraCullRotation,
} from "./cull/cameraBackfaceCulling";

// ── Helper geometry (boxes, axes, primitives, gizmo shapes) ──────
export {
  axesHelperPolygons,
  boxPolygons,
  arrowPolygons,
  ringPolygons,
  ringQuadPolygons,
  planePolygons,
  octahedronPolygons,
  spherePolygons,
  tetrahedronPolygons,
  icosahedronPolygons,
  dodecahedronPolygons,
  cylinderPolygons,
  conePolygons,
  torusPolygons,
} from "./helpers";
export type {
  AxesHelperOptions,
  BoxFace,
  BoxFaceOptions,
  BoxPolygonsOptions,
  ArrowPolygonsOptions,
  RingPolygonsOptions,
  RingQuadPolygonsOptions,
  PlanePolygonsOptions,
  OctahedronPolygonsOptions,
  SpherePolygonsOptions,
  TetrahedronPolygonsOptions,
  IcosahedronPolygonsOptions,
  DodecahedronPolygonsOptions,
  CylinderPolygonsOptions,
  ConePolygonsOptions,
  TorusPolygonsOptions,
} from "./helpers";

// ── Animation ─────────────────────────────────────────────────────
export {
  createPolyAnimationMixer,
  LoopOnce,
  LoopRepeat,
  LoopPingPong,
} from "./animation";
export { optimizeAnimatedMeshPolygons } from "./animation/optimizeAnimatedMeshPolygons";
export type { OptimizeAnimatedMeshPolygonsOptions } from "./animation/optimizeAnimatedMeshPolygons";
export type {
  PolyAnimationClip,
  PolyAnimationAction,
  PolyAnimationMixer,
  PolyAnimationTarget,
  LoopMode,
} from "./animation";

// ── Render stats & diagnostics ───────────────────────────────────
export {
  collectPolyRenderStats,
  collectPolyTextureReadiness,
  queryPolyLeaves,
} from "./render/renderStats";
export type {
  PolyLeafInfo,
  PolyRenderLeafStrategy,
  PolyRenderStats,
  PolyRenderStatsElement,
  PolyRenderStatsOptions,
  PolyRenderStatsRoot,
  PolyRenderSurfaceLeafCounts,
  PolyCameraSnapshotStats,
  PolySnapshotRenderStats,
  PolyTextureRenderStats,
  PolyTextureReadiness,
} from "./render/renderStats";

// ═══════════════════════════════════════════════════════════════════
// PART 2 — RENDERER & MORPH CONTRACT (@layoutit/polycss, @layoutit/polycss-morph)
// ═══════════════════════════════════════════════════════════════════

// ── Transforms (CSS scene / mesh / iframe) ───────────────────────
export { buildPolyIframeTransform, buildPolyMeshTransform } from "./transform/meshTransform";
export type { PolyMeshTransformInput } from "./transform/meshTransform";
export { buildPolySceneTransform } from "./transform/sceneTransform";
export type { PolySceneTransformInput } from "./transform/sceneTransform";

// ── Controls math (orbit / map, first-person, transform gizmo) ────
export {
  WHEEL_IDLE_END_MS,
  ANIM_FRAME_MS,
  ANIM_DT_CLAMP_MS,
  applyOrbit,
  applyPan,
  normalizeWheelDelta,
  applyWheelZoom,
  applyWheelDolly,
} from "./controls/orbit";
export type {
  PolyControlsAnimateOptions,
  PolyControlsCamera,
} from "./controls/orbit";
export {
  JUMP_KEYS,
  CROUCH_KEYS,
  isFpvKey,
  FIRST_PERSON_DEFAULTS,
  resolveFirstPersonOptions,
  forwardDir,
  stepFirstPersonPhysics,
} from "./controls/firstPerson";
export type {
  PolyFirstPersonControlsOptions,
  PolyFirstPersonResolvedOptions,
  PolyFirstPersonPhysicsState,
  PolyFirstPersonPhysicsResult,
} from "./controls/firstPerson";
export {
  ALPHA_IDLE,
  ALPHA_HOVER,
  ALPHA_DRAGGING,
  SCENE_TILE_SIZE,
  SHAFT_HALF_THICKNESS_RATIO,
  HEAD_LENGTH_RATIO,
  HEAD_HALF_THICKNESS_RATIO,
  RING_RADIUS_RATIO,
  RING_HALF_THICKNESS_RATIO,
  RING_QUAD_OUTER_RATIO,
  PLANE_HALF_SIZE_RATIO,
  PLANE_OFFSET_RATIO,
  SCREEN_AXIS_DEAD_ZONE_SQ,
  WORLD_AXIS_FOR_CSS,
  ARROW_SPECS,
  RING_SPECS,
  PLANE_SPECS,
  userAxisLetterOf,
  withAlpha,
  snap,
  isAxisBackFacing,
  gizmoLengthForMesh,
  gizmoCenterForMesh,
  solveAxisDragDelta,
  screenPlaneDet,
  solvePlaneDragDeltas,
  unwrapAngleDelta,
} from "./controls/gizmo";
export type { GizmoScreenAxis } from "./controls/gizmo";

// ── Cast & receiver shadows ──────────────────────────────────────
export {
  convexHull2D,
  ensureCcw2D,
  projectCssVertexToGround,
} from "./shadow/projection";
export { computeParametricShadowSilhouette } from "./shadow/parametricSilhouette";
export { computeCoverageShadowSilhouette } from "./shadow/coverageSilhouette";
export {
  buildParametricCasterOverride,
  type ParametricOverrideInput,
  type ParametricOverrideResult,
} from "./shadow/parametricOverride";
export { clipPolygonToConvex2D } from "./shadow/clipping";
export {
  expandConvexHullOutward,
  groupReceiverFaceGroups,
  meshScaleVec3,
  RECEIVER_NORMAL_TOL,
  RECEIVER_OFFSET_TOL,
  RECEIVER_OUTLINE_EXPAND,
  cssDistanceToWorld,
  cssPositionToWorld,
  polyCssDistanceToWorld,
  polyCssPositionToWorld,
  worldDistanceToCss,
  worldDistanceToPolyCss,
  worldCssForMesh,
  worldDirectionToCss,
  worldDirectionToPolyCss,
  worldDirectionalLightToCss,
  worldDirectionalLightToPolyCss,
  worldPositionToCss,
  worldPositionToPolyCss,
} from "./shadow/receiverFaceGroups";
export type { ReceiverPlaneGroup } from "./shadow/receiverFaceGroups";
export {
  buildSharedEdgeMap,
  computeMergedReceiverShadows,
  computeReceiverShadowFaces,
  prepareCasterEdgeOwners,
  prepareCasterPolyItems,
  prepareReceiverFacePlanes,
  receiverShadowCameraSignature,
  POLY_DEFAULT_SHADOW_LIFT,
  SHADOW_CLIP_SEAM_BLEED,
} from "./shadow/computeReceiverShadows";
export type {
  CasterPolyItem,
  ComputeReceiverShadowFacesInput,
  MergedReceiverShadowInput,
  MergedShadowFace,
  MergedShadowLayer,
  ReceiverCasterInput,
  ReceiverFacePlane,
  ReceiverShadowFaceSpec,
  ReceiverShadowPath,
  ReceiverShadowSignatureLights,
} from "./shadow/computeReceiverShadows";
export {
  buildEdgeOwners,
  classifyFacing,
  extractSilhouetteLoops,
} from "./shadow/silhouette";
export type { EdgeOwners } from "./shadow/silhouette";

// ── Atlas & render-strategy math (pinned by @layoutit/polycss + @layoutit/polycss-morph) ──
// Morph-pinned runtime imports:
//   SOLID_TRIANGLE_CANONICAL_SIZE, computeSolidTrianglePlanFromCssPoints,
//   computeProjectiveQuadCoefficients, resolveProjectiveQuadGuards,
//   computeTextureAtlasPlanPublic, packTextureAtlasPlansWithScaleCore, crossVec
export {
  DEFAULT_TILE,
  DEFAULT_LIGHT_DIR,
  DEFAULT_LIGHT_COLOR,
  DEFAULT_LIGHT_INTENSITY,
  DEFAULT_AMBIENT_COLOR,
  DEFAULT_AMBIENT_INTENSITY,
  BASIS_EPS,
  TEXTURE_TRIANGLE_BLEED,
  TEXTURE_EDGE_REPAIR_ALPHA_MIN,
  TEXTURE_EDGE_REPAIR_SOURCE_ALPHA_MIN,
  TEXTURE_EDGE_REPAIR_RADIUS,
  SOLID_TRIANGLE_BLEED,
  DEFAULT_MATRIX_DECIMALS,
  SOLID_QUAD_CANONICAL_SIZE,
  SOLID_TRIANGLE_CANONICAL_SIZE, // pinned by @layoutit/polycss-morph
  SOLID_TRIANGLE_MEDIUM_CORNER_CANONICAL_SIZE,
  SOLID_TRIANGLE_LARGE_CORNER_CANONICAL_SIZE,
  BORDER_SHAPE_CANONICAL_SIZE,
  BORDER_SHAPE_BLEED,
  PROJECTIVE_QUAD_DENOM_EPS,
  PROJECTIVE_QUAD_MAX_WEIGHT_RATIO,
  PROJECTIVE_QUAD_BLEED,
  DEFAULT_SEAM_BLEED,
  resolveSeamBleedPx,
  seamBleedPrimitiveRatio,
} from "./atlas/constants";
export type {
  RGB,
  RGBFactors,
  PolyTextureLeafGeometry,
  PolyTextureLeafResolverOptions,
  PolyTextureLeafSourceRect,
  UvAffine,
  UvSampleRect,
  TextureTrianglePlan,
  TextureAtlasPlan, // pinned by @layoutit/polycss-morph
  BorderShapeBounds,
  CornerShapeCorner,
  CornerShapeRadius,
  CornerShapeGeometry,
  TextureQuality,
  PolySeamBleed,
  PolySeamBleedEdgeValue,
  PolySeamBleedEdges,
  PolyRenderStrategy,
  SolidTrianglePrimitive,
  PolyRenderStrategiesOption,
  SeamBleedInsets,
  PackedTextureAtlasEntry, // pinned by @layoutit/polycss-morph
  PackedPage,
  PackedAtlas,
  SolidTriangleBasis, // pinned by @layoutit/polycss-morph
  SolidTriangleColorPlan,
  SolidTrianglePlan,
  SolidTriangleComputeOptions,
  StableTriangleColorState,
  SolidTriangleFrame,
  SolidPaintDefaults,
  TextureAtlasPage,
  LocalBasis,
  BasisHint,
  PolygonBasisInfo,
  ProjectiveQuadGuardSettings,
  ProjectiveQuadGuardOverrides,
  ProjectiveQuadGuardGlobal,
  ProjectiveQuadCoefficients,
  StablePlanBasis,
  ComputeTextureAtlasPlanOptions,
  SolidTrianglePlanOptions,
} from "./atlas/types";
export {
  formatCssLength,
  formatMatrix3dValues,
  formatSolidQuadMatrix,
  formatMatrix3d,
  formatCssLengthPx,
  formatSolidQuadEntryMatrix,
} from "./atlas/matrix";
export {
  buildTextureEdgeRepairSets,
  buildSeamBleedPolygonSet,
  buildSeamBleedPolygonEdges,
} from "./atlas/edgeRepair";
export {
  parseHex,
  rgbKey,
  rgbToHex,
  shadePolygon,
  rgbEqual,
  stepRgbToward,
  rgbToCss,
  colorErrorScore,
} from "./atlas/paintDefaults";
export {
  fullRectBounds,
  isFullRectSolid,
  isSolidTrianglePlan,
  isProjectiveQuadPlan,
  incrementCount,
  dominantCountKey,
  filterAtlasPlans,
  getSolidPaintDefaultsForPlansCore,
} from "./atlas/strategy";
export type {
  FilterAtlasPlansEnv,
  GetSolidPaintDefaultsEnv,
} from "./atlas/strategy";
export {
  signedArea2D,
  expandClipPoints,
  stableBasisFromPlan,
  stableTriangleMatrixDecimals,
} from "./atlas/solidTriangle";
export {
  cornerShapeGeometryForPlan,
  cssBorderShapeForPlan,
  formatBorderShapeEntryMatrix,
  formatBorderShapeElementStyle,
  formatCornerShapeElementStyle,
} from "./atlas/borderShape";
export {
  computeSolidTriangleColorPlan,
  computeSolidTrianglePlan,
  computeSolidTrianglePlanFromCssPoints, // pinned by @layoutit/polycss-morph
} from "./atlas/solidTrianglePlan";
export {
  resolveProjectiveQuadGuards, // pinned by @layoutit/polycss-morph
  computeProjectiveQuadCoefficients, // pinned by @layoutit/polycss-morph
  computeProjectiveQuadMatrix,
  crossVec, // pinned by @layoutit/polycss-morph
  buildBasisHints,
  isFullRectBasis,
  computeTextureAtlasPlan,
  computeTextureAtlasPlanPublic, // pinned by @layoutit/polycss-morph
} from "./atlas/plan";
export {
  resolvePolyTextureLeafGeometry,
} from "./atlas/textureLeaf";
export {
  resolvePolyTextureImageRendering,
  resolvePolyTextureImageSource,
  resolvePolyTexturePresentation,
  resolvePolyTextureUrl,
} from "./atlas/textureSource";
export {
  atlasCanonicalSizeForEntry,
  packTextureAtlasPlansWithScaleCore, // pinned by @layoutit/polycss-morph
} from "./atlas/packing";
