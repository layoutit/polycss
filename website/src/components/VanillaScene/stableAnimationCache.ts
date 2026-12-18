import { useEffect, type RefObject } from "react";
import type { Polygon } from "@layoutit/polycss-react";
import type { PolyMeshHandle as VanillaPolyMeshHandle } from "@layoutit/polycss";

const ANIMATION_STABLE_TRIANGLE_COLOR_POLICY = "cadence";
const ANIMATION_STABLE_TRIANGLE_COLOR_FREEZE_FRAMES = 0;
const ANIMATION_TRANSFORM_CACHE_FRAMES = 60;

interface StableTriangleTransformFrameItem {
  transform: string;
  visibility: string;
}

interface StableTriangleTransformCache {
  frames: Array<StableTriangleTransformFrameItem[] | undefined>;
  leaves: HTMLElement[] | null;
  leafCount: number;
  filled: number;
  disabled: boolean;
  canRefreshColor: boolean;
  triSize: string;
  lastAppliedFrameIndex: number;
}

function createStableTriangleTransformCache(): StableTriangleTransformCache {
  return {
    frames: Array.from({ length: ANIMATION_TRANSFORM_CACHE_FRAMES }),
    leaves: null,
    leafCount: 0,
    filled: 0,
    disabled: false,
    canRefreshColor: false,
    triSize: "",
    lastAppliedFrameIndex: -1,
  };
}

function resetStableTriangleTransformCache(cache: StableTriangleTransformCache): void {
  cache.frames.fill(undefined);
  cache.leaves = null;
  cache.leafCount = 0;
  cache.filled = 0;
  cache.canRefreshColor = false;
  cache.triSize = "";
  cache.lastAppliedFrameIndex = -1;
}

function directStableAnimationLeaves(handle: VanillaPolyMeshHandle): HTMLElement[] {
  return Array.from(handle.element.querySelectorAll<HTMLElement>(":scope > u,:scope > s"));
}

function captureStableTriangleTransformFrame(
  handle: VanillaPolyMeshHandle,
  cache: StableTriangleTransformCache,
  frameIndex: number,
): void {
  if (cache.disabled) return;
  const leaves = directStableAnimationLeaves(handle);
  const expectedCount = handle.polygons.length;
  if (expectedCount <= 0 || leaves.length !== expectedCount) {
    cache.disabled = true;
    resetStableTriangleTransformCache(cache);
    return;
  }
  const canRefreshColor = leaves.every((leaf) => leaf.tagName === "U");
  const triSize = leaves[0]?.style.getPropertyValue("--polycss-tri-size").trim() ?? "";
  if (
    cache.leafCount !== 0 &&
    (
      leaves.length !== cache.leafCount ||
      cache.canRefreshColor !== canRefreshColor ||
      cache.triSize !== triSize
    )
  ) {
    resetStableTriangleTransformCache(cache);
  }
  cache.leaves = leaves;
  cache.leafCount = leaves.length;
  cache.canRefreshColor = canRefreshColor;
  cache.triSize = triSize;
  if (!cache.frames[frameIndex]) cache.filled += 1;
  cache.frames[frameIndex] = leaves.map((leaf) => ({
    transform: leaf.style.transform || "none",
    visibility: leaf.style.visibility === "hidden" ? "hidden" : "",
  }));
  cache.lastAppliedFrameIndex = frameIndex;
}

function applyStableTriangleTransformFrame(
  handle: VanillaPolyMeshHandle,
  cache: StableTriangleTransformCache,
  frameIndex: number,
): boolean {
  if (cache.disabled) return false;
  const frame = cache.frames[frameIndex];
  if (!frame) return false;
  if (
    cache.lastAppliedFrameIndex === frameIndex &&
    cache.leaves &&
    cache.leafCount === frame.length
  ) {
    return true;
  }
  const leaves = cache.leaves ?? directStableAnimationLeaves(handle);
  const triSize = leaves[0]?.style.getPropertyValue("--polycss-tri-size").trim() ?? "";
  if (leaves.length !== frame.length || cache.triSize !== triSize) {
    resetStableTriangleTransformCache(cache);
    return false;
  }
  const previousFrame = cache.lastAppliedFrameIndex >= 0
    ? cache.frames[cache.lastAppliedFrameIndex]
    : undefined;
  cache.leaves = leaves;
  cache.leafCount = leaves.length;
  for (let i = 0; i < leaves.length; i += 1) {
    const leaf = leaves[i];
    const next = frame[i];
    const previous = previousFrame?.[i];
    if (previous?.transform !== next.transform) {
      leaf.style.transform = next.transform;
    }
    if (previous?.visibility !== next.visibility) {
      leaf.style.visibility = next.visibility;
    }
  }
  cache.lastAppliedFrameIndex = frameIndex;
  return true;
}

function animationCacheFrameIndex(
  timeSeconds: number,
  durationSeconds: number,
): number {
  const duration = Math.max(0.001, durationSeconds);
  const localTime = ((timeSeconds % duration) + duration) % duration;
  return Math.floor(
    (localTime / duration) * ANIMATION_TRANSFORM_CACHE_FRAMES,
  ) % ANIMATION_TRANSFORM_CACHE_FRAMES;
}

