import type { SceneOptionsState } from "../../types";
import {
  COMPACT_NUMBER_SCALE,
  STRATEGY_ORDER,
  type SceneTarget,
  type SerializedGallerySceneOptions,
} from "./routeCodecTypes";

export function round(value: number): number {
  return Number(value.toFixed(4));
}

export function roundVec3(value: SceneTarget): SceneTarget {
  return [round(value[0]), round(value[1]), round(value[2])];
}

function sameNumber(a: number, b: number): boolean {
  return round(a) === round(b);
}

function sameVec3(a: SceneTarget, b: SceneTarget): boolean {
  return sameNumber(a[0], b[0]) && sameNumber(a[1], b[1]) && sameNumber(a[2], b[2]);
}

function samePerspective(
  a: SceneOptionsState["perspective"],
  b: SceneOptionsState["perspective"],
): boolean {
  if (a === false || b === false) return a === b;
  if (typeof a === "number" || typeof b === "number") {
    return typeof a === "number" && typeof b === "number" && sameNumber(a, b);
  }
  return a === b;
}

function sameTextureQuality(
  a: SceneOptionsState["textureQuality"],
  b: SceneOptionsState["textureQuality"],
): boolean {
  if (typeof a === "number" || typeof b === "number") {
    return typeof a === "number" && typeof b === "number" && sameNumber(a, b);
  }
  return a === b;
}

function addBoolean<K extends keyof SerializedGallerySceneOptions>(
  out: SerializedGallerySceneOptions,
  key: K,
  value: boolean,
  defaultValue: boolean,
): void {
  if (value !== defaultValue) out[key] = value as SerializedGallerySceneOptions[K];
}

function addNumber<K extends keyof SerializedGallerySceneOptions>(
  out: SerializedGallerySceneOptions,
  key: K,
  value: number,
  defaultValue: number,
): void {
  if (!sameNumber(value, defaultValue)) out[key] = round(value) as SerializedGallerySceneOptions[K];
}

function addString<
  K extends keyof SerializedGallerySceneOptions,
  T extends string & NonNullable<SerializedGallerySceneOptions[K]>,
>(
  out: SerializedGallerySceneOptions,
  key: K,
  value: T,
  defaultValue: T,
): void {
  if (value !== defaultValue) out[key] = value as SerializedGallerySceneOptions[K];
}

function strategiesPayload(strategies: SceneOptionsState["disableStrategies"]): string {
  return STRATEGY_ORDER.filter((strategy) => strategies.includes(strategy)).join("");
}

