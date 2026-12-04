/**
 * Shared standalone `<PolyMesh>` DOM helpers for React and Vue adapters.
 */
import type { LoadMeshOptions, MeshResolution, Polygon } from "@layoutit/polycss-core";
import {
  renderPolygonsWithTextureAtlas,
  type RenderTextureAtlasOptions,
} from "../render/textureAtlas";
import type { PolyMeshTransform } from "./scene/types";

const RESOLVED_PROMISE = Promise.resolve();
const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;

function objectId(obj: object): number {
  let id = objectIds.get(obj);
  if (id === undefined) {
    id = nextObjectId++;
    objectIds.set(obj, id);
  }
  return id;
}

function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function stableSerialize(value: unknown, seen: WeakSet<object>): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  const t = typeof value;
  if (t === "string" || t === "boolean") return JSON.stringify(value);
  if (t === "number") {
    if (!Number.isFinite(value as number)) return `num#${String(value)}`;
    return Object.is(value, -0) ? "-0" : JSON.stringify(value);
  }
  if (t === "bigint") return `bigint#${String(value)}`;
  if (t === "function") return `fn#${objectId(value as object)}`;
  if (t === "symbol") return `sym#${String(value)}`;
  if (t === "object") {
    const obj = value as object;
    if (seen.has(obj)) return `cycle#${objectId(obj)}`;
    if (obj instanceof URL) return `url#${JSON.stringify(obj.href)}`;
    if (obj instanceof Date) {
      const ms = obj.getTime();
      return `date#${Number.isNaN(ms) ? "NaN" : ms}`;
    }
    if (obj instanceof RegExp) return `re#${JSON.stringify(obj.source)}/${obj.flags}`;
    if (Array.isArray(obj)) {
      seen.add(obj);
      const out = `[${obj.map((item) => stableSerialize(item, seen)).join(",")}]`;
      seen.delete(obj);
      return out;
    }
    if (!isPlainObject(obj)) {
      // Opaque built-ins / host objects (AbortSignal, Headers, Map, Set, TypedArrays, class instances).
      return `obj#${objectId(obj)}`;
    }
    seen.add(obj);
    const entries = Object.entries(obj as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const out = `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableSerialize(v, seen)}`).join(",")}}`;
    seen.delete(obj);
    return out;
  }
  return String(value);
}

/**
 * Merge top-level `mtl` and `meshResolution` overrides into `LoadMeshOptions`.
 */
export function mergeMeshLoadOptions(
  parseOptions: LoadMeshOptions | undefined,
  mtl: string | undefined,
  meshResolution: MeshResolution | undefined,
): LoadMeshOptions | undefined {
  if (!mtl && !parseOptions && meshResolution === undefined) return undefined;
  const opts: LoadMeshOptions = { ...(parseOptions ?? {}) };
  if (mtl) opts.mtlUrl = mtl;
  if (meshResolution !== undefined) opts.meshResolution = meshResolution;
  return Object.keys(opts).length > 0 ? opts : undefined;
}

/**
 * Deterministic value key for `LoadMeshOptions` so inline object literals with
 * identical primitive fields do not trigger redundant `loadMesh` fetches, while
 * real changes to `mtlUrl`, `meshResolution`, or parser flags reload cleanly.
 *
 * Empty option objects (`{}` or `{ mtlUrl: undefined }`) normalize to `""`
 * (matching `undefined`). Function callbacks (e.g. `gltfOptions.resolveBuffer`)
 * are keyed by reference identity and should be memoized by callers.
 */
export function serializeLoadMeshOptions(options: LoadMeshOptions | undefined): string {
  if (!options) return "";
  const key = stableSerialize(options, new WeakSet());
  return key === "{}" ? "" : key;
}

export type MeshSyncTransformKeys =
  | "id"
  | "position"
  | "scale"
  | "rotation"
  | "castShadow"
  | "receiveShadow"
  | "shadowDefinition"
  | "excludeFromAutoCenter"
  | "textureLighting"
  | "textureQuality"
  | "textureLeafSizing"
  | "textureImageRendering"
  | "textureBackend"
  | "textureProjection"
  | "seamBleed"
  | "atomicAtlas"
  | "onFrameReady";

export type MeshSyncTransformSource = Pick<PolyMeshTransform, MeshSyncTransformKeys>;

export interface MeshSyncTransform extends MeshSyncTransformSource {
  castShadow: boolean;
  receiveShadow: boolean;
  excludeFromAutoCenter: boolean;
  atomicAtlas: boolean;
}

/**
 * Extract the 17 runtime-synced transform/override fields shared by React and
 * Vue `<PolyMesh>` adapters, normalizing boolean flags so `undefined` and
 * `false` compare equal and never trigger redundant `setTransform()` calls.
 */
export function pickMeshSyncTransform(source: MeshSyncTransformSource): MeshSyncTransform {
  return {
    id: source.id,
    position: source.position,
    scale: source.scale,
    rotation: source.rotation,
    castShadow: Boolean(source.castShadow),
    receiveShadow: Boolean(source.receiveShadow),
    shadowDefinition: source.shadowDefinition,
    excludeFromAutoCenter: Boolean(source.excludeFromAutoCenter),
    textureLighting: source.textureLighting,
    textureQuality: source.textureQuality,
    textureLeafSizing: source.textureLeafSizing,
    textureImageRendering: source.textureImageRendering,
    textureBackend: source.textureBackend,
    textureProjection: source.textureProjection,
    seamBleed: source.seamBleed,
    atomicAtlas: Boolean(source.atomicAtlas),
    onFrameReady: source.onFrameReady,
  };
}

export function meshSyncTransformEqual(a: MeshSyncTransform, b: MeshSyncTransform): boolean {
  return (
    a.id === b.id &&
    Object.is(a.position, b.position) &&
    Object.is(a.scale, b.scale) &&
    Object.is(a.rotation, b.rotation) &&
    a.castShadow === b.castShadow &&
    a.receiveShadow === b.receiveShadow &&
    Object.is(a.shadowDefinition, b.shadowDefinition) &&
    a.excludeFromAutoCenter === b.excludeFromAutoCenter &&
    a.textureLighting === b.textureLighting &&
    Object.is(a.textureQuality, b.textureQuality) &&
    a.textureLeafSizing === b.textureLeafSizing &&
    a.textureImageRendering === b.textureImageRendering &&
    a.textureBackend === b.textureBackend &&
    a.textureProjection === b.textureProjection &&
    a.seamBleed === b.seamBleed &&
    a.atomicAtlas === b.atomicAtlas &&
    Object.is(a.onFrameReady, b.onFrameReady)
  );
}

/**
 * Re-apply `.polycss-voxel-mesh` on an adopted direct-voxel wrapper after
 * React/Vue reconciles its `className`/`class` attribute.
 */
export function restoreVoxelMeshClass(el: HTMLElement | null): void {
  if (!el) return;
  for (let i = 0; i < el.children.length; i += 1) {
    if (el.children[i]?.classList.contains("polycss-voxel-face")) {
      el.classList.add("polycss-voxel-mesh");
      break;
    }
  }
}

export function clearOwnedDomNodes(owned: Set<Node>): void {
  for (const node of owned) {
    node.parentNode?.removeChild(node);
  }
  owned.clear();
}

export interface StandaloneMeshMountResult {
  dispose: () => void;
  ready: Promise<void>;
}

/**
 * Render polygons directly into a standalone `<PolyMesh>` wrapper element
 * (when mounted outside a `<PolyScene>`), preserving any non-owned static
 * framework children at the end of the wrapper.
 */
export function renderStandaloneMeshIntoWrapper(
  el: HTMLElement,
  owned: Set<Node>,
  polygons: Polygon[],
  options: RenderTextureAtlasOptions,
): StandaloneMeshMountResult {
  clearOwnedDomNodes(owned);
  if (polygons.length === 0) {
    return { dispose: () => {}, ready: RESOLVED_PROMISE };
  }
  const result = renderPolygonsWithTextureAtlas(polygons, options);
  const firstStatic = Array.from(el.childNodes).find((n) => !owned.has(n)) ?? null;
  const frag = (el.ownerDocument ?? document).createDocumentFragment();
  for (const item of result.rendered) {
    owned.add(item.element);
    frag.appendChild(item.element);
  }
  el.insertBefore(frag, firstStatic);
  return {
    dispose: () => {
      result.dispose();
      clearOwnedDomNodes(owned);
    },
    ready: result.pagesReady ?? RESOLVED_PROMISE,
  };
}
