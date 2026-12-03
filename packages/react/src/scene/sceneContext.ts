/**
 * PolySceneContext — propagates the mounted `@layoutit/polycss/runtime`
 * `PolySceneHandle` and scene-level rendering options to descendants
 * (`<PolyMesh>`, `<Poly>`, helpers, `<PolyTransformControls>`).
 */
import { createContext, useContext } from "react";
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

export interface RuntimeSceneSlot {
  current: PolySceneHandle | null;
  subscribe(listener: (scene: PolySceneHandle | null) => void): () => void;
}

export interface PolySceneContextValue {
  /** Mounted imperative scene handle owned by `<PolyScene>`, or null before mount. */
  runtimeScene: PolySceneHandle | null;
  /** Synchronous mount notification slot so child meshes attach during commit 1. */
  runtimeSceneSlot: RuntimeSceneSlot;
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
  /** The `.polycss-scene` DOM element, available once mounted. */
  sceneEl?: HTMLDivElement | null;
}

export const PolySceneContext = createContext<PolySceneContextValue | null>(null);

export function useSceneContextValue(): PolySceneContextValue | null {
  return useContext(PolySceneContext);
}
