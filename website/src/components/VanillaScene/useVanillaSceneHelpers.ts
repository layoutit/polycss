import { useEffect, type MutableRefObject } from "react";
import type { PolyDirectionalLight, Polygon } from "@layoutit/polycss-react";
import {
  axesHelperPolygons,
  octahedronPolygons,
  type ParseResult,
  type PolyMeshHandle as VanillaPolyMeshHandle,
  type PolySceneHandle,
  type Vec3,
} from "@layoutit/polycss";
import type { SceneOptionsState } from "../types";
import { buildGroundPolygon, lightHelperPosition } from "./sceneHelpers";

export function useVanillaHelperMeshes({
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
}: {
  sceneRef: MutableRefObject<PolySceneHandle | null>;
  axesHandleRef: MutableRefObject<VanillaPolyMeshHandle | null>;
  lightHandleRef: MutableRefObject<VanillaPolyMeshHandle | null>;
  groundHandleRef: MutableRefObject<VanillaPolyMeshHandle | null>;
  showAxes: boolean;
  showGround: boolean;
  showLight: boolean;
  helperScale: number;
  helperTarget: Vec3;
  directionalLight: PolyDirectionalLight;
  polygons: Polygon[];
  options: SceneOptionsState;
  stableDomForMesh: boolean;
  parseResult?: ParseResult;
  notifySceneDomChange: () => void;
}): void {
  // Axes helper
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (!showAxes) {
      if (axesHandleRef.current) {
        axesHandleRef.current.dispose();
        axesHandleRef.current = null;
        notifySceneDomChange();
      }
      return;
    }
    axesHandleRef.current = scene.add(
      {
        polygons: axesHelperPolygons({ size: helperScale * 0.6 }),
        objectUrls: [],
        warnings: [],
        dispose: () => { },
      },
      { excludeFromAutoCenter: true },
    );
    notifySceneDomChange();
    return () => {
      axesHandleRef.current?.dispose();
      axesHandleRef.current = null;
      notifySceneDomChange();
    };
  }, [
    sceneRef,
    axesHandleRef,
    showAxes,
    helperScale,
    polygons,
    options.autoCenter,
    options.textureQuality,
    options.textureLighting,
    options.perspective,
    stableDomForMesh,
    parseResult,
    notifySceneDomChange,
  ]);

  // Ground receiver mesh
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (!showGround || polygons.length === 0) {
      if (groundHandleRef.current) {
        groundHandleRef.current.dispose();
        groundHandleRef.current = null;
        notifySceneDomChange();
      }
      return;
    }
    const groundPoly = buildGroundPolygon(polygons, options.groundColor);
    if (!groundPoly) {
      if (groundHandleRef.current) {
        groundHandleRef.current.dispose();
        groundHandleRef.current = null;
        notifySceneDomChange();
      }
      return;
    }
    groundHandleRef.current = scene.add(
      {
        polygons: [groundPoly],
        objectUrls: [],
        warnings: [],
        dispose: () => { },
      },
      { excludeFromAutoCenter: true, castShadow: false, receiveShadow: true },
    );
    groundHandleRef.current.element.classList.add("dn-gallery-ground");
    notifySceneDomChange();
    return () => {
      groundHandleRef.current?.dispose();
      groundHandleRef.current = null;
      notifySceneDomChange();
    };
  }, [
    sceneRef,
    groundHandleRef,
    showGround,
    polygons,
    options.autoCenter,
    options.textureQuality,
    options.textureLighting,
    options.groundColor,
    options.perspective,
    stableDomForMesh,
    parseResult,
    notifySceneDomChange,
  ]);

  // Light helper octahedron
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (!showLight) {
      if (lightHandleRef.current) {
        lightHandleRef.current.dispose();
        lightHandleRef.current = null;
        notifySceneDomChange();
      }
      return;
    }
    const swatch = directionalLight.color ?? "#ffd54a";
    const handle = scene.add(
      {
        polygons: octahedronPolygons({ center: [0, 0, 0], size: helperScale * 0.05, color: swatch }),
        objectUrls: [],
        warnings: [],
        dispose: () => { },
      },
      {
        position: lightHelperPosition(directionalLight, helperTarget, helperScale * 0.7),
        excludeFromAutoCenter: true,
      },
    );
    handle.element.classList.add("dn-light-helper");
    lightHandleRef.current = handle;
    notifySceneDomChange();
    return () => {
      lightHandleRef.current?.dispose();
      lightHandleRef.current = null;
      notifySceneDomChange();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    sceneRef,
    lightHandleRef,
    showLight,
    helperScale,
    directionalLight.color,
    polygons,
    options.autoCenter,
    options.textureQuality,
    options.textureLighting,
    options.perspective,
    stableDomForMesh,
    parseResult,
    notifySceneDomChange,
  ]);

  // Slide the light helper without rebuilding its atlas.
  useEffect(() => {
    const handle = lightHandleRef.current;
    if (!handle) return;
    handle.setTransform({
      position: lightHelperPosition(directionalLight, helperTarget, helperScale * 0.7),
    });
  }, [lightHandleRef, directionalLight, helperTarget, helperScale]);
}
