/**
 * Cache management for scene-level shadow surfaces. Operates on the
 * `receiverShadowCache` / `casterItemsCache` maps living on the SceneContext.
 *
 * Receiver-face SVGs are mounted lazily and reused across light changes
 * (toggle `display: none` instead of remove/re-insert) so the compositor
 * layer count stays bounded. Per-caster precomputed world vertices and
 * plane data are reused across every receiver-face SH-clip inside a frame.
 */
import type { SceneContext } from "./sceneContext";
import { disposeGroundShadow, disposeShadowRoot } from "./shadowSvg";
import {
  clearCasterGeometryCaches,
  disposeAllReceiverShadowMounts,
} from "./receiverShadow";
import type { MeshEntry } from "./internalTypes";

/**
 * Drop the receiver-face cache for a single entry (e.g. when its polygons
 * change). With no `entry`, drops the cache for every receiver in the scene.
 * Cached planes are pure data (core `ReceiverFacePlane`); the mounted SVGs
 * live in the per-mesh mount registry and are torn down separately via
 * `disposeAllReceiverShadowMounts`.
 */
export function clearReceiverShadowCache(
  ctx: SceneContext,
  entry?: MeshEntry,
): void {
  if (entry) {
    ctx.receiverShadowCache.delete(entry);
    ctx.receiverShadowCacheKey.delete(entry);
  } else {
    ctx.receiverShadowCache.clear();
    ctx.receiverShadowCacheKey.clear();
  }
}

/** Drop the per-caster precomputed-vertex cache for a single entry, or for
 *  every caster in the scene when `entry` is omitted. */
export function clearCasterItemsCache(
  ctx: SceneContext,
  entry?: MeshEntry,
): void {
  if (!entry || entry.castShadow || ctx.shadowSvgState.groundTranslateAnchor?.caster === entry) {
    ctx.shadowSvgState.groundTranslateAnchor = null;
    ctx.shadowSvgState.groundCssZStale = true;
  }
  if (entry) {
    ctx.casterItemsCache.delete(entry);
    ctx.casterItemsCacheKey.delete(entry);
    clearCasterGeometryCaches(entry);
  } else {
    ctx.casterItemsCache.clear();
    ctx.casterItemsCacheKey.clear();
    for (const m of ctx.meshes) clearCasterGeometryCaches(m);
  }
}

/** Tear down every scene-level shadow surface: dispose the ground SVG and
 *  detach every receiver-face SVG mounted across the scene. Called by
 *  `clearShadowLeaves` and any path that wants a clean slate before the
 *  next emit (e.g. when the last caster toggles `castShadow` off). */
export function clearAllSceneShadows(ctx: SceneContext): void {
  disposeGroundShadow(ctx.shadowSvgState);
  disposeAllReceiverShadowMounts(ctx);
  disposeShadowRoot(ctx.shadowSvgState);
}

/** Stable id used to label a mesh in shadow `data-poly-shadow-casters` /
 *  `data-poly-shadow-receiver` attributes. Prefers the caller-supplied
 *  `transform.id` (so explicit, human-readable names survive); falls back
 *  to the auto-assigned `polycss-mesh-<N>` so every mesh is addressable. */
export function meshShadowId(entry: MeshEntry): string {
  return entry.handle.id ?? entry.autoMeshId;
}
