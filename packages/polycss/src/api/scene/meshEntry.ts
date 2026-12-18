/**
 * Mesh entry creation and `PolyMeshHandle` implementation for `createPolyScene`.
 */
import type { ParseResult, Polygon, Vec3 } from "@layoutit/polycss-core";
import {
  inverseRotateVec3,
  optimizeMeshPolygons,
  recenterPolygons,
} from "@layoutit/polycss-core";
import {
  getSolidPaintDefaults,
  updatePolygonsWithStableTopology,
  updateStableTriangleFrame,
  type SolidPaintDefaults,
} from "../../render/textureAtlas";
import { applyMeshLightVarOverride } from "./bakedLighting";
import { scaleEqual, vec3Equal } from "./equality";
import {
  canDomCullCamera,
  recomputeCameraCullGroups,
  syncCameraCullSignature,
} from "./cameraCull";
import type { MeshEntry } from "./internalTypes";
import { applySolidPaintVars } from "./lightingVars";
import { TEXTURES_READY, clearRendered } from "./mountLifecycle";
import { syncMountedRenderedForCameraChange } from "./mountSync";
import { tryUpdatePolygonLeafOnly } from "./polygonPatch";
import { renderEntryAtomic, requestRebakeAtlas, resolveMeshRenderOptions } from "./rebake";
import { disposeReceiverShadowMounts } from "./receiverShadow";
import { renderSceneEntry } from "./renderEntry";
import type { SceneContext } from "./sceneContext";
import { clearCasterItemsCache, clearReceiverShadowCache } from "./shadowCache";
import {
  emitSceneShadows,
  invalidateShadowLightCache,
  maybeEmitAnimationShadow,
  recomputeShadowGround,
  tryTranslateGroundShadow,
} from "./shadowOrchestrator";
import { DEFAULT_TILE, buildMeshTransform } from "./transforms";
import type {
  InternalPolyMeshHandle,
  InternalSetPolygonsOptions,
  PolyAnimationTriangleFrame,
  PolyMeshHandle,
  PolyMeshTransform,
} from "./types";
import { POLY_ANIMATION_TRIANGLE_FRAME_TARGET } from "./types";

export interface AddSceneMeshDeps {
  meshByElement: WeakMap<HTMLElement, MeshEntry>;
  recomputeAutoCenter: () => void;
}

const RENDER_OVERRIDE_KEYS = [
  "textureLighting",
  "textureQuality",
  "textureLeafSizing",
  "textureImageRendering",
  "textureBackend",
  "textureProjection",
  "seamBleed",
] as const;

function buildStableTopologyOptions(
  ctx: SceneContext,
  entry: MeshEntry,
  options: InternalSetPolygonsOptions | undefined,
  solidPaintDefaults: SolidPaintDefaults,
  colorFrame: number,
  defaultFreezeFrames?: number,
) {
  return {
    ...resolveMeshRenderOptions(ctx, entry),
    solidPaintDefaults,
    optimizeStableTriangleStyle: true,
    stableTriangleDebug: options?.stableTriangleDebug,
    stableTriangleUpdateMode: options?.stableTriangleUpdateMode,
    stableTriangleColorPolicy: options?.stableTriangleColorPolicy,
    stableTriangleColorSteps: options?.stableTriangleColorSteps,
    stableTriangleColorFreezeFrames: options?.stableTriangleColorFreezeFrames ?? defaultFreezeFrames,
    stableTriangleColorBudget: options?.stableTriangleColorBudget,
    stableTriangleColorMaxAge: options?.stableTriangleColorMaxAge,
    stableTriangleColorMaxStep: options?.stableTriangleColorMaxStep,
    stableTriangleMatrixDecimals: options?.stableTriangleMatrixDecimals,
    stableTriangleColorFrame: colorFrame,
  } as Parameters<typeof updatePolygonsWithStableTopology>[2] &
    Parameters<typeof updateStableTriangleFrame>[3] & {
      optimizeStableTriangleStyle: boolean;
      stableTriangleDebug?: "transform-only" | "plan-only";
      stableTriangleUpdateMode?: "full" | "transform-only" | "color-only";
      stableTriangleColorPolicy?: "cadence" | "adaptive";
      stableTriangleColorSteps?: number;
      stableTriangleColorFreezeFrames?: number;
      stableTriangleColorBudget?: number;
      stableTriangleColorMaxAge?: number;
      stableTriangleColorMaxStep?: number;
      stableTriangleMatrixDecimals?: number;
      stableTriangleColorFrame?: number;
    };
}

