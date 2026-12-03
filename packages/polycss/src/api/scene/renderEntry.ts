/**
 * Per-mesh rendering entry points (synchronous and chunked-async) for
 * `createPolyScene`. Operates purely on `SceneContext` + `MeshEntry`.
 */
import type { Vec3 } from "@layoutit/polycss-core";
import {
  getSolidPaintDefaults,
  renderPolygonsWithStableTriangles,
  renderPolygonsWithTextureAtlas,
  renderPolygonsWithTextureAtlasAsync,
  type SolidPaintDefaults,
} from "../../render/textureAtlas";
import { createPolyVoxelRenderer } from "../../render/voxelRenderer";
import { cameraCullRotation, recomputeCameraCullGroups } from "./cameraCull";
import type { MeshEntry } from "./internalTypes";
import { applySolidPaintVars } from "./lightingVars";
import { TEXTURES_READY, clearRendered, setRendered } from "./mountLifecycle";
import { syncMountedRendered, syncMountedRenderedChunked } from "./mountSync";
import {
  canRenderVoxelDirect,
  collectAtlasUrlsFromRendered,
  decodeAtlasUrls,
  resolveMeshRenderOptions,
} from "./rebake";
import type { SceneContext } from "./sceneContext";
import { emitShadowLeaves } from "./shadowOrchestrator";
import { worldDirectionalLightToCss } from "./transforms";

export function renderSceneEntry(
  ctx: SceneContext,
  entry: MeshEntry,
  lightDirectionOverride?: Vec3,
): void {
  clearRendered(ctx, entry);
  const currentOptions = ctx.options.current;
  const baseDirLight = currentOptions.directionalLight;
  const userDirLight: typeof baseDirLight = lightDirectionOverride
    ? { ...baseDirLight, direction: lightDirectionOverride }
    : baseDirLight;
  const directionalLight = worldDirectionalLightToCss(userDirLight);
  if (canRenderVoxelDirect(ctx, entry)) {
    const renderer = createPolyVoxelRenderer({
      doc: ctx.doc,
      wrapper: entry.wrapper,
      polygons: entry.parseResult.polygons,
      directionalLight,
      ambientLight: currentOptions.ambientLight,
    });
    if (renderer) {
      entry.voxelRenderer = renderer;
      renderer.render(cameraCullRotation(ctx, entry));
      entry.cameraCullSignature = "voxel-direct";
      entry.textureReadyPromise = TEXTURES_READY;
      if (entry.atomicAtlas && entry.onFrameReady) entry.onFrameReady();
      return;
    }
  }

  const resolvedRenderOptions = resolveMeshRenderOptions(ctx, entry, lightDirectionOverride);
  const entryLighting = resolvedRenderOptions.textureLighting;
  const renderOptions = {
    ...resolvedRenderOptions,
    lightOccludedPolyIndices: undefined as ReadonlySet<number> | undefined,
  };
  let stableAtlas: ReturnType<typeof renderPolygonsWithStableTriangles> = null;
  if (entry.stableDom) {
    const solidPaintDefaults = getSolidPaintDefaults(entry.polygons, renderOptions);
    stableAtlas = renderPolygonsWithStableTriangles(entry.polygons, {
      ...renderOptions,
      solidPaintDefaults,
    });
    if (stableAtlas) {
      applySolidPaintVars(entry.wrapper, solidPaintDefaults);
    } else {
      // Polygons are not eligible for stable-triangle updates (e.g. quads
      // or textured faces); clear stableDom so Lambert bucketing and
      // in-place rebaking stay enabled.
      entry.stableDom = false;
    }
  }
  const atlas = stableAtlas ?? renderPolygonsWithTextureAtlas(entry.polygons, {
    ...renderOptions,
    computeSolidPaintDefaults: true,
    skipDynamicNormalVars: entryLighting === "dynamic",
  } as typeof renderOptions & { computeSolidPaintDefaults: true });
  if (!stableAtlas) {
    applySolidPaintVars(
      entry.wrapper,
      (atlas as { solidPaintDefaults?: SolidPaintDefaults }).solidPaintDefaults ?? {},
    );
  }
  setRendered(entry, atlas.rendered, atlas.dispose, atlas.pagesReady);
  entry.skipBucketNormalCleanupOnce = entryLighting === "dynamic" && !entry.stableDom;
  recomputeCameraCullGroups(entry);
  syncMountedRendered(ctx, entry);
  emitShadowLeaves(ctx, entry);
  if (entry.atomicAtlas && entry.onFrameReady) {
    const version = entry.atomicSwapVersion;
    const ready = (atlas as { pagesReady?: Promise<void> }).pagesReady;
    if (ready && typeof ready.then === "function") {
      ready
        .then(() => {
          if (entry.disposed || version !== entry.atomicSwapVersion) return;
          return decodeAtlasUrls(collectAtlasUrlsFromRendered(atlas.rendered));
        })
        .then(
          () => {
            if (!entry.disposed && version === entry.atomicSwapVersion) entry.onFrameReady?.();
          },
          () => {
            if (!entry.disposed && version === entry.atomicSwapVersion) entry.onFrameReady?.();
          },
        );
    } else {
      entry.onFrameReady();
    }
  }
}

export async function renderSceneEntryChunked(
  ctx: SceneContext,
  entry: MeshEntry,
  shouldCancel: () => boolean,
): Promise<boolean> {
  clearRendered(ctx, entry);
  const resolvedRenderOptions = resolveMeshRenderOptions(ctx, entry);
  const entryLighting = resolvedRenderOptions.textureLighting;
  const renderOptions = {
    ...resolvedRenderOptions,
    lightOccludedPolyIndices: undefined as ReadonlySet<number> | undefined,
  };
  const atlas = entry.stableDom
    ? renderPolygonsWithStableTriangles(entry.polygons, renderOptions)
    : null;
  if (atlas) {
    const solidPaintDefaults = getSolidPaintDefaults(entry.polygons, renderOptions);
    applySolidPaintVars(entry.wrapper, solidPaintDefaults);
    setRendered(entry, atlas.rendered, atlas.dispose, atlas.pagesReady);
    recomputeCameraCullGroups(entry);
    syncMountedRendered(ctx, entry);
    emitShadowLeaves(ctx, entry);
    return !shouldCancel();
  }

  const asyncAtlas = await renderPolygonsWithTextureAtlasAsync(
    entry.polygons,
    {
      ...renderOptions,
      skipDynamicNormalVars: entryLighting === "dynamic",
    } as typeof renderOptions & { skipDynamicNormalVars: boolean },
    shouldCancel,
  );
  if (shouldCancel()) {
    asyncAtlas.dispose();
    return false;
  }
  applySolidPaintVars(entry.wrapper, asyncAtlas.solidPaintDefaults);
  setRendered(entry, asyncAtlas.rendered, asyncAtlas.dispose, asyncAtlas.pagesReady);
  entry.skipBucketNormalCleanupOnce = entryLighting === "dynamic" && !entry.stableDom;
  recomputeCameraCullGroups(entry);
  const mounted = await syncMountedRenderedChunked(ctx, entry, shouldCancel);
  if (mounted) emitShadowLeaves(ctx, entry);
  return mounted;
}
