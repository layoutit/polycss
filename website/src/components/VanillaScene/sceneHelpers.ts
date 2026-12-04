import type {
  PolyAmbientLight,
  PolyDirectionalLight,
  Polygon,
  Vec3 as ReactVec3,
} from "@layoutit/polycss-react";
import type {
  ParseResult,
  PolyMeshHandle as VanillaPolyMeshHandle,
  PolySceneHandle,
  Vec3,
} from "@layoutit/polycss";
import type { GizmoMode, SceneOptionsState } from "../types";

// Keep the visible ground just below the model floor so coplanar faces don't z-fight.
const GROUND_Z_OFFSET = -0.04;
const GALLERY_GROUND_COLOR = "#7d848e";
const GALLERY_GROUND_RADIUS_MULTIPLIER = 2.5;
const GALLERY_GROUND_MODEL_RADIUS_MULTIPLIER = 1.75;
const GALLERY_GROUND_MIN_RADIUS = 40;

export const GALLERY_SHADOW_LIFT = 0.01;
// Transitional compat: vanilla camera zoom is px-per-world-unit while shared
// workbench sceneOptions still carry unitless CSS-scale values.
export const LEGACY_ZOOM_COMPAT = 50;

export interface VanillaSceneTransientHandle {
  applySceneOptions(options: SceneOptionsState): void;
  applyLightOptions(options: SceneOptionsState, preview?: { shadow?: boolean }): void;
}

export type BakedSolidLightingPreviewSceneHandle = PolySceneHandle & {
  previewBakedSolidLighting?: (next: {
    directionalLight?: PolyDirectionalLight;
    ambientLight?: PolyAmbientLight;
    skipShadows?: boolean;
  }) => boolean;
  commitBakedSolidLighting?: () => boolean;
};

export interface VanillaSceneProps {
  polygons: Polygon[];
  interiorShellPolygons: Polygon[];
  parseResult?: ParseResult;
  options: SceneOptionsState;
  directionalLight: PolyDirectionalLight;
  ambientLight: PolyAmbientLight;
  showAxes: boolean;
  showLight: boolean;
  showGround: boolean;
  helperScale: number;
  helperTarget: Vec3;
  mergePolygonsForMesh: boolean;
  stableDomForMesh: boolean;
  animationKey?: string;
  animationDurationSeconds?: number;
  animationFrameFactory?: (timeSeconds: number) => Polygon[];
  onBuild?: (ms: number) => void;
  onCameraChange?: (camera: { rotX: number; rotY: number; zoom: number; target?: ReactVec3 }) => void;
  enableSelection?: boolean;
  meshId?: string;
  onSelectionChange?: (selectedIds: string[]) => void;
  gizmoMode?: GizmoMode;
  enableHover?: boolean;
  onHoverChange?: (id: string | null) => void;
  onMeshHandleChange?: (handle: VanillaPolyMeshHandle | null) => void;
  onTransientHandleChange?: (handle: VanillaSceneTransientHandle | null) => void;
  onSceneDomChange?: () => void;
}

export function lightHelperPosition(
  light: PolyDirectionalLight,
  target: Vec3,
  distance: number,
): Vec3 {
  const [dx, dy, dz] = light.direction;
  const len = Math.hypot(dx, dy, dz) || 1;
  return [
    target[0] + (dx / len) * distance,
    target[1] + (dy / len) * distance,
    target[2] + (dz / len) * distance,
  ];
}

export function bakedLightingSignature(
  directionalLight: PolyDirectionalLight,
  ambientLight: PolyAmbientLight,
): string {
  return [
    directionalLight.direction.map((value) => value.toFixed(4)).join(","),
    directionalLight.color ?? "",
    directionalLight.intensity ?? "",
    ambientLight.color ?? "",
    ambientLight.intensity ?? "",
  ].join("|");
}

export function fpvOptionsFromSceneOptions(options: SceneOptionsState) {
  return {
    enabled: options.interactive,
    lookEnabled: options.fpvLook,
    moveEnabled: options.fpvMove,
    jumpEnabled: options.fpvJump,
    crouchEnabled: options.fpvCrouch,
    moveSpeed: options.fpvMoveSpeed,
    jumpVelocity: options.fpvJumpVelocity,
    gravity: options.fpvGravity,
    eyeHeight: options.fpvEyeHeight,
    crouchHeight: options.fpvCrouchHeight,
    lookSensitivity: options.fpvLookSensitivity,
    invertY: options.fpvInvertY,
  };
}

export function buildGroundPolygon(
  polygons: Polygon[],
  groundColor?: string,
): Polygon | null {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const p of polygons) {
    for (const v of p.vertices) {
      if (v[0] < minX) minX = v[0]; if (v[0] > maxX) maxX = v[0];
      if (v[1] < minY) minY = v[1]; if (v[1] > maxY) maxY = v[1];
      if (v[2] < minZ) minZ = v[2]; if (v[2] > maxZ) maxZ = v[2];
    }
  }
  if (!Number.isFinite(minZ)) return null;
  const footprintSpan = Math.max(maxX - minX, maxY - minY, 1);
  const modelSpan = Math.max(footprintSpan, maxZ - minZ, 1);
  const pad = Math.max(
    footprintSpan * GALLERY_GROUND_RADIUS_MULTIPLIER,
    modelSpan * GALLERY_GROUND_MODEL_RADIUS_MULTIPLIER,
    GALLERY_GROUND_MIN_RADIUS,
  );
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const z = minZ + GROUND_Z_OFFSET;
  return {
    vertices: [
      [cx - pad, cy - pad, z],
      [cx + pad, cy - pad, z],
      [cx + pad, cy + pad, z],
      [cx - pad, cy + pad, z],
    ],
    color: groundColor || GALLERY_GROUND_COLOR,
  };
}
