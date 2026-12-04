import { useCallback, useEffect, useRef } from "react";
import type { Polygon, Vec3 as ReactVec3 } from "@layoutit/polycss-react";
import {
  createPolyFirstPersonControls,
  createPolyOrbitControls,
  createPolyMapControls,
  createPolyOrthographicCamera,
  createPolyPerspectiveCamera,
  createPolyScene,
  createSelect,
  createTransformControls,
} from "@layoutit/polycss";
import type {
  PolyControlsHandle,
  PolyFirstPersonControlsHandle,
  PolyMeshHandle as VanillaPolyMeshHandle,
  PolyMeshTransform,
  ParseResult,
  PolyOrthographicCameraHandle,
  PolyPerspectiveCameraHandle,
  PolySceneOptions,
  PolySceneHandle,
  PolySelectionHandle,
  PolyTransformControlsHandle,
  Vec3,
} from "@layoutit/polycss";
import { meshResolutionShowsMesh, type GizmoMode, type SceneOptionsState } from "../types";
import { FPV_PERSPECTIVE } from "../fpv";
import { ambientFromOptions, directionalFromOptions } from "../GalleryWorkbench/helpers/lighting";
import {
  GALLERY_SHADOW_LIFT,
  LEGACY_ZOOM_COMPAT,
  bakedLightingSignature,
  fpvOptionsFromSceneOptions,
  lightHelperPosition,
  type BakedSolidLightingPreviewSceneHandle,
  type VanillaSceneProps,
  type VanillaSceneTransientHandle,
} from "./sceneHelpers";
import { useVanillaAnimationLoop } from "./stableAnimationCache";
import { useVanillaHelperMeshes } from "./useVanillaSceneHelpers";

export type { GizmoMode, SceneOptionsState, VanillaSceneProps, VanillaSceneTransientHandle };

