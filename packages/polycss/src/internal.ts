/**
 * @layoutit/polycss/internal — internal adapter plumbing for lockstep framework
 * packages (`@layoutit/polycss-react`, `@layoutit/polycss-vue`) and repo tools.
 *
 * Not part of the semver-stable public API surface; signatures may change in
 * lockstep with `@layoutit/polycss-react` and `@layoutit/polycss-vue`.
 */

export { createSelectionController } from "./api/controls/selectionEngine";
export type {
  SelectionController,
  SelectionControllerOptions,
} from "./api/controls/selectionEngine";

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

export { setInlineStyleProperty } from "./render/atlas/paintDefaults";