export function addSceneMeshEntry(
  ctx: SceneContext,
  deps: AddSceneMeshDeps,
  parseResult: ParseResult,
  transformIn: PolyMeshTransform = {},
): PolyMeshHandle {
  const { sceneEl, meshes } = ctx;
  const { meshByElement, recomputeAutoCenter } = deps;
  const renderEntry = (entry: MeshEntry, lightDirectionOverride?: Vec3) =>
    renderSceneEntry(ctx, entry, lightDirectionOverride);

  const mountDoc = sceneEl.ownerDocument ?? document;
  const adoptedWrapper = !!transformIn.wrapper;
  const isSceneRootWrapper = transformIn.wrapper === sceneEl;
  const wrapper = transformIn.wrapper ?? mountDoc.createElement("div");
  if (adoptedWrapper) {
    if (!isSceneRootWrapper) wrapper.classList.add("polycss-mesh");
  } else {
    wrapper.className = "polycss-mesh";
  }
  const autoMeshId = `polycss-mesh-${ctx.meshAutoCounter.next++}`;
  if (!isSceneRootWrapper) {
    if (transformIn.id) wrapper.setAttribute("data-poly-mesh-id", transformIn.id);
    wrapper.setAttribute("data-poly-mesh-index", autoMeshId);
  }

  let transform: PolyMeshTransform = { ...transformIn };
  let mergeOnUpdate = transformIn.merge !== false;
  let stableDomOnUpdate = !!transformIn.stableDom;
  let autoCenterOnUpdate = !!transformIn.autoCenter;
  let polygonUpdateVersion = 0;
  const css = buildMeshTransform(transform);
  if (!isSceneRootWrapper && css) wrapper.style.transform = css;

  const preparePolygons = (polygons: Polygon[], merge: boolean): Polygon[] => {
    const centered = autoCenterOnUpdate ? recenterPolygons(polygons) : polygons;
    if (parseResult.voxelSource) return centered;
    if (merge) return optimizeMeshPolygons(centered, { meshResolution: transform.meshResolution });
    return centered;
  };
  const sourcePolygons = preparePolygons(parseResult.polygons, mergeOnUpdate);

  let bboxCenterCssCache: Vec3 | null = null;
  let entryRef: MeshEntry | null = null;

  function reapplyWrapperTransform(): void {
    if (isSceneRootWrapper) return;
    const nextCss = buildMeshTransform(transform);
    wrapper.style.transform = nextCss ?? "";
  }

  function applyTransformOrigin(polygons: Polygon[]): void {
    if (polygons.length === 0) {
      bboxCenterCssCache = null;
      if (entryRef) entryRef.bboxCenterCss = null;
      reapplyWrapperTransform();
      return;
    }
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const poly of polygons) {
      for (const v of poly.vertices) {
        if (v[0] < minX) minX = v[0];
        if (v[0] > maxX) maxX = v[0];
        if (v[1] < minY) minY = v[1];
        if (v[1] > maxY) maxY = v[1];
        if (v[2] < minZ) minZ = v[2];
        if (v[2] > maxZ) maxZ = v[2];
      }
    }
    if (!Number.isFinite(minX)) {
      bboxCenterCssCache = null;
      if (entryRef) entryRef.bboxCenterCss = null;
      reapplyWrapperTransform();
      return;
    }
    // World→CSS axis remap (matches polygonGeometry / autoCenter).
    const cssX = ((minY + maxY) / 2) * DEFAULT_TILE;
    const cssY = ((minX + maxX) / 2) * DEFAULT_TILE;
    const cssZ = ((minZ + maxZ) / 2) * DEFAULT_TILE;
    bboxCenterCssCache = [cssX, cssY, cssZ];
    if (entryRef) entryRef.bboxCenterCss = bboxCenterCssCache;
    reapplyWrapperTransform();
  }

  applyTransformOrigin(sourcePolygons);

  if (!adoptedWrapper) sceneEl.appendChild(wrapper);

  const entry: MeshEntry = {
    handle: undefined as unknown as PolyMeshHandle,
    wrapper,
    adoptedWrapper,
    ownedNodes: new Set(),
    parseResult,
    rendered: [],
    renderedByPolygonIndex: [],
    shadowRendered: [],
    polygons: sourcePolygons,
    voxelSource: parseResult.voxelSource,
    disposed: false,
    stableDom: stableDomOnUpdate,
    autoCenter: autoCenterOnUpdate,
    atomicAtlas: !!transformIn.atomicAtlas,
    onFrameReady: transformIn.onFrameReady,
    atomicSwapVersion: 0,
    renderOverrides: {
      textureLighting: transformIn.textureLighting,
      textureQuality: transformIn.textureQuality,
      textureLeafSizing: transformIn.textureLeafSizing,
      textureImageRendering: transformIn.textureImageRendering,
      textureBackend: transformIn.textureBackend,
      textureProjection: transformIn.textureProjection,
      seamBleed: transformIn.seamBleed,
    },
    hasBuckets: false,
    skipBucketNormalCleanupOnce: false,
    excludeFromAutoCenter: !!transformIn.excludeFromAutoCenter,
    castShadow: !!transformIn.castShadow,
    bboxCenterCss: bboxCenterCssCache,
    receiveShadow: !!transformIn.receiveShadow,
    shadowDefinition: transformIn.shadowDefinition,
    cameraCullGroups: [],
    cameraCullSignature: "",
    lightOverrideSignature: "clear",
    stableTriangleColorFrame: 0,
    solidLightingPreviewPrepared: false,
    solidLightingPreviewActive: false,
    bakedRotation: (transformIn.rotation ? [...transformIn.rotation] : [0, 0, 0]) as Vec3,
    autoMeshId,
    rebakeInFlight: false,
    rebakeQueued: false,
    rebakeQueuedLightDir: undefined,
    textureReadyPromise: TEXTURES_READY,
  };

  let currentTriangleFrame: PolyAnimationTriangleFrame | null = null;
  let currentTriangleFrameVersion = 0;
  let materializedTriangleFrameVersion = -1;
  let materializedTriangleFramePolygons: Polygon[] | null = null;

  function clearCurrentTriangleFrame(): void {
    currentTriangleFrame = null;
    materializedTriangleFramePolygons = null;
    materializedTriangleFrameVersion = -1;
  }

  function currentPolygons(): Polygon[] {
    const frame = currentTriangleFrame;
    if (!frame || frame.polygonCount !== entry.polygons.length) return entry.polygons;
    if (
      materializedTriangleFramePolygons &&
      materializedTriangleFrameVersion === currentTriangleFrameVersion
    ) {
      return materializedTriangleFramePolygons;
    }
    const values = frame.vertices;
    const out: Polygon[] = new Array(frame.polygonCount);
    for (let polygonIndex = 0; polygonIndex < frame.polygonCount; polygonIndex++) {
      const base = entry.polygons[polygonIndex]!;
      const offset = polygonIndex * 9;
      out[polygonIndex] = {
        ...base,
        color: frame.colors?.[polygonIndex] ?? base.color,
        vertices: [
          [values[offset]!, values[offset + 1]!, values[offset + 2]!] as Vec3,
          [values[offset + 3]!, values[offset + 4]!, values[offset + 5]!] as Vec3,
          [values[offset + 6]!, values[offset + 7]!, values[offset + 8]!] as Vec3,
        ],
      };
    }
    materializedTriangleFramePolygons = out;
    materializedTriangleFrameVersion = currentTriangleFrameVersion;
    return out;
  }

  function applyStableTopologyUpdate(
    options: InternalSetPolygonsOptions | undefined,
    shouldRecomputeAutoCenter: boolean,
  ): boolean {
    const colorOnlyStableTriangleUpdate = options?.stableTriangleUpdateMode === "color-only";
    entry.stableTriangleColorFrame++;
    const shouldSkipTransformOrigin = entry.stableDom && !shouldRecomputeAutoCenter;
    if (!shouldSkipTransformOrigin) applyTransformOrigin(entry.polygons);
    if (entry.stableDom && !entry.hasBuckets) {
      const renderOptions = resolveMeshRenderOptions(ctx, entry);
      const allStableTriangles =
        entry.rendered.length === entry.polygons.length &&
        entry.rendered.every((item) => item.kind === "triangle");
      const optimizeStableTopology = entry.stableDom && !shouldRecomputeAutoCenter;
      const solidPaintDefaults = allStableTriangles || optimizeStableTopology
        ? {}
        : getSolidPaintDefaults(entry.polygons, renderOptions);
      if (!allStableTriangles) applySolidPaintVars(entry.wrapper, solidPaintDefaults);
      const stableTopologyOptions = buildStableTopologyOptions(
        ctx,
        entry,
        options,
        solidPaintDefaults,
        entry.stableTriangleColorFrame,
      );
      if (
        updatePolygonsWithStableTopology(
          entry.rendered,
          entry.polygons,
          stableTopologyOptions,
        )
      ) {
        if (!colorOnlyStableTriangleUpdate) {
          recomputeCameraCullGroups(entry);
          syncMountedRenderedForCameraChange(ctx, entry, true);
          if (shouldRecomputeAutoCenter) recomputeAutoCenter();
        }
        return true;
      }
    }
    if (shouldSkipTransformOrigin) applyTransformOrigin(entry.polygons);
    return false;
  }

  const handle: InternalPolyMeshHandle = {
    get polygons() { return currentPolygons(); },
    set polygons(polygons: Polygon[]) {
      clearCurrentTriangleFrame();
      entry.polygons = polygons;
    },
    element: wrapper,
    get id() { return transform.id; },
    get transform() { return transform; },
    remove() {
      polygonUpdateVersion++;
      entry.atomicSwapVersion++;
      if (!entry.adoptedWrapper && wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
      clearRendered(ctx, entry);
      meshes.delete(entry);
      meshByElement.delete(wrapper);
      clearReceiverShadowCache(ctx, entry);
      clearCasterItemsCache(ctx, entry);
      recomputeAutoCenter();
      recomputeShadowGround(ctx);
    },
    setPolygons(polygons: Polygon[], options?: InternalSetPolygonsOptions) {
      polygonUpdateVersion++;
      mergeOnUpdate = options?.merge ?? mergeOnUpdate;
      stableDomOnUpdate = options?.stableDom ?? stableDomOnUpdate;
      entry.stableDom = stableDomOnUpdate;
      entry.voxelSource = undefined;
      entry.polygons = preparePolygons(polygons, mergeOnUpdate);
      clearCasterItemsCache(ctx, entry);
      clearReceiverShadowCache(ctx, entry);
      clearCurrentTriangleFrame();
      handle.polygons = entry.polygons;
      const shouldRecomputeAutoCenter = options?.recomputeAutoCenter ?? true;
      maybeEmitAnimationShadow(ctx, entry);
      if (applyStableTopologyUpdate(options, shouldRecomputeAutoCenter)) return;
      if (entry.atomicAtlas && (entry.rendered.length > 0 || entry.voxelRenderer)) {
        renderEntryAtomic(ctx, entry);
      } else {
        renderEntry(entry);
      }
      if (shouldRecomputeAutoCenter) recomputeAutoCenter();
    },
    [POLY_ANIMATION_TRIANGLE_FRAME_TARGET](
      frame: PolyAnimationTriangleFrame,
      options?: InternalSetPolygonsOptions,
    ) {
      const nextMergeOnUpdate = options?.merge ?? mergeOnUpdate;
      const nextStableDomOnUpdate = options?.stableDom ?? stableDomOnUpdate;
      if (
        !frame.solidTriangles ||
        !nextStableDomOnUpdate ||
        nextMergeOnUpdate ||
        transformIn.meshResolution !== undefined ||
        entry.hasBuckets ||
        frame.polygonCount !== entry.polygons.length ||
        frame.vertices.length < frame.polygonCount * 9 ||
        entry.rendered.length !== frame.polygonCount
      ) {
        return false;
      }
      for (let i = 0; i < entry.rendered.length; i++) {
        const rendered = entry.rendered[i];
        const polygon = entry.polygons[i];
        if (
          rendered?.kind !== "triangle" ||
          rendered.polygonIndex !== i ||
          !polygon ||
          polygon.vertices.length !== 3 ||
          polygon.texture ||
          polygon.material?.texture
        ) {
          return false;
        }
      }

      const shouldRecomputeAutoCenter = options?.recomputeAutoCenter ?? true;
      if (!shouldRecomputeAutoCenter) {
        const colorFrame = entry.stableTriangleColorFrame + 1;
        // Triangle-frame animation updates transforms directly; pin baked
        // color unless an internal caller opts into color refresh.
        const stableTopologyOptions = buildStableTopologyOptions(
          ctx,
          entry,
          options,
          {},
          colorFrame,
          0,
        );
        if (
          updateStableTriangleFrame(
            entry.rendered,
            entry.polygons,
            frame,
            stableTopologyOptions,
          )
        ) {
          polygonUpdateVersion++;
          mergeOnUpdate = nextMergeOnUpdate;
          stableDomOnUpdate = nextStableDomOnUpdate;
          entry.stableDom = stableDomOnUpdate;
          entry.voxelSource = undefined;
          entry.stableTriangleColorFrame = colorFrame;
          if (ctx.shadowSvgState.groundTranslateAnchor?.caster === entry) {
            ctx.shadowSvgState.groundTranslateAnchor = null;
          }
          currentTriangleFrame = frame;
          currentTriangleFrameVersion++;
          materializedTriangleFramePolygons = null;
          materializedTriangleFrameVersion = -1;
          if (canDomCullCamera(entry)) {
            recomputeCameraCullGroups(entry);
            syncMountedRenderedForCameraChange(ctx, entry, true);
          } else {
            syncCameraCullSignature(ctx, entry);
          }
          return true;
        }
      }

      polygonUpdateVersion++;
      mergeOnUpdate = nextMergeOnUpdate;
      stableDomOnUpdate = nextStableDomOnUpdate;
      entry.stableDom = stableDomOnUpdate;
      entry.voxelSource = undefined;
      if (ctx.shadowSvgState.groundTranslateAnchor?.caster === entry) {
        ctx.shadowSvgState.groundTranslateAnchor = null;
      }

      const values = frame.vertices;
      for (let polygonIndex = 0; polygonIndex < frame.polygonCount; polygonIndex++) {
        const polygon = entry.polygons[polygonIndex]!;
        const color = frame.colors?.[polygonIndex];
        if (color) polygon.color = color;
        const vertices = polygon.vertices;
        const offset = polygonIndex * 9;
        vertices[0]![0] = values[offset]!;
        vertices[0]![1] = values[offset + 1]!;
        vertices[0]![2] = values[offset + 2]!;
        vertices[1]![0] = values[offset + 3]!;
        vertices[1]![1] = values[offset + 4]!;
        vertices[1]![2] = values[offset + 5]!;
        vertices[2]![0] = values[offset + 6]!;
        vertices[2]![1] = values[offset + 7]!;
        vertices[2]![2] = values[offset + 8]!;
      }
      clearCurrentTriangleFrame();
      handle.polygons = entry.polygons;
      return applyStableTopologyUpdate(options, shouldRecomputeAutoCenter);
    },
    updatePolygon(target: Polygon | number, partial: Partial<Polygon>) {
      let idx = typeof target === "number" ? target : entry.polygons.indexOf(target);
      if (idx < 0 && typeof target !== "number" && currentTriangleFrame) {
        idx = currentPolygons().indexOf(target);
      }
      if (idx < 0 || idx >= entry.polygons.length) return;
      clearCurrentTriangleFrame();
      entry.voxelSource = undefined;
      if ("vertices" in partial && (entry.castShadow || entry.receiveShadow)) {
        entry.polygons = entry.polygons.slice();
        clearCasterItemsCache(ctx, entry);
        clearReceiverShadowCache(ctx, entry);
      }
      Object.assign(entry.polygons[idx], partial);
      const partialKeys = Object.keys(partial);
      if (tryUpdatePolygonLeafOnly(ctx, entry, idx, partialKeys)) {
        return;
      }
      renderEntry(entry);
    },
    setTransform(t: Partial<PolyMeshTransform>) {
      const hasOwn = (key: string): boolean => Object.prototype.hasOwnProperty.call(t, key);
      const prevCastShadow = entry.castShadow;
      const prevReceiveShadow = entry.receiveShadow;
      const prevShadowDef = entry.shadowDefinition;
      const prevExclude = entry.excludeFromAutoCenter;
      const prevPosition = transform.position;
      const prevRotation = transform.rotation;
      const prevScale = transform.scale;
      if (hasOwn("castShadow")) entry.castShadow = !!t.castShadow;
      if (hasOwn("receiveShadow")) entry.receiveShadow = !!t.receiveShadow;
      if (hasOwn("shadowDefinition")) entry.shadowDefinition = t.shadowDefinition;
      if (hasOwn("excludeFromAutoCenter")) entry.excludeFromAutoCenter = !!t.excludeFromAutoCenter;
      if (hasOwn("autoCenter")) {
        autoCenterOnUpdate = !!t.autoCenter;
        entry.autoCenter = autoCenterOnUpdate;
      }
      if (hasOwn("atomicAtlas")) entry.atomicAtlas = !!t.atomicAtlas;
      if (hasOwn("onFrameReady")) entry.onFrameReady = t.onFrameReady;
      let renderOverrideChanged = false;
      for (const key of RENDER_OVERRIDE_KEYS) {
        if (Object.prototype.hasOwnProperty.call(t, key) && !Object.is(entry.renderOverrides[key], t[key])) {
          (entry.renderOverrides as Record<string, unknown>)[key] = t[key];
          renderOverrideChanged = true;
        }
      }
      transform = { ...transform, ...t };
      const positionChanged = !vec3Equal(prevPosition, transform.position);
      const rotationChanged = !vec3Equal(prevRotation, transform.rotation);
      const scaleChanged = !scaleEqual(prevScale, transform.scale);
      if (!isSceneRootWrapper) {
        const css2 = buildMeshTransform(transform);
        wrapper.style.transform = css2 ?? "";
      }
      applyMeshLightVarOverride(ctx, entry, transform.rotation);
      if (renderOverrideChanged) {
        if (entry.atomicAtlas && (entry.rendered.length > 0 || entry.voxelRenderer)) {
          renderEntryAtomic(ctx, entry);
        } else {
          renderEntry(entry);
        }
      }
      if (rotationChanged) syncMountedRenderedForCameraChange(ctx, entry, true);
      if (entry.excludeFromAutoCenter !== prevExclude) recomputeAutoCenter();
      const castShadowChanged = entry.castShadow !== prevCastShadow;
      const receiveShadowChanged = entry.receiveShadow !== prevReceiveShadow;
      const shadowDefChanged = !Object.is(entry.shadowDefinition, prevShadowDef);
      const transformChanged = positionChanged || rotationChanged || scaleChanged;
      const participatesInShadows = entry.castShadow || entry.receiveShadow;

      if (castShadowChanged && entry.voxelSource) renderEntry(entry);
      if (receiveShadowChanged && !entry.receiveShadow) disposeReceiverShadowMounts(entry);

      const needsFullShadowEmit =
        castShadowChanged ||
        receiveShadowChanged ||
        (shadowDefChanged && participatesInShadows) ||
        ((rotationChanged || scaleChanged) && participatesInShadows);

      if (needsFullShadowEmit) {
        const groundEmitted =
          (castShadowChanged || receiveShadowChanged || transformChanged) &&
          recomputeShadowGround(ctx);
        if (!groundEmitted) {
          invalidateShadowLightCache(ctx);
          emitSceneShadows(ctx);
        }
      } else if (positionChanged && participatesInShadows) {
        if (renderOverrideChanged || !tryTranslateGroundShadow(ctx, entry)) {
          if (!recomputeShadowGround(ctx)) {
            invalidateShadowLightCache(ctx);
            emitSceneShadows(ctx);
          }
        }
      }
    },
    dispose() {
      if (entry.disposed) return;
      entry.disposed = true;
      polygonUpdateVersion++;
      entry.atomicSwapVersion++;
      if (!entry.adoptedWrapper && wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
      clearRendered(ctx, entry);
      try { parseResult.dispose(); } catch { /* ignore */ }
      meshes.delete(entry);
      meshByElement.delete(wrapper);
      clearReceiverShadowCache(ctx, entry);
      clearCasterItemsCache(ctx, entry);
      recomputeAutoCenter();
      const prevGround = ctx.shadowSvgState.currentGroundCssZ;
      recomputeShadowGround(ctx);
      if ((entry.castShadow || entry.receiveShadow) && ctx.shadowSvgState.currentGroundCssZ === prevGround) {
        invalidateShadowLightCache(ctx);
        emitSceneShadows(ctx);
      }
    },
    rebakeAtlas() {
      entry.bakedRotation = (transform.rotation ? [...transform.rotation] : [0, 0, 0]) as Vec3;
      const worldDir = ctx.options.current.directionalLight?.direction;
      const localLightDir = worldDir
        ? inverseRotateVec3(worldDir as Vec3, entry.bakedRotation)
        : undefined;
      requestRebakeAtlas(ctx, entry, renderEntry, localLightDir);
    },
    whenTexturesReady() { return entry.textureReadyPromise; },
    getPosition() { return transform.position; },
    getRotation() { return transform.rotation; },
    getScale() { return transform.scale; },
    getPolygons() { return handle.polygons; },
  };

  entry.handle = handle;
  entryRef = entry;
  if (!isSceneRootWrapper) meshByElement.set(wrapper, entry);
  meshes.add(entry);
  renderEntry(entry);
  applyMeshLightVarOverride(ctx, entry, transform.rotation);
  recomputeAutoCenter();
  recomputeShadowGround(ctx);
  return handle;
}
