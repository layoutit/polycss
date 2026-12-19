/**
 * Atlas rebake — the serialised in-place light-rebake used by
 * `mesh.rebakeAtlas()` and the baked-lighting commit path, plus the small
 * render-eligibility helpers it shares with `renderEntry`.
 *
 * Extracted verbatim from createPolyScene.ts. `renderEntry` stays in
 * createPolyScene (it orchestrates the full destructive render), so the
 * fallback paths here receive it as an explicit, typed function parameter —
 * the one genuine inversion in this module.
 */
import type { PolyPointLight, PolyTextureLightingMode, Vec3 } from "@layoutit/polycss-core";
import { inverseRotateVec3 } from "@layoutit/polycss-core";
import {
  renderPolygonsWithTextureAtlas,
  type SolidPaintDefaults,
} from "../../render/textureAtlas";
import { syncSolidTriangleElementCache } from "../../render/atlas/stableTriangle";
import { applySolidPaintVars } from "./lightingVars";
import { worldDirectionalLightToCss } from "./transforms";
import { emitShadowLeaves } from "./shadowOrchestrator";
import { clearMountedRendered, disposeRendered, setRendered } from "./mountLifecycle";
import { recomputeCameraCullGroups } from "./cameraCull";
import { syncMountedRendered } from "./mountSync";
import type { SceneContext } from "./sceneContext";
import type { MeshEntry } from "./internalTypes";

/** The full destructive per-entry render owned by createPolyScene. Passed
 *  into the rebake paths for their fallback cases. */
export type RenderEntryFn = (entry: MeshEntry, lightDirectionOverride?: Vec3) => void;

export function effectiveTextureLighting(
  ctx: SceneContext,
  entry: MeshEntry,
): PolyTextureLightingMode | undefined {
  return entry.renderOverrides.textureLighting ?? ctx.options.current.textureLighting;
}

export function resolveMeshRenderOptions(
  ctx: SceneContext,
  entry: MeshEntry,
  lightDirectionOverride?: Vec3,
) {
  const currentOptions = ctx.options.current;
  const ov = entry.renderOverrides;
  const baseDirLight = currentOptions.directionalLight;
  const userDirLight: typeof baseDirLight = lightDirectionOverride
    ? { ...baseDirLight, direction: lightDirectionOverride }
    : baseDirLight;
  const lighting = effectiveTextureLighting(ctx, entry);
  return {
    doc: ctx.doc,
    directionalLight: worldDirectionalLightToCss(userDirLight),
    pointLights: localPointLightsForEntry(ctx, entry),
    ambientLight: currentOptions.ambientLight,
    textureLighting: lighting,
    textureQuality: ov.textureQuality ?? currentOptions.textureQuality,
    textureLeafSizing: ov.textureLeafSizing ?? currentOptions.textureLeafSizing,
    textureImageRendering: ov.textureImageRendering ?? currentOptions.textureImageRendering,
    textureBackend: ov.textureBackend ?? currentOptions.textureBackend,
    textureProjection: ov.textureProjection ?? currentOptions.textureProjection,
    seamBleed: ov.seamBleed ?? currentOptions.seamBleed,
    strategies: currentOptions.strategies,
  };
}

export function canRenderVoxelDirect(ctx: SceneContext, entry: MeshEntry): boolean {
  return !!entry.voxelSource &&
    effectiveTextureLighting(ctx, entry) !== "dynamic" &&
    !entry.stableDom &&
    !entry.castShadow;
}

