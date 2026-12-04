import { useEffect, type Dispatch, type SetStateAction } from "react";
import type { SceneOptionsState } from "../../types";
import {
  decodeRouteSceneOptions,
  encodeRouteSceneOptions,
  resolveRoutePresetId,
  routeIdForPresetId,
} from "../helpers/routeCodec";

const MODEL_PARAM = "model";
const SCENE_PARAM = "scene";

function getRoutePresetValue(): string {
  if (typeof window === "undefined") return "";
  const params = new URLSearchParams(window.location.search);
  return params.get(MODEL_PARAM) || "";
}

function getRouteSceneValue(): string {
  if (typeof window === "undefined") return "";
  const params = new URLSearchParams(window.location.search);
  return params.get(SCENE_PARAM) || "";
}

function writeRouteParams(params: URLSearchParams): void {
  if (typeof window === "undefined") return;
  const newSearch = params.toString();
  const newUrl = `${window.location.pathname}${newSearch ? `?${newSearch}` : ""}${window.location.hash}`;
  if (newUrl !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.replaceState(null, "", newUrl);
  }
}

export function setRoutePresetId(presetId: string | null): void {
  if (typeof window === "undefined") return;
  const next = presetId ? routeIdForPresetId(presetId) : "";
  const current = getRoutePresetValue();
  if (next === current) return;

  const params = new URLSearchParams(window.location.search);
  if (next) params.set(MODEL_PARAM, next);
  else params.delete(MODEL_PARAM);

  writeRouteParams(params);
}

export function routeInitialSceneOptions(): Partial<SceneOptionsState> {
  return decodeRouteSceneOptions(getRouteSceneValue()) ?? {};
}

export function routeHasSceneOptions(): boolean {
  return decodeRouteSceneOptions(getRouteSceneValue()) !== null;
}

export function setRouteSceneOptions({
  sceneOptions,
  sceneDefaults,
  presetId,
}: {
  sceneOptions: SceneOptionsState;
  sceneDefaults: SceneOptionsState;
  presetId: string | null;
}): void {
  if (typeof window === "undefined") return;
  const encodedScene = encodeRouteSceneOptions(sceneOptions, sceneDefaults);
  const params = new URLSearchParams(window.location.search);
  if (presetId) params.set(MODEL_PARAM, routeIdForPresetId(presetId));
  else params.delete(MODEL_PARAM);
  if (encodedScene) params.set(SCENE_PARAM, encodedScene);
  else params.delete(SCENE_PARAM);
  writeRouteParams(params);
}

export function clearRouteSceneOptions(): void {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  params.delete(SCENE_PARAM);
  writeRouteParams(params);
}

export function routeInitialPresetId(presetIds: string[]): string {
  const routeValue = getRoutePresetValue();
  return resolveRoutePresetId(routeValue, presetIds);
}

export interface UseRouteSyncOptions {
  presetId: string;
  presetIds: string[];
  resetToPreset: (id: string) => void;
  sceneDefaultsForPreset?: (id: string) => SceneOptionsState;
  setSceneOptions?: Dispatch<SetStateAction<SceneOptionsState>>;
}

export function useRouteSync({
  presetId,
  presetIds,
  resetToPreset,
  sceneDefaultsForPreset,
  setSceneOptions,
}: UseRouteSyncOptions): void {
  useEffect(() => {
    const routeValue = getRoutePresetValue();
    if (routeValue) {
      const routePresetId = resolveRoutePresetId(routeValue, presetIds);
      if (routePresetId) {
        setRoutePresetId(routePresetId);
      } else {
        setRoutePresetId(null);
      }
    }

    const handlePopState = () => {
      const nextRouteValue = getRoutePresetValue();
      const nextPresetId = nextRouteValue ? resolveRoutePresetId(nextRouteValue, presetIds) : "";
      if (nextRouteValue && !nextPresetId) {
        setRoutePresetId(null);
        return;
      }
      if (nextPresetId && nextPresetId !== presetId) {
        resetToPreset(nextPresetId);
      }
      const nextSceneOptions = decodeRouteSceneOptions(getRouteSceneValue());
      if (nextSceneOptions && setSceneOptions) {
        setSceneOptions((current) => ({
          ...(nextPresetId && sceneDefaultsForPreset ? sceneDefaultsForPreset(nextPresetId) : current),
          ...nextSceneOptions,
        }));
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, [presetId, presetIds, resetToPreset, sceneDefaultsForPreset, setSceneOptions]);
}
