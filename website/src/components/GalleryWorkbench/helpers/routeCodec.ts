import type { SceneOptionsState } from "../../types";
import {
  BOOLEAN_OPTIONS,
  COMPACT_KEY_BY_OPTION,
  COMPACT_OPTION_BY_KEY,
  COMPACT_SCENE_VERSION,
  DOTTED_COMPACT_OPTION_BY_KEY,
  RETIRED_PACKED_KEY_WIDTHS,
  isColorOption,
  type SceneTarget,
  type SerializedGalleryScene,
  type SerializedGallerySceneOptionKey,
  type SerializedGallerySceneOptions,
} from "./routeCodecTypes";
import {
  decodeCompactColor,
  decodeCompactNumber,
  decodeEnum,
  decodeJson,
  encodeCompactColor,
  encodeEnum,
  encodePackedNumber,
  isVec3,
  readPackedNumber,
  sceneOptionsFromPayload,
  sceneOptionsPayload,
  strategiesFromMask,
  strategiesMask,
} from "./routeCodecValues";

export type {
  SceneTarget,
  SerializedGalleryScene,
  SerializedGallerySceneOptionKey,
  SerializedGallerySceneOptions,
} from "./routeCodecTypes";
export { sceneOptionsFromPayload, sceneOptionsPayload } from "./routeCodecValues";