// Convert the scene's world-space point lights into a mesh's LOCAL frame
// (subtract the mesh position, inverse-rotate by the mesh rotation) so they
// match the local vertex frame the atlas plan shades in. The atlas plan
// applies the CSS axis-swap × tile itself (computePointContribs). Returns
// undefined when there are no point lights so the shading fast path holds.
export function localPointLightsForEntry(
  ctx: SceneContext,
  entry: MeshEntry,
): PolyPointLight[] | undefined {
  const pls = ctx.options.current.pointLights;
  if (!pls || pls.length === 0) return undefined;
  const pos = entry.handle.transform.position ?? [0, 0, 0];
  const rot = entry.handle.transform.rotation ?? [0, 0, 0];
  const hasRot = rot[0] !== 0 || rot[1] !== 0 || rot[2] !== 0;
  return pls.map((pl) => {
    const rel: Vec3 = [pl.position[0] - pos[0], pl.position[1] - pos[1], pl.position[2] - pos[2]];
    const local = hasRot ? inverseRotateVec3(rel, rot as Vec3) : rel;
    return { ...pl, position: local };
  });
}

// Light-only rebake that mutates the existing leaves in place instead
// of tearing them down. Used by `rebakeAtlas` so dragging the directional
// light slider doesn't flash a frame of unstyled mesh on every tick.
//
// Polygon vertices are unchanged → `matrix3d` is unchanged → element
// positions are unchanged. Only the baked Lambert color (inline `color`
// / `background-color` for solid leaves, atlas bitmap URL for textured
// <s> leaves) differs. We build a throw-away atlas off-DOM, wait for
// its bitmap URLs to be applied to its (never-mounted) elements, then
// copy each new element's `style` attribute onto the existing leaf with
// the matching polygon index. The new elements are never inserted; the
// old leaves keep painting with their previous bitmap until the swap.
//
// Falls back to plain `renderEntry` for cases where the in-place swap
// can't safely match (initial render, voxel-direct path, stable-DOM
// skeletal animation, topology mismatch).
export function rebakeRenderEntryInPlace(
  ctx: SceneContext,
  entry: MeshEntry,
  renderEntry: RenderEntryFn,
  lightDirectionOverride?: Vec3,
): void {
  const finish = (): void => {
    entry.rebakeInFlight = false;
    if (entry.rebakeQueued) {
      const queued = entry.rebakeQueuedLightDir;
      entry.rebakeQueued = false;
      entry.rebakeQueuedLightDir = undefined;
      if (!entry.disposed) {
        entry.rebakeInFlight = true;
        rebakeRenderEntryInPlace(ctx, entry, renderEntry, queued);
      }
    }
  };
  if (
    entry.rendered.length === 0 ||
    entry.voxelRenderer ||
    entry.stableDom ||
    canRenderVoxelDirect(ctx, entry)
  ) {
    renderEntry(entry, lightDirectionOverride);
    finish();
    return;
  }
  // If the wrapper was emptied externally (e.g. by a test, or a
  // consumer reaching into the DOM), entry.rendered still references
  // the detached leaves. Mutating their styles wouldn't put them back
  // in the DOM — fall back to the destructive rebuild instead.
  if (entry.rendered[0]?.element.parentNode === null) {
    renderEntry(entry, lightDirectionOverride);
    finish();
    return;
  }

  const baseRenderOptions = resolveMeshRenderOptions(ctx, entry, lightDirectionOverride);
  const renderOptions = {
    ...baseRenderOptions,
    computeSolidPaintDefaults: true,
    skipDynamicNormalVars: baseRenderOptions.textureLighting === "dynamic",
  };
  const newAtlas = renderPolygonsWithTextureAtlas(
    entry.polygons,
    renderOptions as Parameters<typeof renderPolygonsWithTextureAtlas>[1],
  );
  const apply = (): void => {
    if (entry.disposed || !ctx.meshes.has(entry)) {
      newAtlas.dispose();
      finish();
      return;
    }
    // Topology or strategy/tag mismatch (e.g. capability or DPR flip between
    // mount and rebake) -> drop the new atlas and rebuild from scratch.
    let topologyMatches = newAtlas.rendered.length === entry.rendered.length;
    if (topologyMatches) {
      for (const item of newAtlas.rendered) {
        const existing = entry.renderedByPolygonIndex[item.polygonIndex];
        if (
          !existing ||
          existing.kind !== item.kind ||
          existing.element.tagName !== item.element.tagName
        ) {
          topologyMatches = false;
          break;
        }
      }
    }
    if (!topologyMatches) {
      newAtlas.dispose();
      renderEntry(entry, lightDirectionOverride);
      finish();
      return;
    }
    for (const item of newAtlas.rendered) {
      const existing = entry.renderedByPolygonIndex[item.polygonIndex];
      if (!existing) continue;
      existing.plan = item.plan;
      const nextStyle = item.element.getAttribute("style");
      if (nextStyle !== null) {
        existing.element.setAttribute("style", nextStyle);
        syncSolidTriangleElementCache(existing.element, item.element);
      }
    }
    entry.solidLightingPreviewPrepared = false;
    entry.solidLightingPreviewActive = false;
    const spd = (newAtlas as { solidPaintDefaults?: SolidPaintDefaults })
      .solidPaintDefaults;
    if (spd) applySolidPaintVars(entry.wrapper, spd);
    // Hand off the Blob URL: revoke the previous atlas's URLs only
    // AFTER the existing leaves have been re-styled to point at the
    // new ones. Defer one animation frame so the browser has a chance
    // to commit a paint with the new URL before the old one is freed.
    const previousDisposeAtlas = entry.disposeAtlas;
    entry.disposeAtlas = newAtlas.dispose;
    if (previousDisposeAtlas) {
      const schedule: (cb: () => void) => void =
        typeof requestAnimationFrame === "function"
          ? (cb) => { requestAnimationFrame(cb); }
          : (cb) => { setTimeout(cb, 0); };
      schedule(previousDisposeAtlas);
    }
    // <q> shadow leaves still need to follow the new light direction.
    if (entry.castShadow || entry.receiveShadow) emitShadowLeaves(ctx, entry);
    if (entry.atomicAtlas) entry.onFrameReady?.();
    finish();
  };

  const hasAtlasLeaves = newAtlas.rendered.some((item) => item.kind === "atlas");
  const ready = hasAtlasLeaves ? (newAtlas as { pagesReady?: Promise<void> }).pagesReady : undefined;
  if (ready && typeof ready.then === "function") {
    entry.textureReadyPromise = ready.catch(() => undefined);
    // Pre-decode the new atlas bitmaps BEFORE swapping styles. Until
    // a Blob URL is paint-committed at least once the browser hasn't
    // decoded it; copying that URL into a mounted element triggers
    // decode lazily on the next paint, which is exactly the visible
    // blank frame. `Image.decode()` forces decode upfront so the
    // first paint after the style swap composites the bitmap
    // immediately.
    ready
      .then(() => collectAtlasUrlsFromRendered(newAtlas.rendered))
      .then(decodeAtlasUrls)
      .then(apply, () => {
        newAtlas.dispose();
        if (!entry.disposed && ctx.meshes.has(entry)) renderEntry(entry, lightDirectionOverride);
        finish();
      });
  } else {
    apply();
  }
}