export function sceneOptionsPayload(
  options: SceneOptionsState,
  defaults: SceneOptionsState,
): SerializedGallerySceneOptions | undefined {
  const out: SerializedGallerySceneOptions = {};
  addString(out, "r", options.renderer, defaults.renderer);
  addBoolean(out, "ap", options.animationPaused, defaults.animationPaused);
  addNumber(out, "ats", options.animationTimeScale, defaults.animationTimeScale);
  addBoolean(out, "c", options.autoCenter, defaults.autoCenter);
  addBoolean(out, "i", options.interactive, defaults.interactive);
  addBoolean(out, "ar", options.animate, defaults.animate);
  addBoolean(out, "axes", options.showAxes, defaults.showAxes);
  addBoolean(out, "sel", options.selection, defaults.selection);
  addBoolean(out, "hov", options.hoverEffects, defaults.hoverEffects);
  addBoolean(out, "helper", options.showLight, defaults.showLight);
  addNumber(out, "z", options.zoom, defaults.zoom);
  addNumber(out, "rx", options.rotX, defaults.rotX);
  addNumber(out, "ry", options.rotY, defaults.rotY);
  if (!samePerspective(options.perspective, defaults.perspective)) {
    if (options.perspective === false) out.p = false;
    else if (typeof options.perspective === "number") out.p = round(options.perspective);
  }
  addNumber(out, "az", options.lightAzimuth, defaults.lightAzimuth);
  addNumber(out, "el", options.lightElevation, defaults.lightElevation);
  addNumber(out, "key", options.lightIntensity, defaults.lightIntensity);
  addString(out, "kc", options.lightColor, defaults.lightColor);
  addNumber(out, "amb", options.ambientIntensity, defaults.ambientIntensity);
  addString(out, "amc", options.ambientColor, defaults.ambientColor);
  addString(out, "tl", options.textureLighting, defaults.textureLighting);
  if (!sameTextureQuality(options.textureQuality, defaults.textureQuality)) {
    out.tq = typeof options.textureQuality === "number" ? round(options.textureQuality) : options.textureQuality;
  }
  addBoolean(out, "solid", options.solidMaterials, defaults.solidMaterials);
  addString(out, "mp", options.matrixPrecision, defaults.matrixPrecision);
  addString(out, "bp", options.borderShapePrecision, defaults.borderShapePrecision);
  addString(out, "mr", options.meshResolution, defaults.meshResolution);
  addBoolean(out, "fill", options.interiorFill, defaults.interiorFill);
  addBoolean(out, "outline", options.outlinePolygons, defaults.outlinePolygons);
  addString(out, "drag", options.dragMode, defaults.dragMode);
  if (!sameVec3(options.target, defaults.target)) out.t = roundVec3(options.target);
  const currentStrategies = strategiesPayload(options.disableStrategies);
  if (currentStrategies !== strategiesPayload(defaults.disableStrategies)) out.ds = currentStrategies;
  addBoolean(out, "shadow", options.castShadow, defaults.castShadow);
  addBoolean(out, "self", options.selfShadow, defaults.selfShadow);
  addNumber(out, "reach", options.shadowMaxExtend, defaults.shadowMaxExtend);
  addBoolean(out, "sp", options.shadowParametric, defaults.shadowParametric);
  addNumber(out, "sd", options.shadowDefinition, defaults.shadowDefinition);
  addString(out, "sst", options.shadowStyle, defaults.shadowStyle);
  addBoolean(out, "sfa", options.shadowFollowAnimation, defaults.shadowFollowAnimation);
  addNumber(out, "so", options.shadowOpacity, defaults.shadowOpacity);
  addBoolean(out, "ground", options.showGround, defaults.showGround);
  addString(out, "gc", options.groundColor, defaults.groundColor);
  addBoolean(out, "fl", options.fpvLook, defaults.fpvLook);
  addBoolean(out, "fm", options.fpvMove, defaults.fpvMove);
  addBoolean(out, "fj", options.fpvJump, defaults.fpvJump);
  addBoolean(out, "fc", options.fpvCrouch, defaults.fpvCrouch);
  addNumber(out, "fms", options.fpvMoveSpeed, defaults.fpvMoveSpeed);
  addNumber(out, "fjv", options.fpvJumpVelocity, defaults.fpvJumpVelocity);
  addNumber(out, "fg", options.fpvGravity, defaults.fpvGravity);
  addNumber(out, "feh", options.fpvEyeHeight, defaults.fpvEyeHeight);
  addNumber(out, "fch", options.fpvCrouchHeight, defaults.fpvCrouchHeight);
  addNumber(out, "fls", options.fpvLookSensitivity, defaults.fpvLookSensitivity);
  addBoolean(out, "fiy", options.fpvInvertY, defaults.fpvInvertY);
  addNumber(out, "frd", options.fpvRenderDistance, defaults.fpvRenderDistance);
  return Object.keys(out).length > 0 ? out : undefined;
}

export function encodeCompactNumber(value: number): string {
  return Math.round(round(value) * COMPACT_NUMBER_SCALE).toString(36);
}

export function decodeCompactNumber(value: string): number | undefined {
  if (!/^-?[0-9a-z]+$/i.test(value)) return undefined;
  const sign = value.startsWith("-") ? -1 : 1;
  const digits = sign === -1 ? value.slice(1) : value;
  const parsed = Number.parseInt(digits, 36);
  if (!Number.isFinite(parsed)) return undefined;
  return round((sign * parsed) / COMPACT_NUMBER_SCALE);
}

export function encodePackedNumber(value: number): string {
  const encoded = encodeCompactNumber(value);
  return `${encoded.length.toString(36)}${encoded}`;
}