export function VanillaScene({
  polygons,
  interiorShellPolygons,
  parseResult,
  options,
  directionalLight,
  ambientLight,
  showAxes,
  showLight,
  showGround,
  helperScale,
  helperTarget,
  mergePolygonsForMesh,
  stableDomForMesh,
  animationKey,
  animationDurationSeconds,
  animationFrameFactory,
  onBuild,
  onCameraChange,
  enableSelection,
  meshId,
  onSelectionChange,
  gizmoMode,
  enableHover,
  onHoverChange,
  onMeshHandleChange,
  onTransientHandleChange,
  onSceneDomChange,
}: VanillaSceneProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<PolySceneHandle | null>(null);
  const cameraRef = useRef<PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle | null>(null);
  const controlsRef = useRef<PolyControlsHandle | PolyFirstPersonControlsHandle | null>(null);
  const meshHandleRef = useRef<VanillaPolyMeshHandle | null>(null);
  const interiorShellHandleRef = useRef<VanillaPolyMeshHandle | null>(null);
  const axesHandleRef = useRef<VanillaPolyMeshHandle | null>(null);
  const lightHandleRef = useRef<VanillaPolyMeshHandle | null>(null);
  const groundHandleRef = useRef<VanillaPolyMeshHandle | null>(null);
  const selectionRef = useRef<PolySelectionHandle | null>(null);
  const transformControlsRef = useRef<PolyTransformControlsHandle | null>(null);
  const committedBakedLightingRef = useRef("");
  const onBuildRef = useRef(onBuild);
  onBuildRef.current = onBuild;
  const onCameraChangeRef = useRef(onCameraChange);
  onCameraChangeRef.current = onCameraChange;
  const fpvSettleTimerRef = useRef(0);
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;
  const onHoverChangeRef = useRef(onHoverChange);
  onHoverChangeRef.current = onHoverChange;
  const onMeshHandleChangeRef = useRef(onMeshHandleChange);
  onMeshHandleChangeRef.current = onMeshHandleChange;
  const onTransientHandleChangeRef = useRef(onTransientHandleChange);
  onTransientHandleChangeRef.current = onTransientHandleChange;
  const onSceneDomChangeRef = useRef(onSceneDomChange);
  onSceneDomChangeRef.current = onSceneDomChange;
  const directionalLightRef = useRef(directionalLight);
  directionalLightRef.current = directionalLight;
  const ambientLightRef = useRef(ambientLight);
  ambientLightRef.current = ambientLight;
  const helperScaleRef = useRef(helperScale);
  helperScaleRef.current = helperScale;
  const helperTargetRef = useRef(helperTarget);
  helperTargetRef.current = helperTarget;
  const notifySceneDomChange = useCallback(() => {
    onSceneDomChangeRef.current?.();
  }, []);
  const animationPausedRef = useRef(options.animationPaused);
  animationPausedRef.current = options.animationPaused;
  const animationTimeScaleRef = useRef(options.animationTimeScale);
  animationTimeScaleRef.current = options.animationTimeScale;
  const mountedModelRef = useRef<{
    handle: VanillaPolyMeshHandle;
    polygons: Polygon[];
    merge: boolean;
    stableDom: boolean;
  } | null>(null);
  const mountChildMeshInsideModel = useCallback((child: VanillaPolyMeshHandle | null) => {
    const modelEl = meshHandleRef.current?.element;
    const childEl = child?.element;
    if (!modelEl || !childEl) return;
    if (childEl.parentElement !== modelEl || childEl.nextSibling !== null) {
      modelEl.appendChild(childEl);
    }
  }, []);

  const applyTransientLightOptions = useCallback((nextOptions: SceneOptionsState, preview?: { shadow?: boolean }): void => {
    const scene = sceneRef.current;
    if (!scene) return;
    const nextDirectionalLight = directionalFromOptions(nextOptions);
    const nextShadow = {
      maxExtend: nextOptions.shadowMaxExtend,
      lift: GALLERY_SHADOW_LIFT,
      parametric: nextOptions.shadowParametric,
      definition: nextOptions.shadowDefinition,
      style: nextOptions.shadowStyle,
      followAnimation: nextOptions.shadowFollowAnimation,
      opacity: nextOptions.shadowOpacity,
    };
    const previewShadow = preview?.shadow !== false;
    if (nextOptions.textureLighting === "dynamic") {
      scene.setOptions({
        directionalLight: nextDirectionalLight,
        ...(previewShadow ? { shadow: nextShadow } : {}),
      });
    } else {
      if (previewShadow) {
        scene.setOptions({ directionalLight: nextDirectionalLight, shadow: nextShadow });
      } else {
        scene.setOptions({ directionalLight: nextDirectionalLight });
      }
      (scene as BakedSolidLightingPreviewSceneHandle).previewBakedSolidLighting?.({
        directionalLight: nextDirectionalLight,
        ambientLight: ambientFromOptions(nextOptions),
        skipShadows: !previewShadow,
      });
    }
    lightHandleRef.current?.setTransform({
      position: lightHelperPosition(
        nextDirectionalLight,
        helperTargetRef.current,
        helperScaleRef.current * 0.7,
      ),
    });
  }, []);

  const applyTransientSceneOptions = useCallback((nextOptions: SceneOptionsState): void => {
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!scene || !camera) return;
    const nextDirectionalLight = directionalFromOptions(nextOptions);
    camera.update({
      rotX: nextOptions.rotX,
      rotY: nextOptions.rotY,
      zoom: nextOptions.zoom * LEGACY_ZOOM_COMPAT,
      target: nextOptions.target as Vec3,
    });
    scene.applyCamera();
    scene.setOptions({
      directionalLight: nextDirectionalLight,
      ambientLight: ambientFromOptions(nextOptions),
      textureLighting: nextOptions.textureLighting,
      shadow: {
        maxExtend: nextOptions.shadowMaxExtend,
        lift: GALLERY_SHADOW_LIFT,
        parametric: nextOptions.shadowParametric,
        definition: nextOptions.shadowDefinition,
        style: nextOptions.shadowStyle,
        followAnimation: nextOptions.shadowFollowAnimation,
        opacity: nextOptions.shadowOpacity,
      },
    });
    lightHandleRef.current?.setTransform({
      position: lightHelperPosition(
        nextDirectionalLight,
        helperTargetRef.current,
        helperScaleRef.current * 0.7,
      ),
    });
  }, []);

  useEffect(() => {
    onTransientHandleChangeRef.current?.({
      applySceneOptions: applyTransientSceneOptions,
      applyLightOptions: applyTransientLightOptions,
    });
    return () => onTransientHandleChangeRef.current?.(null);
  }, [applyTransientLightOptions, applyTransientSceneOptions]);

  // Effect 1 — create the scene + add the initial polygons once.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.innerHTML = "";
    const cameraOpts = {
      rotX: options.rotX,
      rotY: options.rotY,
      zoom: options.zoom * LEGACY_ZOOM_COMPAT,
      target: options.target as Vec3 | undefined,
    };
    const perspective = options.dragMode === "fpv" ? FPV_PERSPECTIVE : options.perspective;
    const camera = perspective === false
      ? createPolyOrthographicCamera(cameraOpts)
      : createPolyPerspectiveCamera(
        typeof perspective === "number" ? { ...cameraOpts, perspective } : cameraOpts,
      );
    cameraRef.current = camera;
    const sceneOptions: PolySceneOptions = {
      camera,
      directionalLight,
      ambientLight,
      textureLighting: options.textureLighting,
      autoCenter: options.autoCenter,
      textureQuality: options.textureQuality,
      strategies: { disable: options.disableStrategies },
      shadow: {
        maxExtend: options.shadowMaxExtend,
        lift: GALLERY_SHADOW_LIFT,
        parametric: options.shadowParametric,
        definition: options.shadowDefinition,
        style: options.shadowStyle,
        followAnimation: options.shadowFollowAnimation,
        opacity: options.shadowOpacity,
      },
    };
    const scene = createPolyScene(host, sceneOptions);
    sceneRef.current = scene;
    committedBakedLightingRef.current = bakedLightingSignature(directionalLight, ambientLight);
    const meshTransform = {
      merge: mergePolygonsForMesh,
      stableDom: stableDomForMesh,
      id: meshId,
      castShadow: options.castShadow,
      receiveShadow: options.selfShadow,
    } as PolyMeshTransform;
    const modelParseResult: ParseResult = parseResult
      ? { ...parseResult, polygons, dispose: () => { } }
      : { polygons, objectUrls: [], warnings: [], dispose: () => { } };
    meshHandleRef.current = scene.add(modelParseResult, meshTransform);
    mountedModelRef.current = {
      handle: meshHandleRef.current,
      polygons,
      merge: mergePolygonsForMesh,
      stableDom: stableDomForMesh,
    };
    meshHandleRef.current.element.classList.add("dn-model-mesh");
    meshHandleRef.current.element.classList.toggle("is-mesh-hidden", !meshResolutionShowsMesh(options.meshResolution));
    onMeshHandleChangeRef.current?.(meshHandleRef.current);
    notifySceneDomChange();
    return () => {
      onMeshHandleChangeRef.current?.(null);
      controlsRef.current?.destroy();
      controlsRef.current = null;
      axesHandleRef.current = null;
      lightHandleRef.current = null;
      groundHandleRef.current = null;
      interiorShellHandleRef.current = null;
      mountedModelRef.current = null;
      meshHandleRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      scene.destroy();
    };
  }, [
    options.autoCenter,
    options.textureQuality,
    options.textureLighting,
    options.perspective,
    stableDomForMesh,
    parseResult,
    notifySceneDomChange,
  ]);

  useEffect(() => {
    meshHandleRef.current?.element.classList.toggle("is-mesh-hidden", !meshResolutionShowsMesh(options.meshResolution));
  }, [options.meshResolution]);

  // Effect 1.5 — replace geometry on the existing mesh + interior shell.
  useEffect(() => {
    const handle = meshHandleRef.current;
    const scene = sceneRef.current;
    if (!handle || !scene) return;
    const started = performance.now();
    const mounted = mountedModelRef.current;
    const modelAlreadyMounted =
      mounted?.handle === handle &&
      mounted.polygons === polygons &&
      mounted.merge === mergePolygonsForMesh &&
      mounted.stableDom === stableDomForMesh;
    if (!modelAlreadyMounted) {
      handle.setPolygons(polygons, {
        merge: mergePolygonsForMesh,
        stableDom: stableDomForMesh,
      });
      mountedModelRef.current = {
        handle,
        polygons,
        merge: mergePolygonsForMesh,
        stableDom: stableDomForMesh,
      };
    }

    let shellHandle = interiorShellHandleRef.current;
    if (interiorShellPolygons.length === 0) {
      shellHandle?.dispose();
      interiorShellHandleRef.current = null;
    } else if (shellHandle) {
      shellHandle.setPolygons(interiorShellPolygons, {
        merge: false,
        stableDom: stableDomForMesh,
        recomputeAutoCenter: false,
      });
      mountChildMeshInsideModel(shellHandle);
    } else {
      shellHandle = scene.add(
        {
          polygons: interiorShellPolygons,
          objectUrls: [],
          warnings: [],
          dispose: () => { },
        },
        {
          merge: false,
          stableDom: stableDomForMesh,
          excludeFromAutoCenter: true,
          castShadow: false,
        },
      );
      shellHandle.element.classList.add("dn-interior-shell-mesh");
      interiorShellHandleRef.current = shellHandle;
      mountChildMeshInsideModel(shellHandle);
    }

    requestAnimationFrame(() =>
      onBuildRef.current?.(performance.now() - started),
    );
    notifySceneDomChange();
  }, [
    polygons,
    interiorShellPolygons,
    mergePolygonsForMesh,
    stableDomForMesh,
    mountChildMeshInsideModel,
    notifySceneDomChange,
  ]);

  // Effect 1.6 — live-toggle castShadow / selfShadow without rebuilding scene.
  useEffect(() => {
    meshHandleRef.current?.setTransform({ castShadow: options.castShadow });
  }, [options.castShadow]);
  useEffect(() => {
    meshHandleRef.current?.setTransform({ receiveShadow: options.selfShadow });
  }, [options.selfShadow]);

  // Selection + transform-controls layer.
  useEffect(() => {
    if (!enableSelection) {
      selectionRef.current?.destroy();
      selectionRef.current = null;
      transformControlsRef.current?.destroy();
      transformControlsRef.current = null;
      onSelectionChangeRef.current?.([]);
      notifySceneDomChange();
      return;
    }
    const scene = sceneRef.current;
    if (!scene) return;
    const tc = createTransformControls(scene, { mode: gizmoMode ?? "translate" });
    transformControlsRef.current = tc;
    const select = createSelect(scene, {
      clearOnMiss: false,
      onChange: (meshes) => {
        tc.attach(meshes[0] ?? null);
        onSelectionChangeRef.current?.(meshes.map((m) => m.id ?? ""));
      },
    });
    selectionRef.current = select;
    notifySceneDomChange();
    return () => {
      select.destroy();
      tc.destroy();
      selectionRef.current = null;
      transformControlsRef.current = null;
      notifySceneDomChange();
    };
  }, [
    enableSelection,
    options.autoCenter,
    options.textureQuality,
    options.textureLighting,
    options.perspective,
    stableDomForMesh,
    parseResult,
    notifySceneDomChange,
  ]);

  useEffect(() => {
    transformControlsRef.current?.setMode(gizmoMode ?? "translate");
  }, [gizmoMode]);

  // Hover layer
  useEffect(() => {
    const mesh = meshHandleRef.current;
    if (!mesh || !enableHover) {
      onHoverChangeRef.current?.(null);
      return;
    }
    const onEnter = (): void => {
      mesh.element.classList.add("is-hovered");
      onHoverChangeRef.current?.(mesh.id ?? null);
    };
    const onLeave = (): void => {
      mesh.element.classList.remove("is-hovered");
      onHoverChangeRef.current?.(null);
    };
    mesh.element.addEventListener("pointerenter", onEnter);
    mesh.element.addEventListener("pointerleave", onLeave);
    return () => {
      mesh.element.removeEventListener("pointerenter", onEnter);
      mesh.element.removeEventListener("pointerleave", onLeave);
      mesh.element.classList.remove("is-hovered");
    };
  }, [
    enableHover,
    options.autoCenter,
    options.textureQuality,
    options.textureLighting,
    options.perspective,
    stableDomForMesh,
    parseResult,
  ]);

  useVanillaAnimationLoop({
    meshHandleRef,
    animationPausedRef,
    animationTimeScaleRef,
    animationKey,
    animationDurationSeconds,
    animationFrameFactory,
    textureLighting: options.textureLighting,
    shadowFollowAnimation: options.shadowFollowAnimation,
    stableDomForMesh,
  });

  // Camera-only updates
  useEffect(() => {
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!scene || !camera || options.dragMode === "fpv") return;
    camera.update({
      rotX: options.rotX,
      rotY: options.rotY,
      zoom: options.zoom * LEGACY_ZOOM_COMPAT,
      target: options.target as Vec3,
    });
    scene.applyCamera();
  }, [options.rotX, options.rotY, options.zoom, options.target, options.dragMode]);

  // Lighting + shadow updates
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setOptions({
      directionalLight,
      ambientLight,
      textureLighting: options.textureLighting,
      shadow: {
        maxExtend: options.shadowMaxExtend,
        lift: GALLERY_SHADOW_LIFT,
        parametric: options.shadowParametric,
        definition: options.shadowDefinition,
        style: options.shadowStyle,
        followAnimation: options.shadowFollowAnimation,
        opacity: options.shadowOpacity,
      },
    });
    const nextLightingSignature = bakedLightingSignature(directionalLight, ambientLight);
    if (
      options.textureLighting === "baked" &&
      committedBakedLightingRef.current !== nextLightingSignature
    ) {
      (scene as BakedSolidLightingPreviewSceneHandle).commitBakedSolidLighting?.();
      committedBakedLightingRef.current = nextLightingSignature;
    } else if (options.textureLighting !== "baked") {
      committedBakedLightingRef.current = nextLightingSignature;
    }
  }, [
    options.textureLighting,
    options.groundColor,
    options.shadowMaxExtend,
    options.shadowParametric,
    options.shadowDefinition,
    options.shadowStyle,
    options.shadowFollowAnimation,
    options.shadowOpacity,
    directionalLight,
    ambientLight,
  ]);

  // Render strategy controls
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setOptions({ strategies: { disable: options.disableStrategies } });
    notifySceneDomChange();
  }, [options.disableStrategies, notifySceneDomChange]);

  // Vanilla controls (orbit / map / first-person)
  useEffect(() => {
    if (options.renderer !== "vanilla") {
      controlsRef.current?.destroy();
      controlsRef.current = null;
      return;
    }
    const scene = sceneRef.current;
    if (!scene) return;
    const buildControls = (): PolyControlsHandle | PolyFirstPersonControlsHandle => {
      if (options.dragMode === "fpv") {
        const fpv = createPolyFirstPersonControls(scene, fpvOptionsFromSceneOptions(options));
        fpv.addEventListener("change", () => {
          if (fpvSettleTimerRef.current) window.clearTimeout(fpvSettleTimerRef.current);
          fpvSettleTimerRef.current = window.setTimeout(() => {
            const st = scene.camera.state;
            const eye = fpv.getOrigin();
            onCameraChangeRef.current?.({
              rotX: st.rotX ?? 90,
              rotY: st.rotY ?? 0,
              zoom: (st.zoom ?? 1) / LEGACY_ZOOM_COMPAT,
              target: [eye[0], eye[1], eye[2]],
            });
          }, 900);
        });
        return fpv;
      }
      const factory = options.dragMode === "pan" ? createPolyMapControls : createPolyOrbitControls;
      const controls: PolyControlsHandle = factory(scene, {
        drag: options.interactive,
        wheel: options.interactive,
        animate: options.animate
          ? { speed: 0.3, axis: "y" as const, pauseOnInteraction: true }
          : false as const,
      });
      controls.addEventListener("end", ((e: { camera: { rotX: number; rotY: number; zoom: number; target?: ReactVec3 } }) => {
        onCameraChangeRef.current?.({ ...e.camera, zoom: e.camera.zoom / LEGACY_ZOOM_COMPAT });
      }) as any);
      return controls;
    };
    if (controlsRef.current) controlsRef.current.destroy();
    if (fpvSettleTimerRef.current) { window.clearTimeout(fpvSettleTimerRef.current); fpvSettleTimerRef.current = 0; }
    controlsRef.current = buildControls();
    return () => {
      if (fpvSettleTimerRef.current) { window.clearTimeout(fpvSettleTimerRef.current); fpvSettleTimerRef.current = 0; }
    };
  }, [
    options.renderer,
    options.interactive,
    options.animate,
    options.dragMode,
    polygons,
    options.autoCenter,
    options.textureQuality,
    options.textureLighting,
    options.perspective,
    stableDomForMesh,
    parseResult,
  ]);

  // Live-update FPV options without destroying controls
  useEffect(() => {
    if (options.dragMode !== "fpv") return;
    const handle = controlsRef.current as PolyFirstPersonControlsHandle | null;
    if (!handle || !("lock" in handle)) return;
    handle.update(fpvOptionsFromSceneOptions(options));
  }, [
    options.dragMode,
    options.interactive,
    options.fpvLook,
    options.fpvMove,
    options.fpvJump,
    options.fpvCrouch,
    options.fpvMoveSpeed,
    options.fpvJumpVelocity,
    options.fpvGravity,
    options.fpvEyeHeight,
    options.fpvCrouchHeight,
    options.fpvLookSensitivity,
    options.fpvInvertY,
  ]);

  useVanillaHelperMeshes({
    sceneRef,
    axesHandleRef,
    lightHandleRef,
    groundHandleRef,
    showAxes,
    showGround,
    showLight,
    helperScale,
    helperTarget,
    directionalLight,
    polygons,
    options,
    stableDomForMesh,
    parseResult,
    notifySceneDomChange,
  });

  return <div className="dn-vanilla-host" ref={hostRef} />;
}
