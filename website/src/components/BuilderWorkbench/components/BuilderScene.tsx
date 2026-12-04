import {
  BASE_TILE,
  PolyAxesHelper,
  PolyDirectionalLightHelper,
  PolyFirstPersonControls,
  PolyMapControls,
  PolyMesh,
  PolyOrbitControls,
  PolyOrthographicCamera,
  PolyPerspectiveCamera,
  PolyScene,
  PolySelect,
  PolyTransformControls,
} from "@layoutit/polycss-react";
import type {
  PolyAmbientLight,
  PolyDirectionalLight,
  PolyFirstPersonControlsHandle,
  PolyMeshHandle,
  PolyTransformControlsObjectChangeEvent,
  Polygon,
  Vec3,
} from "@layoutit/polycss-react";
import { useMemo, type RefObject } from "react";
import { meshResolutionShowsMesh, type SceneOptionsState } from "../../types";
import { FPV_PERSPECTIVE } from "../../fpv";
import { BUILDER_GROUND_SPAN, BUILDER_MAX_CAMERA_ROT_X } from "../defaults";
import { buildSolidWireframePolygons } from "../geometry/ghost";
import { meshBbox } from "../geometry/meshBbox";
import type { BuilderPlacementTarget, BuilderToolMode, PlacedItem } from "../types";
import { BuilderCameraDragControls } from "./BuilderCameraDragControls";
import { BuilderSelectedMeshInteractionControls } from "./scene/BuilderSelectedMeshInteractionControls";
import { BuilderViewportToolControls } from "./scene/BuilderViewportToolControls";
import { GROUND_FILL_COLORS, LEGACY_ZOOM_COMPAT } from "./scene/constants";
import { placementSurfaceForItem, type PlacementSurface } from "./scene/placementSurface";

export interface BuilderSceneProps {
  sceneOptions: SceneOptionsState;
  updateScene: (partial: Partial<SceneOptionsState>) => void;
  directionalLight: PolyDirectionalLight;
  ambientLight: PolyAmbientLight;
  /** One polygon per visible grid line, terrain-aware when raised. */
  gridPolygons: Polygon[];
  ghostPolygons: Polygon[];
  placementDraft: boolean;
  renderItems: Array<PlacedItem & { rawPolygons: Polygon[] }>;
  renderedPolygonsById: Map<string, Polygon[]>;
  interiorShellPolygonsById: Map<string, Polygon[]>;
  selectedId: string | null;
  gizmoDragging: boolean;
  meshHandlesRef: RefObject<Map<string, PolyMeshHandle>>;
  getMeshRefCallback: (id: string) => (h: PolyMeshHandle | null) => void;
  fpvControlsRef: RefObject<PolyFirstPersonControlsHandle | null>;
  onSelectionChange: (handles: PolyMeshHandle[]) => void;
  onGizmoDraggingChanged: (dragging: boolean) => void;
  onGizmoObjectChange: (event: PolyTransformControlsObjectChangeEvent) => void;
  onSelectedMeshDrag: (id: string, worldX: number, worldY: number) => void;
  onStepSelectedElevation: (direction: 1 | -1) => void;
  builderTool: BuilderToolMode;
  onAddShapeAt: (target: BuilderPlacementTarget) => void;
  onRemoveItem: (id: string) => void;
  selected: PlacedItem | null;
}

