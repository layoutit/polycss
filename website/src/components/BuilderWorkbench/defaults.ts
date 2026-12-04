import type { SceneOptionsState } from "../types";

export const NORMALIZED_MAX_DIM = 10;
export const PARSER_DEFAULTS = { targetSize: NORMALIZED_MAX_DIM, defaultColor: "#8b95a1" };
export const GRID_STEP = 10;
export const BUILDER_GROUND_SPAN = 1600;
export const BUILDER_MAX_CAMERA_ROT_X = 80;
export const BUILDER_DEFAULT_GRID_RESOLUTION = 10;

// Builder starts with the same scene defaults as the gallery's chicken preset
// so the camera / lighting / strategies feel familiar to anyone coming from
// /gallery. The fields the builder doesn't currently use (selection/
// animation/etc.) still have to be present because the Dock reads them.
export const DEFAULT_SCENE: SceneOptionsState = {
  renderer: "react",
  animationPaused: false,
  animationTimeScale: 1,
  autoCenter: true,
  interactive: true,
  animate: false,
  showAxes: false,
  // Selection is always on in the builder — picking a placed mesh is core
  // to its workflow. The Interaction folder is hidden in this surface so
  // there's no toggle to flip this off.
  selection: true,
  hoverEffects: false,
  showLight: false,
  zoom: 0.3,
  rotX: 65,
  rotY: 45,
  perspective: undefined,
  lightAzimuth: 50,
  lightElevation: 45,
  lightIntensity: 1,
  lightColor: "#ffffff",
  ambientIntensity: 0.4,
  ambientColor: "#ffffff",
  textureLighting: "dynamic",
  textureQuality: "auto",
  solidMaterials: false,
  matrixPrecision: "exact",
  borderShapePrecision: "exact",
  meshResolution: "lossy",
  interiorFill: true,
  outlinePolygons: false,
  dragMode: "orbit",
  target: [0, 0, 0],
  disableStrategies: [],
  castShadow: true,
  selfShadow: false,
  shadowMaxExtend: 600,
  shadowParametric: false,
  shadowDefinition: 16,
  shadowStyle: "vector",
  shadowFollowAnimation: false,
  shadowOpacity: 0.25,
  showGround: true,
  groundColor: "#7d848e",
  fpvLook: true,
  fpvMove: true,
  fpvJump: true,
  fpvCrouch: true,
  fpvMoveSpeed: 30,
  fpvJumpVelocity: 25,
  fpvGravity: 60,
  fpvEyeHeight: 6,
  fpvCrouchHeight: 3,
  fpvLookSensitivity: 0.15,
  fpvInvertY: false,
  fpvRenderDistance: 40,
  snapToGrid: true,
  gridResolution: BUILDER_DEFAULT_GRID_RESOLUTION,
  gridTone: "dark",
};
