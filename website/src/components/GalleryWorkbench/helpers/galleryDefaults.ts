import type { Polygon } from "@layoutit/polycss-react";
import { parsePureColor } from "@layoutit/polycss";
import type { ObjParseOptions, GltfParseOptions, VoxParseOptions, StlParseOptions } from "@layoutit/polycss";
import type { SceneOptionsState } from "../../types";
import type { PresetModel, ParserOptionsState } from "../types";
import {
  PRESETS,
  galleryBucketForPreset,
  stripParenthesizedText,
} from "../presets";
import {
  applyDebugMatrixPrecision,
  applyDebugBorderShapePrecision,
  applyDebugTriangleBrushPrecision,
  applyDebugSolidColorHex,
  applyDebugInlineStyleOrder,
  applyDebugInlineStyleMinify,
} from "./debugPrecision";
import { routeInitialPresetId } from "../hooks";

export function presetPickerItem(preset: PresetModel, local = false) {
  const label = local ? `Dropped: ${stripParenthesizedText(preset.label)}` : stripParenthesizedText(preset.label);
  const category = galleryBucketForPreset(preset);
  return {
    id: preset.id,
    label,
    category,
    searchText: [
      label,
      preset.label,
      category,
      preset.category,
      preset.kind,
      preset.attribution?.creator,
      preset.attribution?.license,
    ].filter(Boolean).join(" ").toLowerCase(),
  };
}

export const PRESET_PICKER_ITEMS = PRESETS.map((preset) => presetPickerItem(preset));
export const ALL_PRESET_IDS = PRESETS.map((p) => p.id);

export const DEFAULT_SCENE: SceneOptionsState = {
  renderer: "vanilla",
  animationPaused: false,
  animationTimeScale: 1,
  autoCenter: true,
  interactive: true,
  animate: false,
  showAxes: false,
  selection: false,
  hoverEffects: false,
  showLight: false,
  zoom: PRESETS[0].zoom ?? 0.35,
  rotX: PRESETS[0].rotX ?? 65,
  rotY: PRESETS[0].rotY ?? 45,
  perspective: undefined,
  lightAzimuth: 40,
  lightElevation: 45,
  lightIntensity: 4.5,
  lightColor: "#ffffff",
  ambientIntensity: 0.55,
  ambientColor: "#ffffff",
  textureLighting: "baked",
  textureQuality: "auto",
  solidMaterials: false,
  matrixPrecision: "exact",
  borderShapePrecision: "exact",
  meshResolution: "lossy",
  interiorFill: false,
  outlinePolygons: false,
  dragMode: "orbit",
  target: [0, 0, 0],
  disableStrategies: [],
  castShadow: false,
  selfShadow: false,
  shadowMaxExtend: 2000,
  shadowParametric: true,
  shadowDefinition: 35,
  shadowStyle: "vector",
  shadowFollowAnimation: true,
  shadowOpacity: 0.25,
  showGround: false,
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
  gridResolution: 5,
  gridTone: "gray",
};

const DEFAULT_PARSER: ParserOptionsState = {
  targetSize: 60,
  defaultColor: "#8b95a1",
};

const RESPONSIVE_SHADOW_EXTEND_BASE = 3200;
const RESPONSIVE_SHADOW_EXTEND_MIN = 2000;
const RESPONSIVE_SHADOW_PREVIEW_EXTEND_BASE = 1800;
const RESPONSIVE_SHADOW_PREVIEW_EXTEND_MIN = 800;

function responsiveCappedShadowMaxExtend(
  value: number,
  viewportScale: number,
  base: number,
  min: number,
): number {
  if (viewportScale >= 0.995) return value;
  const cap = Math.max(min, Math.round(base * viewportScale));
  return Math.min(value, cap);
}

export function responsiveShadowMaxExtend(value: number, viewportScale: number): number {
  return responsiveCappedShadowMaxExtend(
    value,
    viewportScale,
    RESPONSIVE_SHADOW_EXTEND_BASE,
    RESPONSIVE_SHADOW_EXTEND_MIN,
  );
}

export function responsiveShadowPreviewMaxExtend(value: number, viewportScale: number): number {
  return responsiveCappedShadowMaxExtend(
    value,
    viewportScale,
    RESPONSIVE_SHADOW_PREVIEW_EXTEND_BASE,
    RESPONSIVE_SHADOW_PREVIEW_EXTEND_MIN,
  );
}

