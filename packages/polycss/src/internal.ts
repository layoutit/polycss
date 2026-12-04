/**
 * @layoutit/polycss/internal — internal adapter plumbing for lockstep framework
 * packages (`@layoutit/polycss-react`, `@layoutit/polycss-vue`).
 *
 * Not part of the semver-stable public API surface; React and Vue pin an exact
 * lockstep `@layoutit/polycss` version (`workspace:*`).
 */

export { createSelectionController } from "./api/controls/selectionEngine";

export {
  RING_MASK_INNER_RATIO,
  RING_MASK_OUTER_RATIO,
  attachDeclarativeGizmoFallback,
  buildTransformGizmoEntries,
  computeGizmoWrapperPositionCss,
  startDeclarativeArrowDrag,
  startDeclarativePlaneDrag,
  startDeclarativeRingDrag,
} from "./api/controls/gizmoEngine";
export type {
  DeclarativeGizmoDragState,
  GizmoArrowSpec,
  GizmoPlaneSpec,
  GizmoRingSpec,
  TransformGizmoCache,
} from "./api/controls/gizmoEngine";

export {
  buildPolyPointerEvent,
  createMeshElementRegistry,
} from "./api/meshHitTest";

export {
  adaptFallbackCamera,
  applyCameraTransformDirect,
  bindCameraStoreSync,
  createLiveRuntimeCamera,
  observeViewportHeight,
  writeCameraSnapshotAttrs,
} from "./api/cameraSnapshotAttrs";

export {
  clearOwnedDomNodes,
  mergeMeshLoadOptions,
  meshSyncTransformEqual,
  pickMeshSyncTransform,
  renderStandaloneMeshIntoWrapper,
  restoreVoxelMeshClass,
  serializeLoadMeshOptions,
} from "./api/standaloneMesh";
export type { MeshSyncTransform, MeshSyncTransformSource } from "./api/standaloneMesh";

export { shadowOptionKey } from "./api/scene/equality";

export {
  buildDirectMaterialLeafDescriptor,
  buildFallbackLeafDescriptor,
  buildPolyWrapperTransform,
  isAxisAlignedRectUVs,
  readElementDataAttrs,
  readElementStyleRecord,
  syncLeafBorderShapeStyle,
} from "./render/polyLeafDescriptor";
