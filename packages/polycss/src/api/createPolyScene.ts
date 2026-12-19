/**
 * createPolyScene — imperative scene API. The vanilla counterpart to
 * `<PolyScene>` in React / Vue.
 *
 * Takes a host element + scene options and returns a `PolySceneHandle` whose
 * `add(parseResult, transform?)` mounts a mesh under the scene root and returns
 * a removable `PolyMeshHandle`.
 */
import type {
  ParseResult,
  Polygon,
  PolyPointLight,
  Vec3,
} from "@layoutit/polycss-core";
import { DEFAULT_SEAM_BLEED, computeSceneBbox } from "@layoutit/polycss-core";
import { writeCameraSnapshotAttrs } from "./cameraSnapshotAttrs";
import { injectPolyBaseStyles } from "../styles/styles";
import {
  applyMeshLightVarOverride,
  clearBakedSolidLightingPreview,
  commitBakedSolidLighting,
  previewBakedSolidLighting,
} from "./scene/bakedLighting";
import { shadowOptsEqual, strategiesEqual, vec3Equal } from "./scene/equality";
import type { MeshEntry } from "./scene/internalTypes";
import {
  BAKED_SOLID_PREVIEW_ACTIVE_VAR,
  applyDynamicLightVars,
  clearLightingVars,
} from "./scene/lightingVars";
import { addSceneMeshEntry } from "./scene/meshEntry";
import { syncMountedRenderedForCameraChange } from "./scene/mountSync";
import { effectiveTextureLighting } from "./scene/rebake";
import { renderSceneEntry } from "./scene/renderEntry";
import { createSceneContext, type SceneContext } from "./scene/sceneContext";
import { clearAllSceneShadows } from "./scene/shadowCache";
import {
  emitSceneShadows,
  invalidateShadowLightCache,
  recomputeShadowGround,
  syncShadowsForCameraChange,
} from "./scene/shadowOrchestrator";
import {
  applyCssZoomCompensation,
  buildSceneTransformFromCamera,
  effectiveCssZoom,
} from "./scene/transforms";
import type {
  PolyMeshHandle,
  PolyMeshTransform,
  PolySceneHandle,
  PolySceneOptions,
} from "./scene/types";

export type {
  PolyCameraControlTarget,
  PolyMeshHandle,
  PolyMeshTransform,
  PolySceneElements,
  PolySceneHandle,
  PolySceneOptions,
  PolyShadowOptions,
} from "./scene/types";

function normalizeSceneOptions<T extends Partial<Omit<PolySceneOptions, "camera">>>(options: T): T {
  if (!Object.prototype.hasOwnProperty.call(options, "seamBleed") || options.seamBleed !== undefined) {
    return options;
  }
  return { ...options, seamBleed: DEFAULT_SEAM_BLEED };
}