export function applyGalleryDebugDom(root: HTMLElement, options: SceneOptionsState): void {
  applyDebugMatrixPrecision(root, options.matrixPrecision);
  applyDebugBorderShapePrecision(root, options.borderShapePrecision);
  applyDebugTriangleBrushPrecision(root);
  applyDebugSolidColorHex(root);
  applyDebugInlineStyleOrder(root);
  applyDebugInlineStyleMinify(root);
}

export function parserDefaultsFor(model: PresetModel): Partial<ParserOptionsState> {
  const options = model.options as (ObjParseOptions & GltfParseOptions & VoxParseOptions & StlParseOptions) | undefined;
  return {
    ...(typeof options?.targetSize === "number" ? { targetSize: options.targetSize } : {}),
    ...(typeof options?.defaultColor === "string" ? { defaultColor: options.defaultColor } : {}),
  };
}

export function randomPreset(): PresetModel {
  return PRESETS[Math.floor(Math.random() * PRESETS.length)] ?? PRESETS[0];
}

export function sceneDefaultsFor(model: PresetModel): SceneOptionsState {
  return {
    ...DEFAULT_SCENE,
    zoom: model.zoom ?? DEFAULT_SCENE.zoom,
    rotX: model.rotX ?? DEFAULT_SCENE.rotX,
    rotY: model.rotY ?? DEFAULT_SCENE.rotY,
  };
}

export function sceneDefaultsForPresetId(id: string): SceneOptionsState {
  return sceneDefaultsFor(PRESETS.find((preset) => preset.id === id) ?? PRESETS[0]);
}

export function parserStateFor(model: PresetModel): ParserOptionsState {
  return {
    ...DEFAULT_PARSER,
    ...parserDefaultsFor(model),
  };
}

export function resolveInitialPreset(): PresetModel {
  const id = routeInitialPresetId(ALL_PRESET_IDS);
  return (id ? PRESETS.find((p) => p.id === id) : null) ?? randomPreset();
}

export function polygonHasTexturePaint(polygon: Polygon): boolean {
  return Boolean(polygon.texture || polygon.material?.texture || polygon.textureTriangles?.length);
}

export function polygonHasTextureData(polygon: Polygon): boolean {
  return Boolean(polygonHasTexturePaint(polygon) || polygon.uvs?.length);
}

export function withSolidMaterials(polygons: Polygon[], fallbackColor: string): Polygon[] {
  return polygons.map((polygon) => {
    if (!polygonHasTextureData(polygon)) return polygon;
    return {
      ...polygon,
      texture: undefined,
      material: undefined,
      uvs: undefined,
      textureTriangles: undefined,
      color: polygon.color ?? fallbackColor,
    };
  });
}

interface InspectorColorSortKey {
  bucket: number;
  hue: number;
  saturation: number;
  value: number;
  label: string;
}

function inspectorColorSortKey(color: string): InspectorColorSortKey {
  const parsed = parsePureColor(color);
  if (!parsed) return { bucket: 2, hue: 0, saturation: 0, value: 0, label: color };
  const [r, g, b] = parsed.rgb.map((channel) => Math.max(0, Math.min(255, channel)) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const saturation = max === 0 ? 0 : delta / max;
  let hue = 0;
  if (delta !== 0) {
    if (max === r) hue = 60 * (((g - b) / delta) % 6);
    else if (max === g) hue = 60 * ((b - r) / delta + 2);
    else hue = 60 * ((r - g) / delta + 4);
  }
  if (hue < 0) hue += 360;
  const neutral = saturation < 0.08;
  return {
    bucket: neutral ? 0 : 1,
    hue: neutral ? 0 : hue,
    saturation: neutral ? 0 : saturation,
    value: max,
    label: color,
  };
}

export function compareInspectorColors(a: string, b: string): number {
  const ak = inspectorColorSortKey(a);
  const bk = inspectorColorSortKey(b);
  return (
    ak.bucket - bk.bucket ||
    ak.hue - bk.hue ||
    bk.saturation - ak.saturation ||
    ak.value - bk.value ||
    ak.label.localeCompare(bk.label)
  );
}
