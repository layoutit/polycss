import { memo, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import type { CSSProperties, ReactNode } from "react";
import type {
  CameraHandle,
  Polygon,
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
import { DEFAULT_SEAM_BLEED } from "@layoutit/polycss-core";
import {
  createPolyScene,
  injectPolyBaseStyles,
  type PolyMeshHandle as RuntimeMeshHandle,
  type PolyOrthographicCameraHandle,
  type PolyPerspectiveCameraHandle,
  type PolySceneHandle,
  type PolyShadowOptions,
  type TextureQuality,
} from "@layoutit/polycss/runtime";
import { useCameraContext } from "../camera/context";
import { PolySceneContext } from "./sceneContext";

export interface PolySceneProps {
  /** Polygons to render directly on the scene root. Composes additively with `children`. */
  polygons?: Polygon[];
  /** Polygons used ONLY for the `autoCenter` bbox computation. */
  centerPolygons?: Polygon[];
  directionalLight?: PolyDirectionalLight;
  /** Point lights (world-space positions). Direction-only per-face Lambert, baked-mode only. */
  pointLights?: PolyPointLight[];
  ambientLight?: PolyAmbientLight;
  /** Textured polygon lighting mode. Defaults to "baked". */
  textureLighting?: PolyTextureLightingMode;
  /** Atlas bitmap budget and CSS sprite size. */
  textureQuality?: TextureQuality;
  /** Atlas leaf CSS primitive sizing. */
  textureLeafSizing?: PolyTextureLeafSizing;
  /** Default image filtering for atlas and direct image texture leaves. */
  textureImageRendering?: PolyTextureImageRendering;
  /** Default texture backend request. Defaults to "auto". */
  textureBackend?: PolyTextureBackend;
  /** Default texture projection request. Defaults to "affine". */
  textureProjection?: PolyTextureProjection;
  /** Solid seam overscan in CSS px. */
  seamBleed?: PolySeamBleed;
  /** Render strategy overrides. */
  strategies?: PolyRenderStrategiesOption;
  /** When `true`, rotation pivots around the bbox center of `centerPolygons ?? polygons`. */
  autoCenter?: boolean;
  /** Shadow appearance for meshes with `castShadow={true}`. */
  shadow?: PolyShadowOptions;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

function adaptFallbackCamera(
  camera: CameraHandle,
): PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle {
  return {
    get state() { return camera.state; },
    update(next) { camera.update(next); },
    getStyle(input) { return camera.getStyle(input); },
    subscribe() { return () => {}; },
    type: "orthographic",
    perspectiveStyle: "none",
  };
}

function PolySceneInner({
  polygons: polygonsProp,
  centerPolygons: centerPolygonsProp,
  directionalLight,
  pointLights,
  ambientLight,
  textureLighting = "baked",
  textureQuality,
  textureLeafSizing,
  textureImageRendering,
  textureBackend,
  textureProjection,
  seamBleed = DEFAULT_SEAM_BLEED,
  strategies,
  autoCenter = false,
  shadow,
  className,
  style,
  children,
}: PolySceneProps) {
  const {
    store,
    cameraRef,
    runtimeCameraRef,
    runtimeSceneRef,
    sceneElRef,
    cameraElRef,
    applyTransformDirect,
  } = useCameraContext();
  const localSceneElRef = useRef<HTMLDivElement | null>(null);
  const directMeshRef = useRef<RuntimeMeshHandle | null>(null);
  const runtimeSceneSlot = useMemo(() => {
    const listeners = new Set<(scene: PolySceneHandle | null) => void>();
    const slot = {
      current: null as PolySceneHandle | null,
      subscribe(listener: (scene: PolySceneHandle | null) => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      set(next: PolySceneHandle | null) {
        slot.current = next;
        for (const listener of listeners) listener(next);
      },
    };
    return slot;
  }, []);

  const localSceneRef = useCallback(
    (el: HTMLDivElement | null) => {
      sceneElRef.current = el;
      localSceneElRef.current = el;
    },
    [sceneElRef],
  );

  // Field-wise stable shadow identity so inline `shadow={{...}}` objects don't
  // trigger unnecessary shadow cache invalidations on parent re-renders.
  const stableShadow = useMemo<PolyShadowOptions | undefined>(
    () => shadow,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      shadow?.color,
      shadow?.opacity,
      shadow?.lift,
      shadow?.maxExtend,
      shadow?.parametric,
      shadow?.definition,
      shadow?.dragDefinition,
      shadow?.style,
      shadow?.followAnimation,
    ],
  );

  // Mount and adopt the React-owned cameraEl + sceneEl into @layoutit/polycss/runtime.
  useLayoutEffect(() => {
    const sceneEl = localSceneElRef.current;
    if (!sceneEl) return;
    const doc = sceneEl.ownerDocument ?? (typeof document !== "undefined" ? document : undefined);
    if (doc) injectPolyBaseStyles(doc);
    const cameraEl = cameraElRef.current ?? sceneEl.parentElement ?? sceneEl;
    const host = cameraEl.parentElement ?? cameraEl;
    const runtimeCamera = runtimeCameraRef?.current ?? adaptFallbackCamera(cameraRef.current);

    const scene = createPolyScene(host, {
      camera: runtimeCamera,
      elements: { cameraEl, sceneEl },
      bakedLightPolicy: "auto",
      autoCenterSource: "explicit",
      groundShadowFallback: true,
      onAutoCenterOffsetChange: (offset) => {
        store.setAutoCenterOffset(offset);
      },
      directionalLight,
      pointLights,
      ambientLight,
      textureLighting,
      textureQuality,
      textureLeafSizing,
      textureImageRendering,
      textureBackend,
      textureProjection,
      seamBleed,
      strategies,
      autoCenter,
      shadow: stableShadow,
    });

    if (runtimeSceneRef) runtimeSceneRef.current = scene;
    runtimeSceneSlot.set(scene);

    return () => {
      if (directMeshRef.current) {
        directMeshRef.current.remove();
        directMeshRef.current.dispose();
        directMeshRef.current = null;
      }
      if (runtimeSceneRef && runtimeSceneRef.current === scene) {
        runtimeSceneRef.current = null;
      }
      runtimeSceneSlot.set(null);
      scene.destroy();
    };
    // Scene lifecycle is bound to the mounted DOM node + camera context.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraElRef, cameraRef, runtimeCameraRef, runtimeSceneRef, runtimeSceneSlot, store]);

  // Sync scene-level options into the adopted runtime scene.
  useLayoutEffect(() => {
    const scene = runtimeSceneSlot.current;
    if (!scene) return;
    scene.setOptions({
      directionalLight,
      pointLights,
      ambientLight,
      textureLighting,
      textureQuality,
      textureLeafSizing,
      textureImageRendering,
      textureBackend,
      textureProjection,
      seamBleed,
      strategies,
      autoCenter,
      shadow: stableShadow,
    });
    applyTransformDirect();
  }, [
    runtimeSceneSlot,
    directionalLight,
    pointLights,
    ambientLight,
    textureLighting,
    textureQuality,
    textureLeafSizing,
    textureImageRendering,
    textureBackend,
    textureProjection,
    seamBleed,
    strategies,
    autoCenter,
    stableShadow,
    applyTransformDirect,
  ]);

  // Sync explicit autoCenter source polygons (centerPolygons ?? polygons).
  useLayoutEffect(() => {
    const scene = runtimeSceneSlot.current;
    if (!scene) return;
    const source = centerPolygonsProp ?? (polygonsProp && polygonsProp.length > 0 ? polygonsProp : null);
    scene.setCenterPolygons(source);
    store.setAutoCenterOffset(scene.getAutoCenterOffset());
    applyTransformDirect();
  }, [runtimeSceneSlot, centerPolygonsProp, polygonsProp, autoCenter, store, applyTransformDirect]);

  // Sync direct `<PolyScene polygons={...}>` geometry onto sceneEl without an
  // extra wrapper div (isSceneRootWrapper keeps sceneEl transform & classes intact).
  useLayoutEffect(() => {
    const scene = runtimeSceneSlot.current;
    const sceneEl = localSceneElRef.current;
    if (!scene || !sceneEl) return;
    const polys = polygonsProp ?? [];
    if (polys.length === 0) {
      if (directMeshRef.current) {
        directMeshRef.current.remove();
        directMeshRef.current.dispose();
        directMeshRef.current = null;
      }
      return;
    }
    if (!directMeshRef.current) {
      directMeshRef.current = scene.add(
        { polygons: polys, objectUrls: [], warnings: [], dispose: () => {} },
        {
          wrapper: sceneEl,
          merge: true,
          excludeFromAutoCenter: true,
        },
      );
    } else {
      directMeshRef.current.setPolygons(polys, {
        merge: true,
        recomputeAutoCenter: false,
      });
    }
  }, [runtimeSceneSlot, polygonsProp]);

  // Keep camera transform synchronized after React commits (e.g. if style prop changed).
  useLayoutEffect(() => {
    applyTransformDirect();
  });

  const computedClassName = `polycss-scene${className ? ` ${className}` : ""}`;

  const sceneCtxValue = useMemo(
    () => ({
      get runtimeScene() {
        return runtimeSceneSlot.current;
      },
      runtimeSceneSlot,
      textureLighting,
      directionalLight,
      pointLights,
      ambientLight,
      strategies,
      seamBleed,
      textureQuality,
      textureLeafSizing,
      textureImageRendering,
      textureBackend,
      textureProjection,
      shadow: stableShadow,
      get sceneEl() {
        return localSceneElRef.current;
      },
    }),
    [
      runtimeSceneSlot,
      textureLighting,
      directionalLight,
      pointLights,
      ambientLight,
      strategies,
      seamBleed,
      textureQuality,
      textureLeafSizing,
      textureImageRendering,
      textureBackend,
      textureProjection,
      stableShadow,
    ],
  );

  return (
    <PolySceneContext.Provider value={sceneCtxValue}>
      <div
        ref={localSceneRef}
        className={computedClassName}
        data-polycss-lighting={textureLighting}
        aria-hidden="true"
        style={style}
      >
        {children}
      </div>
    </PolySceneContext.Provider>
  );
}

export const PolyScene = memo(PolySceneInner);