export function BuilderScene({
  sceneOptions,
  updateScene,
  directionalLight,
  ambientLight,
  gridPolygons,
  ghostPolygons,
  placementDraft,
  renderItems,
  renderedPolygonsById,
  interiorShellPolygonsById,
  selectedId,
  gizmoDragging,
  meshHandlesRef,
  getMeshRefCallback,
  fpvControlsRef,
  onSelectionChange,
  onGizmoDraggingChanged,
  onGizmoObjectChange,
  onSelectedMeshDrag,
  onStepSelectedElevation,
  builderTool,
  onAddShapeAt,
  onRemoveItem,
  selected,
}: BuilderSceneProps) {
  const perspective = sceneOptions.dragMode === "fpv" ? FPV_PERSPECTIVE : sceneOptions.perspective;
  const Cam = perspective === false ? PolyOrthographicCamera : PolyPerspectiveCamera;
  const sceneKey = sceneOptions.meshResolution;
  const cameraZoom = sceneOptions.zoom * LEGACY_ZOOM_COMPAT;
  const camProps = perspective === false
    ? { zoom: cameraZoom, rotX: sceneOptions.rotX, rotY: sceneOptions.rotY, target: sceneOptions.target }
    : {
      zoom: cameraZoom,
      rotX: sceneOptions.rotX,
      rotY: sceneOptions.rotY,
      target: sceneOptions.target,
      ...(typeof perspective === "number" ? { perspective } : {}),
    };
  const handleCameraChange = (cam: { rotX: number; rotY: number; zoom: number; target?: Vec3 }) => updateScene({
    rotX: cam.rotX,
    rotY: cam.rotY,
    zoom: cam.zoom / LEGACY_ZOOM_COMPAT,
    ...(cam.target ? { target: cam.target } : {}),
  });
  const selectedWireframePolygons = useMemo<Polygon[]>(() => {
    if (!selected?.rawPolygons) return [];
    const polygons = renderedPolygonsById.get(selected.id) ?? selected.rawPolygons;
    const bbox = meshBbox(polygons);
    const fitScale = Math.max(selected.fitScale, 0.0001);
    const combinedScale = Math.max(selected.fitScale * selected.scale, 0.0001);
    const cellSize = sceneOptions.gridResolution > 0 ? sceneOptions.gridResolution : 10;
    const edgeHalf = 0.07 / combinedScale;
    return buildSolidWireframePolygons({
      worldX: bbox.midX,
      worldY: bbox.midY,
      hx: cellSize / (2 * fitScale),
      hy: cellSize / (2 * fitScale),
      height: cellSize / fitScale,
      baseZ: bbox.minZ,
    }, "#00d9ff", edgeHalf);
  }, [renderedPolygonsById, sceneOptions.gridResolution, selected]);
  const placementSurfaceById = useMemo(() => {
    const surfaces = new Map<string, PlacementSurface>();
    for (const item of renderItems) {
      surfaces.set(
        item.id,
        placementSurfaceForItem(item, renderedPolygonsById.get(item.id) ?? item.rawPolygons),
      );
    }
    return surfaces;
  }, [renderItems, renderedPolygonsById]);
  const groundFillPolygons = useMemo<Polygon[]>(() => {
    const half = BUILDER_GROUND_SPAN / 2;
    const [cx, cy] = sceneOptions.target;
    return [{
      vertices: [
        [cx - half, cy - half, -0.03],
        [cx + half, cy - half, -0.03],
        [cx + half, cy + half, -0.03],
        [cx - half, cy + half, -0.03],
      ],
      color: GROUND_FILL_COLORS[sceneOptions.gridTone],
    }];
  }, [sceneOptions.gridTone, sceneOptions.target]);

  return (
    <Cam key={sceneKey} {...camProps}>
      <BuilderSelectedMeshInteractionControls
        selected={selected}
        sceneOptions={sceneOptions}
        enabled={builderTool === "move"}
        onSelectedMeshDrag={onSelectedMeshDrag}
        onDraggingChanged={onGizmoDraggingChanged}
        onStepSelectedElevation={onStepSelectedElevation}
      />
      <BuilderViewportToolControls
        tool={builderTool}
        sceneOptions={sceneOptions}
        placementSurfaceById={placementSurfaceById}
        onAddShapeAt={onAddShapeAt}
        onRemoveItem={onRemoveItem}
        onDraggingChanged={onGizmoDraggingChanged}
      />
      {sceneOptions.dragMode === "pan" ? (
        <>
          <PolyMapControls
            drag={false}
            wheel={sceneOptions.interactive && !gizmoDragging}
            animate={sceneOptions.animate ? { speed: 0.35, axis: "y", pauseOnInteraction: true } : false}
            onInteractionEnd={handleCameraChange}
          />
          <BuilderCameraDragControls
            mode="pan"
            enabled={sceneOptions.interactive && !gizmoDragging}
            maxRotX={BUILDER_MAX_CAMERA_ROT_X}
            onInteractionEnd={handleCameraChange}
          />
        </>
      ) : sceneOptions.dragMode === "fpv" ? (
        <PolyFirstPersonControls
          ref={fpvControlsRef}
          lookEnabled={sceneOptions.fpvLook}
          moveEnabled={sceneOptions.fpvMove}
          jumpEnabled={sceneOptions.fpvJump}
          crouchEnabled={sceneOptions.fpvCrouch}
          moveSpeed={sceneOptions.fpvMoveSpeed}
          jumpVelocity={sceneOptions.fpvJumpVelocity}
          gravity={sceneOptions.fpvGravity}
          eyeHeight={sceneOptions.fpvEyeHeight}
          crouchHeight={sceneOptions.fpvCrouchHeight}
          lookSensitivity={sceneOptions.fpvLookSensitivity}
          invertY={sceneOptions.fpvInvertY}
        />
      ) : (
        <>
          <PolyOrbitControls
            drag={false}
            wheel={sceneOptions.interactive && !gizmoDragging}
            animate={sceneOptions.animate ? { speed: 0.35, axis: "y", pauseOnInteraction: true } : false}
            onInteractionEnd={handleCameraChange}
          />
          <BuilderCameraDragControls
            mode="orbit"
            enabled={sceneOptions.interactive && !gizmoDragging}
            maxRotX={BUILDER_MAX_CAMERA_ROT_X}
            onInteractionEnd={handleCameraChange}
          />
        </>
      )}
      <PolyScene
        polygons={[]}
        autoCenter={sceneOptions.autoCenter}
        directionalLight={directionalLight}
        ambientLight={ambientLight}
        textureLighting={sceneOptions.textureLighting}
        textureQuality={sceneOptions.textureQuality}
        strategies={{ disable: sceneOptions.disableStrategies }}
        shadow={{ maxExtend: sceneOptions.shadowMaxExtend, parametric: sceneOptions.shadowParametric, definition: sceneOptions.shadowDefinition, style: sceneOptions.shadowStyle, opacity: sceneOptions.shadowOpacity }}
      >
        {sceneOptions.showGround && (
          <>
            <PolyMesh polygons={groundFillPolygons} className="builder-ground-fill" />
            <PolyMesh polygons={gridPolygons} />
          </>
        )}
        {sceneOptions.showAxes && <PolyAxesHelper size={3} />}
        {sceneOptions.showLight && (
          <PolyDirectionalLightHelper
            light={directionalLight}
            target={[0, 0, 0]}
            distance={10}
            size={0.6}
          />
        )}
        {/* Placement-mode ghost wireframe — bbox edges of the
            preset, positioned with its bottom face touching the
            floor at the cursor's projected ground point. Pointer
            events that drive the cursor + commit live on the
            viewport DOM — no catcher mesh. */}
        {placementDraft && (
          <PolyMesh
            polygons={ghostPolygons}
            className="builder-ghost"
          />
        )}
        <PolySelect onChange={onSelectionChange} clearOnMiss={true}>
          {renderItems.map((it) => {
            const shell = interiorShellPolygonsById.get(it.id) ?? [];
            return (
              <PolyMesh
                key={it.id}
                ref={getMeshRefCallback(it.id)}
                id={it.id}
                polygons={renderedPolygonsById.get(it.id) ?? it.rawPolygons}
                position={it.position}
                rotation={it.rotation}
                scale={it.fitScale * it.scale}
                castShadow={sceneOptions.castShadow}
                style={{ cursor: "pointer" }}
                className={[
                  "builder-placed",
                  it.id === selectedId ? "is-selected" : "",
                  !meshResolutionShowsMesh(sceneOptions.meshResolution) ? "is-mesh-hidden" : "",
                ].filter(Boolean).join(" ")}
              >
                {shell.length > 0 ? (
                  <PolyMesh polygons={shell} className="dn-interior-shell-mesh" />
                ) : null}
                {it.id === selectedId && selectedWireframePolygons.length > 0 ? (
                  <PolyMesh id={it.id} polygons={selectedWireframePolygons} className="builder-selection-wireframe" />
                ) : null}
              </PolyMesh>
            );
          })}
        </PolySelect>
        {selected && builderTool === "move" && (
          <PolyTransformControls
            object={meshHandlesRef.current.get(selected.id) ?? null}
            mode="translate"
            size={selected.fitScale * selected.scale}
            showX={false}
            showY={false}
            showZ={true}
            translationSnap={sceneOptions.snapToGrid ? sceneOptions.gridResolution * BASE_TILE : null}
            onObjectChange={onGizmoObjectChange}
            onDraggingChanged={onGizmoDraggingChanged}
          />
        )}
      </PolyScene>
    </Cam>
  );
}
