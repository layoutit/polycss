import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import type { Vec3 as ReactVec3 } from "@layoutit/polycss-react";
import type { VanillaSceneTransientHandle } from "../../VanillaScene";
import type { DomMetrics, SceneOptionsState } from "../../types";
import { EMPTY_METRICS, measureDom } from "../helpers/domMetrics";
import {
  applyGalleryDebugDom,
  responsiveShadowMaxExtend,
  responsiveShadowPreviewMaxExtend,
} from "../helpers/galleryDefaults";
import { useGuiCameraSync } from "../hooks";
import { useResponsiveViewportZoomScale } from "../hooks/useLightRotationDrag";

export interface UseViewportControllerOptions {
  sceneOptions: SceneOptionsState;
  setSceneOptions: Dispatch<SetStateAction<SceneOptionsState>>;
  transientSceneHandleRef: RefObject<VanillaSceneTransientHandle | null>;
  markSceneRouteDirty: () => void;
}

export function useViewportController({
  sceneOptions,
  setSceneOptions,
  transientSceneHandleRef,
  markSceneRouteDirty,
}: UseViewportControllerOptions) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [metrics, setMetrics] = useState<DomMetrics>(EMPTY_METRICS);
  const sceneOptionsRef = useRef(sceneOptions);
  sceneOptionsRef.current = sceneOptions;
  const domRefreshRafRef = useRef<number>(0);

  const requestGalleryDomRefresh = useCallback(() => {
    if (domRefreshRafRef.current) return;
    domRefreshRafRef.current = requestAnimationFrame(() => {
      domRefreshRafRef.current = 0;
      const root = viewportRef.current;
      if (!root) return;
      applyGalleryDebugDom(root, sceneOptionsRef.current);
      setMetrics(measureDom(root));
    });
  }, []);

  useEffect(() => {
    return () => {
      if (domRefreshRafRef.current) cancelAnimationFrame(domRefreshRafRef.current);
    };
  }, []);

  useEffect(() => {
    requestGalleryDomRefresh();
  }, [
    requestGalleryDomRefresh,
    sceneOptions.matrixPrecision,
    sceneOptions.borderShapePrecision,
  ]);

  const responsiveZoomScale = useResponsiveViewportZoomScale(viewportRef);
  const canPreviewSceneOptions = useCallback(
    (options: SceneOptionsState) =>
      options.renderer === "vanilla" && transientSceneHandleRef.current !== null,
    [transientSceneHandleRef],
  );
  const previewSceneOptions = useCallback((options: SceneOptionsState) => {
    const previewShadow = responsiveZoomScale >= 0.995 || options.textureLighting === "dynamic";
    transientSceneHandleRef.current?.applyLightOptions({
      ...options,
      shadowMaxExtend: responsiveShadowPreviewMaxExtend(options.shadowMaxExtend, responsiveZoomScale),
    }, { shadow: previewShadow });
  }, [responsiveZoomScale, transientSceneHandleRef]);

  const { handleCameraChange } = useGuiCameraSync({ setSceneOptions });
  const renderSceneOptions = useMemo<SceneOptionsState>(() => {
    const shadowMaxExtend = responsiveShadowMaxExtend(sceneOptions.shadowMaxExtend, responsiveZoomScale);
    if (responsiveZoomScale === 1 && shadowMaxExtend === sceneOptions.shadowMaxExtend) return sceneOptions;
    return {
      ...sceneOptions,
      zoom: sceneOptions.zoom * responsiveZoomScale,
      shadowMaxExtend,
    };
  }, [sceneOptions, responsiveZoomScale]);

  const handleRenderCameraChange = useCallback(
    (camera: { rotX: number; rotY: number; zoom: number; target?: ReactVec3 }) => {
      markSceneRouteDirty();
      handleCameraChange({
        ...camera,
        zoom: camera.zoom / Math.max(responsiveZoomScale, 0.001),
      });
    },
    [handleCameraChange, markSceneRouteDirty, responsiveZoomScale],
  );

  return {
    viewportRef,
    metrics,
    requestGalleryDomRefresh,
    canPreviewSceneOptions,
    previewSceneOptions,
    renderSceneOptions,
    handleRenderCameraChange,
  };
}