export function encodeCompactColor(value: string): string | undefined {
  const hex = value.replace(/^#/, "").toLowerCase();
  if (!/^[0-9a-f]{6}$/.test(hex)) return undefined;
  return Number.parseInt(hex, 16).toString(36).padStart(5, "0");
}

export function decodeCompactColor(value: string): string | undefined {
  if (!/^[0-9a-z]{5}$/i.test(value)) return undefined;
  const parsed = Number.parseInt(value, 36);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 0xffffff) return undefined;
  return `#${parsed.toString(16).padStart(6, "0")}`;
}

export function readPackedNumber(value: string, index: number): { value: number; next: number } | undefined {
  const length = Number.parseInt(value[index] ?? "", 36);
  if (!Number.isFinite(length) || length <= 0) return undefined;
  const start = index + 1;
  const end = start + length;
  if (end > value.length) return undefined;
  const decoded = decodeCompactNumber(value.slice(start, end));
  return decoded === undefined ? undefined : { value: decoded, next: end };
}

export function encodeEnum<T extends string>(value: T, values: Record<T, string>): string {
  return values[value];
}

export function decodeEnum<T extends string>(value: string, values: Record<T, string>): T | undefined {
  for (const [decoded, encoded] of Object.entries(values)) {
    if (encoded === value) return decoded as T;
  }
  return undefined;
}

export function strategiesMask(strategies: string): string {
  let mask = 0;
  if (strategies.includes("b")) mask |= 1;
  if (strategies.includes("i")) mask |= 2;
  if (strategies.includes("u")) mask |= 4;
  return mask.toString(36);
}

export function strategiesFromMask(value: string): string | undefined {
  if (!/^[0-7]$/.test(value)) return undefined;
  const mask = Number.parseInt(value, 36);
  return STRATEGY_ORDER.filter((strategy, index) => (mask & (1 << index)) !== 0).join("");
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function decodeJson(value: string): unknown {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(value)));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

function isRenderer(value: unknown): value is SceneOptionsState["renderer"] {
  return value === "react" || value === "vanilla";
}

function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
}

function isTextureLighting(value: unknown): value is SceneOptionsState["textureLighting"] {
  return value === "baked" || value === "dynamic";
}

function isTextureQuality(value: unknown): value is SceneOptionsState["textureQuality"] {
  return value === "auto" || (isFiniteNumber(value) && value >= 0.1 && value <= 1);
}

function isMatrixPrecision(value: unknown): value is SceneOptionsState["matrixPrecision"] {
  return value === "exact" || value === "2" || value === "3" || value === "4" || value === "5" || value === "6";
}

function isBorderShapePrecision(value: unknown): value is SceneOptionsState["borderShapePrecision"] {
  return isMatrixPrecision(value);
}

function isMeshResolution(value: unknown): value is SceneOptionsState["meshResolution"] {
  return value === "lossless" || value === "lossy" || value === "disabled";
}

function isDragMode(value: unknown): value is SceneOptionsState["dragMode"] {
  return value === "orbit" || value === "pan" || value === "fpv";
}

function isShadowStyle(value: unknown): value is SceneOptionsState["shadowStyle"] {
  return value === "vector" || value === "pixel";
}

export function isVec3(value: unknown): value is SceneTarget {
  return Array.isArray(value) &&
    value.length === 3 &&
    value.every((entry) => typeof entry === "number" && Number.isFinite(entry));
}

function routeStrategies(value: unknown): SceneOptionsState["disableStrategies"] | undefined {
  if (typeof value !== "string") return undefined;
  const strategies = STRATEGY_ORDER.filter((strategy) => value.includes(strategy));
  return strategies.length > 0 ? [...strategies] : [];
}

