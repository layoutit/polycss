// @layoutit/polycss-core — Pure-math polygon rendering engine (zero browser globals).
//
// Public exports define the supported core package surface. Anything not
// exported here is implementation detail.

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
export { DEFAULT_PROJECTION } from "./types";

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

// ── Polygon geometry helper ──────────────────────────────────────
export { polygonFaces, computeTexturePaintMetrics } from "./scene/polygonGeometry";
export type {
  PolygonFace,
  TexturePaintMetrics,
  TexturePaintMetricsOptions,
} from "./scene/polygonGeometry";

// ── Rotation math ────────────────────────────────────────────────
export { rotateVec3, inverseRotateVec3, rotateVec3InWrapperCssFrame } from "./math/rotation";
export { transformPointMat4 } from "./math/vec3";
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
  normalizeInvertMultiplier,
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

// ── Color & lighting ─────────────────────────────────────────────
export {
  parseColor,
  shadeColor,
  computeShapeLighting,
} from "./color/lighting";
export type { ParsedColor } from "./color/lighting";

export {
  parsePureColor,
  parseHexColor,
  parseRgbColor,
  clampChannel,
  formatColor,
  normalizeSolidColorKey,
} from "./color/color";

// ── Mesh post-processing ──────────────────────────────────────────
export { mergePolygons } from "./merge/mergePolygons";
export {
  dedupeOverlappingPolygons,
  findOverlappingPolygonDuplicates,
} from "./merge/dedupeOverlappingPolygons";
export type { DedupeOverlappingPolygonsOptions } from "./merge/dedupeOverlappingPolygons";
export { coverPlanarPolygons } from "./merge/coverPlanarPolygons";
export type { CoverPlanarPolygonsOptions } from "./merge/coverPlanarPolygons";
export { optimizeMeshPolygons } from "./merge/optimizePolygons";
export type {
  OptimizeMeshPolygonsOptions,
} from "./merge/optimizePolygons";
export { optimizeMeshParseResult } from "./parser/optimizeMeshParseResult";
export type {
  OptimizeMeshParseResultOptions,
} from "./parser/optimizeMeshParseResult";
export { simplifyTriangleMeshPolygons } from "./merge/simplifyTriangleMesh";
export type {
  SimplifyTriangleMeshPolygonsOptions,
} from "./merge/simplifyTriangleMesh";
export {
  DEFAULT_SEAM_FACET_SPLIT_OPTIONS,
  DEFAULT_SEAM_OVERLAP_OPTIONS,
  repairMeshSeams,
  seamFacetSplitPolygons,
  seamFacetSplitReport,
  seamOverlapDiagnostics,
  seamOverlapPolygons,
  seamOverlapReport,
} from "./merge/seamRepair";
export type {
  SeamFacetSplitCandidate,
  SeamFacetSplitCandidateReason,
  SeamFacetSplitOptions,
  SeamFacetSplitReport,
  SeamOverlapCandidate,
  SeamOverlapCandidateKind,
  SeamOverlapDiagnostics,
  SeamOverlapOptions,
} from "./merge/seamRepair";
export { cullInteriorPolygons } from "./cull/cullInteriorPolygons";
export type { CullInteriorOptions } from "./cull/cullInteriorPolygons";
export { computeLightVisibility } from "./cull/lightVisibility";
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

// ── Helper geometry (boxes, axes, light marker, transform arrows / rings) ─
export { axesHelperPolygons, boxPolygons, arrowPolygons, ringPolygons, ringQuadPolygons, planePolygons, octahedronPolygons, spherePolygons, tetrahedronPolygons, icosahedronPolygons, dodecahedronPolygons, cylinderPolygons, conePolygons, torusPolygons } from "./helpers";
export type { AxesHelperOptions, BoxFace, BoxFaceOptions, BoxPolygonsOptions, ArrowPolygonsOptions, RingPolygonsOptions, RingQuadPolygonsOptions, PlanePolygonsOptions, OctahedronPolygonsOptions, SpherePolygonsOptions, TetrahedronPolygonsOptions, IcosahedronPolygonsOptions, DodecahedronPolygonsOptions, CylinderPolygonsOptions, ConePolygonsOptions, TorusPolygonsOptions } from "./helpers";

