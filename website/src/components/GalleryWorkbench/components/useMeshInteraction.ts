import { useEffect, useRef, useState } from "react";
import type {
  PolyMeshHandle as ReactPolyMeshHandle,
  Vec3 as ReactVec3,
} from "@layoutit/polycss-react";
import type { PolyMeshHandle as VanillaPolyMeshHandle } from "@layoutit/polycss";
import type { VanillaSceneTransientHandle } from "../../VanillaScene";
import type { GizmoMode } from "../../types";

export function useMeshInteraction(loadedLabel: string | undefined) {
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
  // Vanilla selection state — kept separate from React's
  // `selectedMeshes` because vanilla MeshHandles aren't comparable to
  // React PolyMeshHandles. Stored as IDs since that's what both paths
  // can agree on for the toolbar display.
  const [, setVanillaSelectedIds] = useState<string[]>([]);

  // Drop selection + reset gizmo position when the model changes. The
  // PolyMesh wrapper persists across model swaps, so without this the
  // user would inherit the previous model's drag offset.
  useEffect(() => {
    setSelectedMeshes([]);
    setVanillaSelectedIds([]);
    setMeshPosition([0, 0, 0]);
    setMeshRotation([0, 0, 0]);
  }, [loadedLabel]);

  return {
    meshRef,
    meshPosition,
    setMeshPosition,
    meshRotation,
    setMeshRotation,
    gizmoMode,
    setGizmoMode,
    selectedMeshes,
    setSelectedMeshes,
    gizmoDragging,
    setGizmoDragging,
    hoveredMeshId,
    setHoveredMeshId,
    activeMeshHandleRef,
    transientSceneHandleRef,
    setVanillaSelectedIds,
  };
}

export type GalleryMeshInteraction = ReturnType<typeof useMeshInteraction>;