export function hashStringToUint32(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function routeIdForPresetId(presetId: string): string {
  return String(hashStringToUint32(presetId));
}

export function resolveRoutePresetId(routeValue: string, presetIds: string[]): string {
  const value = typeof routeValue === "string" ? routeValue.trim() : "";
  if (!value) return "";

  if (/^\d+$/.test(value)) {
    const found = presetIds.find((id) => routeIdForPresetId(id) === value);
    if (found) return found;
  }

  return presetIds.find((id) => id === value) ?? "";
}

function encodeCompactValue(
  key: SerializedGallerySceneOptionKey,
  value: SerializedGallerySceneOptions[SerializedGallerySceneOptionKey],
): string | undefined {
  if (key === "p") return value === false ? "n" : typeof value === "number" ? encodePackedNumber(value) : undefined;
  if (typeof value === "boolean") return value ? "" : "0";
  if (typeof value === "number") return encodePackedNumber(value);
  if (key === "t" && isVec3(value)) return value.map(encodePackedNumber).join("");
  if (isColorOption(key)) return typeof value === "string" ? encodeCompactColor(value) : undefined;
  if (key === "ds") return typeof value === "string" ? strategiesMask(value) : undefined;
  if (key === "r" && (value === "react" || value === "vanilla")) return encodeEnum(value, { react: "r", vanilla: "v" });
  if (key === "tl" && (value === "baked" || value === "dynamic")) return encodeEnum(value, { baked: "b", dynamic: "d" });
  if (key === "tq") {
    if (value === "auto") return "a";
    return typeof value === "number" ? encodePackedNumber(value) : undefined;
  }
  if (key === "mp" || key === "bp") return value === "exact" ? "e" : typeof value === "string" ? value : undefined;
  if (key === "mr" && (value === "lossless" || value === "lossy" || value === "disabled")) {
    return encodeEnum(value, { lossless: "x", lossy: "y", disabled: "d" });
  }
  if (key === "drag" && (value === "orbit" || value === "pan" || value === "fpv")) {
    return encodeEnum(value, { orbit: "o", pan: "p", fpv: "f" });
  }
  if (key === "sst" && (value === "vector" || value === "pixel")) {
    return encodeEnum(value, { vector: "v", pixel: "p" });
  }
  return typeof value === "string" ? value : undefined;
}

export function encodeCompactScene(payload: SerializedGallerySceneOptions): string {
  const tokens: string[] = [];
  for (const [rawKey, rawValue] of Object.entries(payload)) {
    const key = rawKey as SerializedGallerySceneOptionKey;
    const compactKey = COMPACT_KEY_BY_OPTION[key];
    const value = encodeCompactValue(key, rawValue as SerializedGallerySceneOptions[SerializedGallerySceneOptionKey]);
    if (!compactKey || value === undefined) continue;
    tokens.push(`${compactKey}${value}`);
  }
  return `${COMPACT_SCENE_VERSION}${tokens.join("")}`;
}

export function encodeRouteSceneOptions(
  sceneOptions: SceneOptionsState,
  sceneDefaults: SceneOptionsState,
): string | null {
  const payload = sceneOptionsPayload(sceneOptions, sceneDefaults);
  return payload ? encodeCompactScene(payload) : null;
}

function decodeDottedCompactValue(
  key: SerializedGallerySceneOptionKey,
  value: string,
): SerializedGallerySceneOptions[SerializedGallerySceneOptionKey] | undefined {
  if (BOOLEAN_OPTIONS.has(key)) return value === "" || value === "1" ? true : value === "0" ? false : undefined;
  if (key === "p") return value === "n" ? false : decodeCompactNumber(value);
  if (key === "t") {
    const values = value.split("_").map(decodeCompactNumber);
    return values.length === 3 && values.every((entry) => entry !== undefined)
      ? values as SceneTarget
      : undefined;
  }
  if (isColorOption(key)) return /^[0-9a-f]{6}$/i.test(value) ? `#${value.toLowerCase()}` : undefined;
  if (key === "ds") return strategiesFromMask(value) ?? (value === "-" ? "" : value);
  if (key === "r") return decodeEnum(value, { react: "r", vanilla: "v" });
  if (key === "tl") return decodeEnum(value, { baked: "b", dynamic: "d" });
  if (key === "tq") return value === "a" ? "auto" : decodeCompactNumber(value);
  if (key === "mp" || key === "bp") return value === "e" ? "exact" : value;
  if (key === "mr") return decodeEnum(value, { lossless: "x", lossy: "y", disabled: "d" });
  if (key === "drag") return decodeEnum(value, { orbit: "o", pan: "p", fpv: "f" });
  if (key === "sst") return decodeEnum(value, { vector: "v", pixel: "p" });
  return decodeCompactNumber(value) ?? value;
}

export function decodeDottedCompactRouteSceneOptions(routeValue: string): Partial<SceneOptionsState> | null {
  const tokens = routeValue.split(".");
  if (tokens[0] !== COMPACT_SCENE_VERSION || tokens.length < 2) return null;
  const payload: SerializedGallerySceneOptions = {};
  for (const token of tokens.slice(1)) {
    const compactKey = Object.keys(DOTTED_COMPACT_OPTION_BY_KEY)
      .sort((a, b) => b.length - a.length)
      .find((key) => token.startsWith(key));
    if (!compactKey) continue;
    const optionKey = DOTTED_COMPACT_OPTION_BY_KEY[compactKey];
    const encodedValue = token.slice(compactKey.length);
    if (!optionKey) continue;
    const decodedValue = decodeDottedCompactValue(optionKey, encodedValue);
    if (decodedValue !== undefined) {
      (payload as Record<string, unknown>)[optionKey] = decodedValue;
    }
  }
  return Object.keys(payload).length > 0 ? sceneOptionsFromPayload(payload) : null;
}

function readPackedValue(
  key: SerializedGallerySceneOptionKey,
  routeValue: string,
  index: number,
): { value: SerializedGallerySceneOptions[SerializedGallerySceneOptionKey]; next: number } | undefined {
  if (BOOLEAN_OPTIONS.has(key)) {
    return routeValue[index] === "0"
      ? { value: false, next: index + 1 }
      : { value: true, next: index };
  }
  if (key === "p") {
    if (routeValue[index] === "n") return { value: false, next: index + 1 };
    return readPackedNumber(routeValue, index);
  }
  if (key === "t") {
    const x = readPackedNumber(routeValue, index);
    if (!x) return undefined;
    const y = readPackedNumber(routeValue, x.next);
    if (!y) return undefined;
    const z = readPackedNumber(routeValue, y.next);
    return z ? { value: [x.value, y.value, z.value], next: z.next } : undefined;
  }
  if (isColorOption(key)) {
    const color = decodeCompactColor(routeValue.slice(index, index + 5));
    return color ? { value: color, next: index + 5 } : undefined;
  }
  if (key === "ds") {
    const strategies = strategiesFromMask(routeValue[index] ?? "");
    return strategies === undefined ? undefined : { value: strategies, next: index + 1 };
  }
  if (key === "r") {
    const value = decodeEnum(routeValue[index] ?? "", { react: "r", vanilla: "v" });
    return value ? { value, next: index + 1 } : undefined;
  }
  if (key === "tl") {
    const value = decodeEnum(routeValue[index] ?? "", { baked: "b", dynamic: "d" });
    return value ? { value, next: index + 1 } : undefined;
  }
  if (key === "tq") {
    if (routeValue[index] === "a") return { value: "auto", next: index + 1 };
    return readPackedNumber(routeValue, index);
  }
  if (key === "mp" || key === "bp") {
    const value = routeValue[index];
    return value ? { value: value === "e" ? "exact" : value, next: index + 1 } : undefined;
  }
  if (key === "mr") {
    const value = decodeEnum(routeValue[index] ?? "", { lossless: "x", lossy: "y", disabled: "d" });
    return value ? { value, next: index + 1 } : undefined;
  }
  if (key === "drag") {
    const value = decodeEnum(routeValue[index] ?? "", { orbit: "o", pan: "p", fpv: "f" });
    return value ? { value, next: index + 1 } : undefined;
  }
  if (key === "sst") {
    const value = decodeEnum(routeValue[index] ?? "", { vector: "v", pixel: "p" });
    return value ? { value, next: index + 1 } : undefined;
  }
  return readPackedNumber(routeValue, index);
}

export function decodePackedCompactRouteSceneOptions(routeValue: string): Partial<SceneOptionsState> | null {
  if (!routeValue.startsWith(COMPACT_SCENE_VERSION) || routeValue.startsWith(`${COMPACT_SCENE_VERSION}.`)) return null;
  const payload: SerializedGallerySceneOptions = {};
  let index = COMPACT_SCENE_VERSION.length;
  while (index < routeValue.length) {
    const compactKey = routeValue[index];
    const optionKey = COMPACT_OPTION_BY_KEY[compactKey];
    index += 1;
    if (!optionKey) {
      // The packed form is a positional stream, so a retired key cannot just
      // be skipped — its payload has to be consumed too or every option after
      // it decodes against the wrong offset and the whole scene is dropped.
      const retiredWidth = RETIRED_PACKED_KEY_WIDTHS[compactKey];
      if (retiredWidth === undefined) return null;
      index += retiredWidth;
      continue;
    }
    const decoded = readPackedValue(optionKey, routeValue, index);
    if (!decoded) return null;
    (payload as Record<string, unknown>)[optionKey] = decoded.value;
    index = decoded.next;
  }
  return Object.keys(payload).length > 0 ? sceneOptionsFromPayload(payload) : null;
}

export function decodeLegacyRouteSceneOptions(routeValue: string): Partial<SceneOptionsState> | null {
  try {
    const decoded = decodeJson(routeValue);
    if (!decoded || typeof decoded !== "object") return null;
    const scene = decoded as Partial<SerializedGalleryScene>;
    if (scene.v !== 1 || !scene.o || typeof scene.o !== "object") return null;
    return sceneOptionsFromPayload(scene.o);
  } catch {
    return null;
  }
}

export function decodeRouteSceneOptions(routeValue: string): Partial<SceneOptionsState> | null {
  if (!routeValue) return null;
  return decodePackedCompactRouteSceneOptions(routeValue) ??
    decodeDottedCompactRouteSceneOptions(routeValue) ??
    decodeLegacyRouteSceneOptions(routeValue);
}