// ── Controls math (orbit / map, first-person, transform gizmo) ────
export {
  WHEEL_IDLE_END_MS,
  POINTER_DRAG_SPEED,
  ZOOM_STEP,
  PINCH_AMP,
  SCROLL_AMP,
  ANIM_FRAME_MS,
  ANIM_DT_CLAMP_MS,
  DOLLY_STEP,
  invertFactor,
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
  FORWARD_KEYS,
  BACK_KEYS,
  LEFT_KEYS,
  RIGHT_KEYS,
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
  COLOR_X,
  COLOR_Y,
  COLOR_Z,
  ALPHA_IDLE,
  ALPHA_HOVER,
  ALPHA_DRAGGING,
  SCENE_TILE_SIZE,
  FALLBACK_SHAFT_LENGTH,
  SHAFT_LENGTH_RATIO,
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

// ── Shadow ────────────────────────────────────────────────────────
export {
  BAKED_SHADOW_MIN_UP,
  BAKED_SHADOW_Z_SQUASH,
  buildBakedShadowProjectionMatrix,
  convexHull2D,
  ensureCcw2D,
  isBakedShadowCaster,
  isPointShadowCaster,
  polygonSignedArea2D,
  projectCssVertexToGround,
  projectCssVertexToGroundFromPoint,
} from "./shadow/projection";
export { computeParametricShadowSilhouette } from "./shadow/parametricSilhouette";
export { computeCoverageShadowSilhouette } from "./shadow/coverageSilhouette";
export {
  buildParametricCasterOverride,
  isFlatCaster,
  isConvexCaster,
  type ParametricOverrideInput,
  type ParametricOverrideResult,
} from "./shadow/parametricOverride";
export { clipPolygonToConvex2D } from "./shadow/clipping";
export {
  detectMemberSharedEdges,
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
export { buildPolyIframeTransform, buildPolyMeshTransform } from "./transform/meshTransform";
export type { PolyMeshTransformInput } from "./transform/meshTransform";
export { buildPolySceneTransform } from "./transform/sceneTransform";
export type { PolySceneTransformInput } from "./transform/sceneTransform";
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
export {
  bakeSolidTextureSamples,
  bakeSolidTextureSampledPolygons,
} from "./parser/solidTextureSamples";
export type { SolidTextureSampleOptions } from "./parser/solidTextureSamples";
export { parseVox } from "./parser/parseVox";
export type { VoxParseOptions } from "./parser/parseVox";
export { parseStl } from "./parser/parseStl";
export type { StlParseOptions } from "./parser/parseStl";
export { loadMesh } from "./parser/loadMesh";
export type { LoadMeshOptions } from "./parser/loadMesh";

// ── Atlas (pure math) ────────────────────────────────────────────
export {
  DEFAULT_TILE,
  DEFAULT_LIGHT_DIR,
  DEFAULT_LIGHT_COLOR,
  DEFAULT_LIGHT_INTENSITY,
  DEFAULT_AMBIENT_COLOR,
  DEFAULT_AMBIENT_INTENSITY,
  ATLAS_MAX_SIZE,
  ATLAS_PADDING,
  MIN_ATLAS_SCALE,
  MAX_ATLAS_SCALE,
  AUTO_ATLAS_LOW_AREA,
  AUTO_ATLAS_MEDIUM_AREA,
  AUTO_ATLAS_MAX_BITMAP_SIDE,
  AUTO_ATLAS_MAX_DECODED_BYTES_MOBILE,
  AUTO_ATLAS_MAX_DECODED_BYTES_DESKTOP,
  AUTO_ATLAS_SCALE_GUARD,
  COLOR_PARSE_CACHE_MAX,
  ASYNC_RENDER_BUDGET_MS,
  RECT_EPS,
  BASIS_EPS,
  SURFACE_NORMAL_EPS,
  SURFACE_DISTANCE_EPS,
  SEAM_LIGHT_EPS,
  TEXTURE_TRIANGLE_BLEED,
  TEXTURE_EDGE_REPAIR_ALPHA_MIN,
  TEXTURE_EDGE_REPAIR_SOURCE_ALPHA_MIN,
  TEXTURE_EDGE_REPAIR_RADIUS,
  SOLID_TRIANGLE_BLEED,
  DEFAULT_MATRIX_DECIMALS,
  DEFAULT_BORDER_SHAPE_DECIMALS,
  DEFAULT_ATLAS_CSS_DECIMALS,
  DECIMAL_SCALES,
  SOLID_QUAD_CANONICAL_SIZE,
  SOLID_TRIANGLE_CANONICAL_SIZE,
  SOLID_TRIANGLE_LARGE_BORDER_CANONICAL_SIZE,
  ATLAS_CANONICAL_SIZE_EXPLICIT,
  ATLAS_CANONICAL_SIZE_AUTO_DESKTOP,
  BORDER_SHAPE_CENTER_PERCENT,
  BORDER_SHAPE_POINT_EPS,
  BORDER_SHAPE_CANONICAL_SIZE,
  BORDER_SHAPE_BLEED,
  CORNER_SHAPE_POINT_EPS,
  CORNER_SHAPE_DUPLICATE_EPS,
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
  TextureAtlasPlan,
  BorderShapeBounds,
  BorderShapeGeometry,
  CornerShapeCorner,
  CornerShapeSide,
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
  PackedTextureAtlasEntry,
  PackedPage,
  PackingShelf,
  PackingPage,
  PackedAtlas,
  SolidTriangleBasis,
  SolidTriangleColorPlan,
  SolidTrianglePlan,
  SolidTriangleComputeOptions,
  StableTriangleColorState,
  SolidTriangleFrame,
  SolidPaintDefaults,
  TextureAtlasPage,
  RectBrush,
  LocalBasis,
  BasisOptions,
  BasisHint,
  PolygonBasisInfo,
  ProjectiveQuadGuardSettings,
  ProjectiveQuadGuardOverrides,
  ProjectiveQuadGuardGlobal,
  ProjectiveQuadCoefficients,
  StablePlanBasis,
  ComputeTextureAtlasPlanOptions,
  SolidTrianglePlanOptions,
  InternalSolidTrianglePlanOptions,
} from "./atlas/types";
export {
  roundDecimal,
  formatCssLength,
  formatMatrix3dValues,
  formatAffineMatrix3dColumns,
  formatAffineMatrix3dScalars,
  formatAffineMatrix3dTransformScalars,
  formatScaledMatrixFromPlan,
  formatBorderShapeMatrix,
  formatSolidQuadMatrix,
  formatAtlasMatrix,
  formatPercent,
  formatMatrix3d,
  formatCssLengthPx,
  formatSolidQuadEntryMatrix,
} from "./atlas/matrix";
export {
  buildTextureEdgeRepairSets,
  resolveSeamBleed,
  safePlanSeamBleedAmount,
  computePlanSeamBleedEdgeAmounts,
  seamBleedAmountArray,
  computeSeamBleedInsets,
  buildSeamBleedPolygonSet,
  buildSeamBleedPolygonEdges,
} from "./atlas/edgeRepair";
export {
  cachedParsePureColor,
  parseHex,
  rgbKey,
  parseAlpha,
  rgbToHex,
  textureTintFactors,
  tintToCss,
  shadePolygon,
  quantizeCssColor,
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
  safariCssProjectiveUnsupported,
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
  cssPoints,
  computeSurfaceNormal,
  isConvexPolygonPoints,
  signedArea2D,
  intersect2DLines,
  intersect2DLinesRaw,
  expandClipPoints,
  offsetConvexPolygonPoints,
  offsetConvexPolygonPointsByEdgeAmounts,
  offsetTrianglePoints,
  offsetStableTrianglePoints,
  stableBasisFromPlan,
  stableTriangleMatrixDecimals,
} from "./atlas/solidTriangle";
export {
  polygonContainsPoint,
  borderShapeBoundsFromPoints,
  borderShapeGeometryForPlan,
  simplifyCornerShapePoints,
  cornerShapePointSides,
  sharedCornerShapeSide,
  cornerShapeDiagonal,
  cornerShapeGeometryForPlan,
  cssBorderShapeForGeometry,
  cssBorderShapeForPlan,
  formatBorderShapeEntryMatrix,
  formatBorderShapeElementStyle,
  formatCornerShapeElementStyle,
} from "./atlas/borderShape";
export {
  computeSolidTriangleColorPlanFromNormal,
  computeSolidTriangleColorPlan,
  computeSolidTrianglePlan,
  computeSolidTrianglePlanFromCssPoints,
} from "./atlas/solidTrianglePlan";
export {
  resolveProjectiveQuadGuards,
  computeProjectiveQuadCoefficients,
  computeProjectiveQuadMatrix,
  dotVec,
  crossVec,
  isBasisOptimizable,
  getPolygonBasisInfo,
  compatibleSurface,
  compatibleBleedSurface,
  seamLightBrightness,
  basisAxisKey,
  makeLocalBasis,
  evaluateIslandAxis,
  chooseIslandXAxis,
  buildBasisHints,
  chooseLocalBasis,
  isFullRectBasis,
  computeUvAffine,
  computeUvSampleRect,
  projectTextureTriangle,
  computeTextureAtlasPlan,
  computeTextureAtlasPlanPublic,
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
  normalizeAtlasScale,
  atlasArea,
  autoAtlasScaleCap,
  autoAtlasScale,
  atlasBitmapMaxSide,
  atlasDecodedBytes,
  autoAtlasBudgetFactor,
  autoAtlasMaxDecodedBytes,
  atlasCanonicalSizeForTextureQuality,
  applyPackedAtlasCanonicalSize,
  applyPackedAtlasLeafSizing,
  resolveAtlasLeafBox,
  atlasCanonicalSizeForEntry,
  atlasPadding,
  packTextureAtlasPlans,
  packTextureAtlasPlansWithScaleCore,
} from "./atlas/packing";

// ── Render stats ─────────────────────────────────────────────────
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