export function sceneOptionsFromPayload(o: SerializedGallerySceneOptions): Partial<SceneOptionsState> {
  const disableStrategies = routeStrategies(o.ds);
  return {
    ...(isRenderer(o.r) ? { renderer: o.r } : null),
    ...(isBoolean(o.ap) ? { animationPaused: o.ap } : null),
    ...(isFiniteNumber(o.ats) ? { animationTimeScale: o.ats } : null),
    ...(isBoolean(o.c) ? { autoCenter: o.c } : null),
    ...(isBoolean(o.i) ? { interactive: o.i } : null),
    ...(isBoolean(o.ar) ? { animate: o.ar } : null),
    ...(isBoolean(o.axes) ? { showAxes: o.axes } : null),
    ...(isBoolean(o.sel) ? { selection: o.sel } : null),
    ...(isBoolean(o.hov) ? { hoverEffects: o.hov } : null),
    ...(isBoolean(o.helper) ? { showLight: o.helper } : null),
    ...(isFiniteNumber(o.z) ? { zoom: o.z } : null),
    ...(isFiniteNumber(o.rx) ? { rotX: o.rx } : null),
    ...(isFiniteNumber(o.ry) ? { rotY: o.ry } : null),
    ...((o.p === false || isFiniteNumber(o.p)) ? { perspective: o.p } : null),
    ...(isFiniteNumber(o.az) ? { lightAzimuth: o.az } : null),
    ...(isFiniteNumber(o.el) ? { lightElevation: o.el } : null),
    ...(isFiniteNumber(o.key) ? { lightIntensity: o.key } : null),
    ...(isHexColor(o.kc) ? { lightColor: o.kc.toLowerCase() } : null),
    ...(isFiniteNumber(o.amb) ? { ambientIntensity: o.amb } : null),
    ...(isHexColor(o.amc) ? { ambientColor: o.amc.toLowerCase() } : null),
    ...(isTextureLighting(o.tl) ? { textureLighting: o.tl } : null),
    ...(isTextureQuality(o.tq) ? { textureQuality: o.tq } : null),
    ...(isBoolean(o.solid) ? { solidMaterials: o.solid } : null),
    ...(isMatrixPrecision(o.mp) ? { matrixPrecision: o.mp } : null),
    ...(isBorderShapePrecision(o.bp) ? { borderShapePrecision: o.bp } : null),
    ...(isMeshResolution(o.mr) ? { meshResolution: o.mr } : null),
    ...(isBoolean(o.fill) ? { interiorFill: o.fill } : null),
    ...(isBoolean(o.outline) ? { outlinePolygons: o.outline } : null),
    ...(isDragMode(o.drag) ? { dragMode: o.drag } : null),
    ...(isVec3(o.t) ? { target: roundVec3(o.t) } : null),
    ...(disableStrategies ? { disableStrategies } : null),
    ...(isBoolean(o.shadow) ? { castShadow: o.shadow } : null),
    ...(isBoolean(o.self) ? { selfShadow: o.self } : null),
    ...(isFiniteNumber(o.reach) ? { shadowMaxExtend: o.reach } : null),
    ...(isBoolean(o.sp) ? { shadowParametric: o.sp } : null),
    ...(isFiniteNumber(o.sd) ? { shadowDefinition: o.sd } : null),
    ...(isShadowStyle(o.sst) ? { shadowStyle: o.sst } : null),
    ...(isBoolean(o.sfa) ? { shadowFollowAnimation: o.sfa } : null),
    ...(isFiniteNumber(o.so) ? { shadowOpacity: o.so } : null),
    ...(isBoolean(o.ground) ? { showGround: o.ground } : null),
    ...(isHexColor(o.gc) ? { groundColor: o.gc.toLowerCase() } : null),
    ...(isBoolean(o.fl) ? { fpvLook: o.fl } : null),
    ...(isBoolean(o.fm) ? { fpvMove: o.fm } : null),
    ...(isBoolean(o.fj) ? { fpvJump: o.fj } : null),
    ...(isBoolean(o.fc) ? { fpvCrouch: o.fc } : null),
    ...(isFiniteNumber(o.fms) ? { fpvMoveSpeed: o.fms } : null),
    ...(isFiniteNumber(o.fjv) ? { fpvJumpVelocity: o.fjv } : null),
    ...(isFiniteNumber(o.fg) ? { fpvGravity: o.fg } : null),
    ...(isFiniteNumber(o.feh) ? { fpvEyeHeight: o.feh } : null),
    ...(isFiniteNumber(o.fch) ? { fpvCrouchHeight: o.fch } : null),
    ...(isFiniteNumber(o.fls) ? { fpvLookSensitivity: o.fls } : null),
    ...(isBoolean(o.fiy) ? { fpvInvertY: o.fiy } : null),
    ...(isFiniteNumber(o.frd) ? { fpvRenderDistance: o.frd } : null),
  };
}
