/**
 * PolySceneContext — propagates the mounted `@layoutit/polycss/runtime`
 * `PolySceneHandle` and scene-level rendering options to Vue descendants.
 */
import { inject } from "vue";
import type { ComputedRef, InjectionKey, Ref, ShallowRef } from "vue";
import type {
  PolyAmbientLight,
  PolyDirectionalLight,
  PolyPointLight,
  PolyRenderStrategiesOption,
  PolySeamBleed,
  PolyTextureBackend,
  PolyTextureImageRendering,
  PolyTextureLeafSizing,
  PolyTextureLightingMode,
  PolyTextureProjection,
} from "@layoutit/polycss-core";
import type {
  PolySceneHandle,
  PolyShadowOptions,
  TextureQuality,
} from "@layoutit/polycss/runtime";

export type { PolyShadowOptions };

export interface PolySceneContextValue {
  runtimeScene: ShallowRef<PolySceneHandle | null>;
  textureLighting: PolyTextureLightingMode;
  directionalLight?: PolyDirectionalLight;
  pointLights?: PolyPointLight[];
  ambientLight?: PolyAmbientLight;
  strategies?: PolyRenderStrategiesOption;
  seamBleed?: PolySeamBleed;
  textureQuality?: TextureQuality;
  textureLeafSizing?: PolyTextureLeafSizing;
  textureImageRendering?: PolyTextureImageRendering;
  textureBackend?: PolyTextureBackend;
  textureProjection?: PolyTextureProjection;
  shadow?: PolyShadowOptions;
  sceneEl?: Ref<HTMLElement | null>;
}

export const PolySceneContextKey: InjectionKey<ComputedRef<PolySceneContextValue>> =
  Symbol("polycss-scene");

export function useSceneContextValue(): ComputedRef<PolySceneContextValue> | null {
  return inject(PolySceneContextKey, null);
}