export function useVanillaAnimationLoop({
  meshHandleRef,
  animationPausedRef,
  animationTimeScaleRef,
  animationKey,
  animationDurationSeconds,
  animationFrameFactory,
  textureLighting,
  shadowFollowAnimation,
  stableDomForMesh,
}: {
  meshHandleRef: RefObject<VanillaPolyMeshHandle | null>;
  animationPausedRef: RefObject<boolean>;
  animationTimeScaleRef: RefObject<number>;
  animationKey?: string;
  animationDurationSeconds?: number;
  animationFrameFactory?: (timeSeconds: number) => Polygon[];
  textureLighting: "baked" | "dynamic";
  shadowFollowAnimation: boolean;
  stableDomForMesh: boolean;
}): void {
  useEffect(() => {
    if (!animationFrameFactory || !animationKey) return;
    let raf = 0;
    let last = performance.now();
    let elapsedSeconds = 0;
    let sampledSeconds: number | null = null;
    let animationFrameCount = 0;
    let lastAnimatedPolygonCount = 0;
    const transformCache =
      stableDomForMesh &&
        textureLighting === "baked" &&
        !shadowFollowAnimation &&
        typeof animationDurationSeconds === "number" &&
        animationDurationSeconds > 0
        ? createStableTriangleTransformCache()
        : null;

    const tick = (now: number) => {
      const deltaSeconds = Math.max(0, (now - last) / 1000);
      last = now;
      if (!animationPausedRef.current) {
        elapsedSeconds += deltaSeconds * animationTimeScaleRef.current;
      }
      const handle = meshHandleRef.current;
      if (handle && sampledSeconds !== elapsedSeconds) {
        sampledSeconds = elapsedSeconds;
        animationFrameCount += 1;
        const debugTarget = window as unknown as {
          __polycssGalleryAnimationSamples?: Array<{
            t: number;
            sampleMs: number;
            setPolygonsMs: number;
            polygons: number;
            transformCacheHit?: boolean;
            transformCacheFilled?: number;
            transformCacheMs?: number;
          }>;
          __polycssStableTriangleDebug?: "transform-only" | "plan-only";
        };
        const stableTriangleDebug = debugTarget.__polycssStableTriangleDebug;
        const setPolygonsOptions = {
          merge: false,
          stableDom: true,
          recomputeAutoCenter: false,
          ...(stableTriangleDebug === "transform-only" || stableTriangleDebug === "plan-only"
            ? { stableTriangleDebug }
            : {}),
          stableTriangleColorPolicy: ANIMATION_STABLE_TRIANGLE_COLOR_POLICY,
          stableTriangleColorFreezeFrames: ANIMATION_STABLE_TRIANGLE_COLOR_FREEZE_FRAMES,
        } satisfies Parameters<VanillaPolyMeshHandle["setPolygons"]>[1] & {
          stableTriangleDebug?: "transform-only" | "plan-only";
          stableTriangleUpdateMode?: "full" | "transform-only" | "color-only";
          stableTriangleColorPolicy: "cadence" | "adaptive";
          stableTriangleColorFreezeFrames: number;
        };
        const canUseTransformCache =
          transformCache &&
          !transformCache.disabled &&
          !stableTriangleDebug &&
          animationDurationSeconds !== undefined;
        const frameIndex = canUseTransformCache
          ? animationCacheFrameIndex(elapsedSeconds, animationDurationSeconds)
          : -1;
        const shouldRefreshColor =
          canUseTransformCache &&
          transformCache.canRefreshColor &&
          ANIMATION_STABLE_TRIANGLE_COLOR_FREEZE_FRAMES > 0 &&
          animationFrameCount % ANIMATION_STABLE_TRIANGLE_COLOR_FREEZE_FRAMES === 0;
        const samples = debugTarget.__polycssGalleryAnimationSamples;
        let sampleMs = 0;
        let setPolygonsMs = 0;
        let transformCacheMs = 0;
        let transformCacheHit = false;
        if (canUseTransformCache) {
          const cacheStart = samples ? performance.now() : 0;
          transformCacheHit = applyStableTriangleTransformFrame(
            handle,
            transformCache,
            frameIndex,
          );
          transformCacheMs = samples ? performance.now() - cacheStart : 0;
        }
        if (transformCacheHit && shouldRefreshColor) {
          const sampleStart = samples ? performance.now() : 0;
          const animatedPolygons = animationFrameFactory(elapsedSeconds);
          sampleMs = samples ? performance.now() - sampleStart : 0;
          lastAnimatedPolygonCount = animatedPolygons.length;
          const setStart = samples ? performance.now() : 0;
          handle.setPolygons(animatedPolygons, {
            ...setPolygonsOptions,
            stableTriangleUpdateMode: "color-only",
          } as Parameters<VanillaPolyMeshHandle["setPolygons"]>[1]);
          setPolygonsMs = samples ? performance.now() - setStart : 0;
        } else if (!transformCacheHit) {
          const sampleStart = samples ? performance.now() : 0;
          const animatedPolygons = animationFrameFactory(elapsedSeconds);
          sampleMs = samples ? performance.now() - sampleStart : 0;
          lastAnimatedPolygonCount = animatedPolygons.length;
          const setStart = samples ? performance.now() : 0;
          handle.setPolygons(animatedPolygons, setPolygonsOptions);
          setPolygonsMs = samples ? performance.now() - setStart : 0;
          if (canUseTransformCache) {
            captureStableTriangleTransformFrame(handle, transformCache, frameIndex);
          }
        }
        if (samples) {
          samples.push({
            t: now,
            sampleMs,
            setPolygonsMs,
            polygons: lastAnimatedPolygonCount,
            transformCacheHit,
            transformCacheFilled: transformCache?.filled,
            transformCacheMs,
          });
          if (samples.length > 1800) samples.splice(0, samples.length - 1800);
        }
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [
    meshHandleRef,
    animationPausedRef,
    animationTimeScaleRef,
    animationKey,
    animationFrameFactory,
    animationDurationSeconds,
    textureLighting,
    shadowFollowAnimation,
    stableDomForMesh,
  ]);
}