// Serialised entry point for rebakeRenderEntryInPlace. Coalesces
// rapid back-to-back calls: while a rebake is in flight, the latest
// requested light direction is queued (overwriting any prior queued
// value) and applied as soon as the in-flight rebake's apply()
// resolves. The visible bitmap therefore only ever advances to the
// LATEST-requested direction in order — no out-of-order swaps that
// would visually flicker between intermediate light directions.
export function requestRebakeAtlas(
  ctx: SceneContext,
  entry: MeshEntry,
  renderEntry: RenderEntryFn,
  lightDir?: Vec3,
): void {
  if (entry.rebakeInFlight) {
    entry.rebakeQueued = true;
    entry.rebakeQueuedLightDir = lightDir;
    return;
  }
  entry.rebakeInFlight = true;
  rebakeRenderEntryInPlace(ctx, entry, renderEntry, lightDir);
}

/**
 * Topology-safe atomic atlas render: builds the next geometry + atlas off-DOM,
 * awaits `pagesReady` + `Image.decode()`, cancels superseded builds without
 * leaking blob URLs, swaps the mounted DOM in one synchronous turn, and fires
 * `entry.onFrameReady()` immediately after the swap (before the next paint).
 */
export function renderEntryAtomic(
  ctx: SceneContext,
  entry: MeshEntry,
  lightDirectionOverride?: Vec3,
): void {
  const version = ++entry.atomicSwapVersion;
  const baseRenderOptions = resolveMeshRenderOptions(ctx, entry, lightDirectionOverride);
  const renderOptions = {
    ...baseRenderOptions,
    computeSolidPaintDefaults: true,
    skipDynamicNormalVars: baseRenderOptions.textureLighting === "dynamic",
  };
  const newAtlas = renderPolygonsWithTextureAtlas(
    entry.polygons,
    renderOptions as Parameters<typeof renderPolygonsWithTextureAtlas>[1],
  );

  const commitSwap = (): void => {
    if (entry.disposed || version !== entry.atomicSwapVersion) {
      newAtlas.dispose();
      return;
    }
    const previousRendered = entry.rendered.slice();
    const previousDispose = entry.disposeAtlas;
    entry.voxelRenderer?.dispose();
    entry.voxelRenderer = undefined;
    clearMountedRendered(entry);
    entry.rendered.length = 0;

    applySolidPaintVars(
      entry.wrapper,
      (newAtlas as { solidPaintDefaults?: SolidPaintDefaults }).solidPaintDefaults ?? {},
    );
    setRendered(entry, newAtlas.rendered, newAtlas.dispose, newAtlas.pagesReady);
    entry.skipBucketNormalCleanupOnce =
      baseRenderOptions.textureLighting === "dynamic" && !entry.stableDom;
    recomputeCameraCullGroups(entry);
    syncMountedRendered(ctx, entry);
    if (entry.castShadow || entry.receiveShadow) emitShadowLeaves(ctx, entry);
    entry.onFrameReady?.();

    const revokePrevious = () => {
      disposeRendered(previousRendered, previousDispose);
    };
    const schedule: (cb: () => void) => void =
      typeof requestAnimationFrame === "function"
        ? (cb) => { requestAnimationFrame(cb); }
        : (cb) => { setTimeout(cb, 0); };
    schedule(revokePrevious);
  };

  const ready = (newAtlas as { pagesReady?: Promise<void> }).pagesReady;
  if (ready && typeof ready.then === "function") {
    entry.textureReadyPromise = ready.catch(() => undefined);
    ready
      .then(() => {
        if (entry.disposed || version !== entry.atomicSwapVersion) return;
        return decodeAtlasUrls(collectAtlasUrlsFromRendered(newAtlas.rendered));
      })
      .then(commitSwap, () => {
        if (entry.disposed || version !== entry.atomicSwapVersion) {
          newAtlas.dispose();
          return;
        }
        commitSwap();
      });
  } else {
    commitSwap();
  }
}

export function collectAtlasUrlsFromRendered(
  rendered: ReturnType<typeof renderPolygonsWithTextureAtlas>["rendered"],
): string[] {
  const urls = new Set<string>();
  for (const item of rendered) {
    const style = item.element.getAttribute("style") ?? "";
    // Match `background:url(blob:...)` or `--polycss-atlas-url:url(blob:...)`.
    const re = /url\((blob:[^)]+)\)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(style)) !== null) urls.add(m[1]);
  }
  return Array.from(urls);
}

export function decodeAtlasUrls(urls: string[]): Promise<void> {
  if (urls.length === 0 || typeof Image === "undefined") return Promise.resolve();
  return Promise.all(urls.map((url) => {
    const img = new Image();
    img.src = url;
    const decoded = img.decode?.();
    return decoded ? decoded.catch(() => {}) : Promise.resolve();
  })).then(() => undefined);
}