export function createPolyScene(
  host: HTMLElement,
  options: PolySceneOptions,
): PolySceneHandle {
  if (!host || typeof host.appendChild !== "function") {
    throw new Error("createPolyScene: host must be an HTMLElement");
  }
  if (!options?.camera) {
    throw new Error(
      "createPolyScene: a camera handle is required. " +
      "Use createPolyCamera({...}) or createPolyPerspectiveCamera({...}) and pass as { camera }."
    );
  }

  const camera = options.camera;
  const adoptedElements = !!options.elements;

  if (host.ownerDocument) injectPolyBaseStyles(host.ownerDocument);

  // Pinning `.polycss-scene` at top:50%/left:50% needs a positioned ancestor.
  // Force `position: relative` only if the host is still static.
  if (!adoptedElements && host.ownerDocument?.defaultView) {
    const computed = host.ownerDocument.defaultView.getComputedStyle(host);
    if (computed.position === "static") host.style.position = "relative";
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { camera: _cameraOption, elements: _elementsOption, ...nonCameraOptions } = options;
  let currentOptions: Omit<PolySceneOptions, "camera"> = normalizeSceneOptions({
    seamBleed: DEFAULT_SEAM_BLEED,
    ...nonCameraOptions,
  });
  const layoutScale = effectiveCssZoom(host);

  let autoCenterOffset: Vec3 = [0, 0, 0];
  let explicitCenterPolygons: readonly Polygon[] | null = null;

  const doc = host.ownerDocument ?? document;
  const cameraEl = options.elements ? options.elements.cameraEl : doc.createElement("div");
  cameraEl.classList.add("polycss-camera");
  applyCameraStyle(cameraEl);
  if (!adoptedElements) host.appendChild(cameraEl);

  const sceneEl = options.elements ? options.elements.sceneEl : doc.createElement("div");
  sceneEl.classList.add("polycss-scene");
  if (!adoptedElements) sceneEl.setAttribute("aria-hidden", "true");
  applySceneStyle(sceneEl, currentOptions);
  if (!adoptedElements) cameraEl.appendChild(sceneEl);

  const ctx: SceneContext = createSceneContext({
    host,
    doc,
    cameraEl,
    sceneEl,
    camera,
    layoutScale,
    options: currentOptions,
  });
  const meshes = ctx.meshes;
  const meshByElement = new WeakMap<HTMLElement, MeshEntry>();

  function applyCameraStyle(el: HTMLElement): void {
    writeCameraSnapshotAttrs(el, camera, { applyPerspective: true });
  }

  function applySceneStyle(el: HTMLElement, opts: Omit<PolySceneOptions, "camera">): void {
    applyCssZoomCompensation(el, layoutScale);
    el.style.transform = buildSceneTransformFromCamera(camera, autoCenterOffset, layoutScale);
    // Keep active baked-solid preview lighting vars intact during manual-policy
    // setOptions calls (e.g. light-drag shadow updates or autoCenter toggles)
    // unless setOptions explicitly cleared the preview first.
    if (
      (opts.textureLighting ?? "baked") === "dynamic" ||
      el.style.getPropertyValue(BAKED_SOLID_PREVIEW_ACTIVE_VAR) !== "1"
    ) {
      applyDynamicLightVars(el, opts);
    }
  }

  function applySceneCameraTransform(el: HTMLElement): void {
    el.style.transform = buildSceneTransformFromCamera(camera, autoCenterOffset, layoutScale);
  }

  function renderEntry(entry: MeshEntry, lightDirectionOverride?: Vec3): void {
    renderSceneEntry(ctx, entry, lightDirectionOverride);
  }

  function recomputeAutoCenter(): void {
    const prev = autoCenterOffset;
    let next: Vec3 = [0, 0, 0];
    if (currentOptions.autoCenter) {
      const all: Polygon[] = [];
      if (currentOptions.autoCenterSource === "explicit") {
        if (explicitCenterPolygons && explicitCenterPolygons.length > 0) {
          all.push(...explicitCenterPolygons);
        }
      } else {
        for (const m of meshes) {
          if (!m.disposed && !m.excludeFromAutoCenter) all.push(...m.polygons);
        }
      }
      if (all.length > 0) {
        const bbox = computeSceneBbox(all);
        next = [
          (bbox.min[0] + bbox.max[0]) / 2,
          (bbox.min[1] + bbox.max[1]) / 2,
          (bbox.min[2] + bbox.max[2]) / 2,
        ];
      }
    }
    if (prev[0] === next[0] && prev[1] === next[1] && prev[2] === next[2]) return;
    autoCenterOffset = next;
    ctx.autoCenter.offset = next;
    applySceneStyle(sceneEl, currentOptions);
    currentOptions.onAutoCenterOffsetChange?.(next);
  }

  const meshDeps = { meshByElement, recomputeAutoCenter };

  function add(parseResult: ParseResult, transformIn: PolyMeshTransform = {}): PolyMeshHandle {
    return addSceneMeshEntry(ctx, meshDeps, parseResult, transformIn);
  }

  function setOptions(partial: Partial<Omit<PolySceneOptions, "camera">>): void {
    const hasOwn = (key: string): boolean => Object.prototype.hasOwnProperty.call(partial, key);
    const prevAutoCenter = !!currentOptions.autoCenter;
    const prevAutoCenterSource = currentOptions.autoCenterSource;
    const prevStrategies = currentOptions.strategies;
    const prevSeamBleed = currentOptions.seamBleed;
    const prevTextureQuality = currentOptions.textureQuality;
    const prevTextureLeafSizing = currentOptions.textureLeafSizing;
    const prevTextureImageRendering = currentOptions.textureImageRendering;
    const prevTextureBackend = currentOptions.textureBackend;
    const prevTextureProjection = currentOptions.textureProjection;
    const prevTextureLighting = currentOptions.textureLighting;
    const prevDirLight = currentOptions.directionalLight;
    const prevLightDir = prevDirLight?.direction;
    const prevDirIntensity = prevDirLight?.intensity;
    const prevDirColor = prevDirLight?.color;
    const prevAmbIntensity = currentOptions.ambientLight?.intensity;
    const prevAmbColor = currentOptions.ambientLight?.color;
    const prevShadow = currentOptions.shadow;
    const prevGroundShadowFallback = !!currentOptions.groundShadowFallback;
    const prevPointLights = currentOptions.pointLights;
    const normalizedPartial = normalizeSceneOptions(partial);
    currentOptions = { ...currentOptions, ...normalizedPartial };
    ctx.options.current = currentOptions;
    const nextAutoCenter = !!currentOptions.autoCenter;

    const strategiesChanged = hasOwn("strategies") &&
      !strategiesEqual(currentOptions.strategies, prevStrategies);
    const seamBleedChanged = hasOwn("seamBleed") &&
      normalizedPartial.seamBleed !== prevSeamBleed;
    const textureQualityChanged = hasOwn("textureQuality") &&
      currentOptions.textureQuality !== prevTextureQuality;
    const textureLeafSizingChanged = hasOwn("textureLeafSizing") &&
      normalizedPartial.textureLeafSizing !== prevTextureLeafSizing;
    const textureImageRenderingChanged = hasOwn("textureImageRendering") &&
      normalizedPartial.textureImageRendering !== prevTextureImageRendering;
    const textureBackendChanged = hasOwn("textureBackend") &&
      normalizedPartial.textureBackend !== prevTextureBackend;
    const textureProjectionChanged = hasOwn("textureProjection") &&
      normalizedPartial.textureProjection !== prevTextureProjection;
    const pointLightSig = (pls: PolyPointLight[] | undefined): string =>
      (pls ?? []).map((p) => `${p.position.join(",")}|${p.color ?? ""}|${p.intensity ?? 1}|${p.castShadow ? 1 : 0}`).join(";");
    const pointLightsChanged = hasOwn("pointLights") &&
      pointLightSig(currentOptions.pointLights) !== pointLightSig(prevPointLights);

    const fullRenderTriggered =
      strategiesChanged ||
      seamBleedChanged ||
      textureQualityChanged ||
      textureLeafSizingChanged ||
      textureImageRenderingChanged ||
      textureBackendChanged ||
      textureProjectionChanged ||
      pointLightsChanged;
    const textureLightingChanged = hasOwn("textureLighting") &&
      prevTextureLighting !== currentOptions.textureLighting;
    const nextDirLight = currentOptions.directionalLight;
    const directionalChanged = hasOwn("directionalLight") && (
      Boolean(prevDirLight) !== Boolean(nextDirLight) ||
      !vec3Equal(prevLightDir, nextDirLight?.direction) ||
      (prevDirIntensity ?? 1) !== (nextDirLight?.intensity ?? 1) ||
      (prevDirColor ?? "#ffffff") !== (nextDirLight?.color ?? "#ffffff")
    );
    const nextAmbLight = currentOptions.ambientLight;
    const ambientChanged = hasOwn("ambientLight") && (
      (prevAmbIntensity ?? 0.4) !== (nextAmbLight?.intensity ?? 0.4) ||
      (prevAmbColor ?? "#ffffff") !== (nextAmbLight?.color ?? "#ffffff")
    );
    const autoRebakeTriggered =
      !textureLightingChanged &&
      currentOptions.bakedLightPolicy === "auto" &&
      (directionalChanged || ambientChanged) &&
      !fullRenderTriggered;

    // Tear down any active baked-solid preview BEFORE applySceneStyle and
    // applyMeshLightVarOverride so stale preview --plr/--plg/--pli/--pai vars
    // on rotated wrappers are wiped cleanly before dynamic overrides run.
    if (fullRenderTriggered || textureLightingChanged || autoRebakeTriggered) {
      sceneEl.style.removeProperty(BAKED_SOLID_PREVIEW_ACTIVE_VAR);
      for (const entry of meshes) {
        if (entry.solidLightingPreviewActive || entry.solidLightingPreviewPrepared) {
          clearLightingVars(entry.wrapper);
          entry.lightOverrideSignature = "clear";
          entry.solidLightingPreviewActive = false;
          entry.solidLightingPreviewPrepared = false;
        }
      }
    }

    applySceneStyle(sceneEl, currentOptions);

    for (const entry of meshes) {
      applyMeshLightVarOverride(ctx, entry, entry.handle.transform.rotation);
    }

    if (fullRenderTriggered) {
      for (const entry of meshes) renderEntry(entry);
    }
    if (prevAutoCenter !== nextAutoCenter || prevAutoCenterSource !== currentOptions.autoCenterSource) {
      recomputeAutoCenter();
    }

    const nextShadow = currentOptions.shadow;
    if (prevShadow?.followAnimation && !nextShadow?.followAnimation && ctx.animationShadowTrailingTimer !== null) {
      clearTimeout(ctx.animationShadowTrailingTimer);
      ctx.animationShadowTrailingTimer = null;
    }
    const shadowAppearanceChanged = hasOwn("shadow") &&
      !shadowOptsEqual(
        prevShadow ? { ...prevShadow, followAnimation: false } : undefined,
        nextShadow ? { ...nextShadow, followAnimation: false } : undefined,
      );
    const groundShadowFallbackChanged = hasOwn("groundShadowFallback") &&
      !!currentOptions.groundShadowFallback !== prevGroundShadowFallback;
    const liftChanged = shadowAppearanceChanged && currentOptions.shadow?.lift !== prevShadow?.lift;
    const shadowReemitNeeded = directionalChanged || shadowAppearanceChanged ||
      groundShadowFallbackChanged || pointLightsChanged ||
      (ambientChanged && currentOptions.bakedLightPolicy === "auto");

    if (autoRebakeTriggered) {
      for (const entry of meshes) {
        if (effectiveTextureLighting(ctx, entry) !== "dynamic") {
          entry.handle.rebakeAtlas();
        }
      }
    }
    if (textureLightingChanged) {
      if (!fullRenderTriggered) {
        for (const entry of meshes) renderEntry(entry);
      }
      if (!recomputeShadowGround(ctx)) {
        invalidateShadowLightCache(ctx);
        emitSceneShadows(ctx);
      }
    } else if (shadowReemitNeeded) {
      if (shadowAppearanceChanged || directionalChanged || groundShadowFallbackChanged) {
        invalidateShadowLightCache(ctx);
      }
      if (!(liftChanged && recomputeShadowGround(ctx))) {
        emitSceneShadows(ctx, undefined, {
          progressive:
            (directionalChanged || pointLightsChanged) &&
            !shadowAppearanceChanged &&
            !groundShadowFallbackChanged,
        });
      }
    }
  }

  function getOptions(): Readonly<Omit<PolySceneOptions, "camera">> {
    return currentOptions;
  }

  function applyCamera(): void {
    applyCameraStyle(cameraEl);
    applySceneCameraTransform(sceneEl);
    for (const entry of meshes) syncMountedRenderedForCameraChange(ctx, entry);
    syncShadowsForCameraChange(ctx);
  }

  function listMeshes(): readonly PolyMeshHandle[] {
    const out: PolyMeshHandle[] = [];
    for (const entry of meshes) out.push(entry.handle);
    return out;
  }

  function whenTexturesReady(): Promise<void> {
    return Promise.all(Array.from(meshes, (entry) => entry.handle.whenTexturesReady())).then(() => undefined);
  }

  function findMeshByElement(el: Element | null): PolyMeshHandle | null {
    let cur: Element | null = el;
    while (cur) {
      if (cur instanceof HTMLElement) {
        const entry = meshByElement.get(cur);
        if (entry && !entry.disposed) return entry.handle;
        if (cur.classList.contains("polycss-mesh")) {
          return null;
        }
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function setCenterPolygons(polygons: readonly Polygon[] | null): void {
    explicitCenterPolygons = polygons;
    if (currentOptions.autoCenterSource === "explicit") recomputeAutoCenter();
  }

  function getAutoCenterOffset(): Vec3 {
    return autoCenterOffset;
  }

  function destroy(): void {
    if (ctx.shadowRefineTimer) { clearTimeout(ctx.shadowRefineTimer); ctx.shadowRefineTimer = null; }
    if (ctx.animationShadowTrailingTimer) {
      clearTimeout(ctx.animationShadowTrailingTimer);
      ctx.animationShadowTrailingTimer = null;
    }
    const snapshot = Array.from(meshes);
    for (const m of snapshot) {
      try { m.handle.dispose(); } catch { /* ignore */ }
    }
    clearAllSceneShadows(ctx);
    if (!adoptedElements && cameraEl.parentNode) cameraEl.parentNode.removeChild(cameraEl);
  }

  const handle = {
    add,
    setOptions,
    destroy,
    host,
    camera,
    cameraEl,
    sceneElement: sceneEl,
    applyCamera,
    getOptions,
    meshes: listMeshes,
    whenTexturesReady,
    findMeshByElement,
    setCenterPolygons,
    getAutoCenterOffset,
    previewBakedSolidLighting: (next: Parameters<typeof previewBakedSolidLighting>[1]) =>
      previewBakedSolidLighting(ctx, next),
    commitBakedSolidLighting: () => commitBakedSolidLighting(ctx, renderEntry),
    clearBakedSolidLightingPreview: () => clearBakedSolidLightingPreview(ctx),
  };
  return handle;
}
