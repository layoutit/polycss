import { useMemo, type RefObject } from "react";
import type { PolyMeshHandle as ReactPolyMeshHandle } from "@layoutit/polycss-react";
import { optimizeAnimatedMeshPolygons } from "@layoutit/polycss";
import { activeMeshResolution, type SceneOptionsState } from "../../types";
import type { LoadedModel } from "../types";
import { polygonHasTextureData, withSolidMaterials } from "../helpers/galleryDefaults";
import { ambientFromOptions, directionalFromOptions } from "../helpers/lighting";
import { dedupeAnimationClips } from "../helpers/animationClips";
import { useAnimationFrames, useScenePolygons } from "../hooks";

export interface UseGalleryRenderPipelineOptions {
  loaded: LoadedModel | null;
  selectedAnimation: string;
  sceneOptions: SceneOptionsState;
  defaultColor: string;
  metricsSprites: number;
  meshRef: RefObject<ReactPolyMeshHandle | null>;
}

export function useGalleryRenderPipeline({
  loaded,
  selectedAnimation,
  sceneOptions,
  defaultColor,
  metricsSprites,
  meshRef,
}: UseGalleryRenderPipelineOptions) {
  const directionalLight = useMemo(
    () => directionalFromOptions(sceneOptions),
    [
      sceneOptions.lightAzimuth,
      sceneOptions.lightElevation,
      sceneOptions.lightColor,
      sceneOptions.lightIntensity,
    ],
  );
  const ambientLight = useMemo(
    () => ambientFromOptions(sceneOptions),
    [sceneOptions.ambientColor, sceneOptions.ambientIntensity],
  );

  const animationClips = loaded?.animation?.clips ?? [];
  const selectableAnimationClips = useMemo(
    () => dedupeAnimationClips(animationClips),
    [animationClips],
  );
  const activeAnimation = useMemo(
    () => animationClips.find((clip) => String(clip.index) === selectedAnimation) ?? null,
    [animationClips, selectedAnimation],
  );
  const hasActiveAnimation = activeAnimation !== null;
  const effectiveMeshResolution = activeMeshResolution(sceneOptions.meshResolution);

  const renderLoaded = useMemo(() => {
    if (!loaded || !activeAnimation || effectiveMeshResolution !== "lossy") return loaded;
    const optimized = optimizeAnimatedMeshPolygons(loaded.parseResult, {
      meshResolution: effectiveMeshResolution,
    });
    if (optimized === loaded.parseResult) return loaded;
    return {
      ...loaded,
      parseResult: optimized,
      rawPolygons: optimized.polygons,
      polygons: optimized.polygons,
      animation: optimized.animation,
    };
  }, [loaded, activeAnimation, effectiveMeshResolution]);

  const animation = useAnimationFrames({
    loaded: renderLoaded,
    activeAnimation,
    renderer: sceneOptions.renderer,
    animationPaused: sceneOptions.animationPaused,
    animationTimeScale: sceneOptions.animationTimeScale,
    reactMeshRef: meshRef,
  });

  const {
    modelPolygons,
    interiorShellPolygons,
    scenePolygons,
    helperScale,
    helperTarget,
  } = useScenePolygons({
    loaded: renderLoaded,
    hasActiveAnimation,
    meshResolution: sceneOptions.meshResolution,
    renderer: sceneOptions.renderer,
    reactAnimatedPolygons: animation.reactAnimatedPolygons,
    interiorFill: sceneOptions.interiorFill,
  });

  const renderModelPolygons = useMemo(
    () => sceneOptions.solidMaterials
      ? withSolidMaterials(modelPolygons, defaultColor)
      : modelPolygons,
    [modelPolygons, sceneOptions.solidMaterials, defaultColor],
  );
  const hasSpriteLeaves = useMemo(
    () => metricsSprites > 0 || scenePolygons.some(polygonHasTextureData),
    [metricsSprites, scenePolygons],
  );
  const vanillaAnimationFrameFactory = useMemo(() => {
    if (!animation.vanillaAnimationFrameFactory) return undefined;
    if (!sceneOptions.solidMaterials) return animation.vanillaAnimationFrameFactory;
    return (timeSeconds: number) =>
      withSolidMaterials(animation.vanillaAnimationFrameFactory!(timeSeconds), defaultColor);
  }, [
    animation.vanillaAnimationFrameFactory,
    sceneOptions.solidMaterials,
    defaultColor,
  ]);

  const rendererDebugKey = useMemo(
    () => [
      sceneOptions.renderer,
      sceneOptions.matrixPrecision,
      sceneOptions.borderShapePrecision,
      sceneOptions.textureLighting,
      sceneOptions.textureQuality,
      sceneOptions.solidMaterials ? "solid-materials" : "authored-materials",
      sceneOptions.meshResolution,
      sceneOptions.interiorFill ? "interior-fill" : "no-interior-fill",
      sceneOptions.autoCenter,
      sceneOptions.perspective === false ? "none" : sceneOptions.perspective,
      loaded?.label ?? "none",
    ].join(":"),
    [
      sceneOptions.renderer,
      sceneOptions.matrixPrecision,
      sceneOptions.borderShapePrecision,
      sceneOptions.textureLighting,
      sceneOptions.textureQuality,
      sceneOptions.solidMaterials,
      sceneOptions.meshResolution,
      sceneOptions.interiorFill,
      sceneOptions.autoCenter,
      sceneOptions.perspective,
      loaded?.label,
    ],
  );

  return {
    directionalLight,
    ambientLight,
    selectableAnimationClips,
    activeAnimation,
    hasActiveAnimation,
    renderLoaded,
    setReactAnimatedPolygons: animation.setReactAnimatedPolygons,
    renderModelPolygons,
    interiorShellPolygons,
    scenePolygons,
    helperScale,
    helperTarget,
    hasSpriteLeaves,
    vanillaAnimationFrameFactory,
    rendererDebugKey,
  };
}
