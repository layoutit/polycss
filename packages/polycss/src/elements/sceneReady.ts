import { DEFAULT_CAMERA_STATE, type CameraState } from "@layoutit/polycss-core";
import type { PolySceneHandle } from "../api/createPolyScene";
import type {
  PolyOrthographicCameraHandle,
  PolyPerspectiveCameraHandle,
} from "../api/createPolyCamera";
import { parseNumber, parseVec3 } from "./parseAttr";

/**
 * Find the nearest ancestor `<poly-scene>` element without relying on
 * `instanceof PolySceneElement`, so child elements upgrading before
 * `<poly-scene>` is defined still locate their scene container.
 */
export function findSceneElement(el: Element): Element | null {
  return el.parentElement?.closest("poly-scene") ?? null;
}

/**
 * Safely read the `PolySceneHandle` from a `<poly-scene>` element even when
 * the element has not upgraded yet (during child-first custom-element upgrades,
 * `el.getScene` is `undefined`).
 */
export function getSceneHandle(sceneEl: Element | null): PolySceneHandle | null {
  if (!sceneEl) return null;
  const candidate = sceneEl as { getScene?: () => PolySceneHandle | null };
  return typeof candidate.getScene === "function" ? candidate.getScene() : null;
}

/**
 * Shared child-first upgrade helper for custom elements nested inside `<poly-scene>`.
 *
 * When a child element upgrades before its `<poly-scene>` ancestor, `getScene()`
 * is still `undefined` or `null` during the child's `connectedCallback`. Listening
 * once for `polycss:scene-ready` (dispatched by `PolySceneElement.connectedCallback`)
 * retries mount as soon as the scene initializes.
 */
export function waitForSceneReady(
  sceneEl: EventTarget,
  onReady: () => void,
): () => void {
  const handler = (): void => {
    sceneEl.removeEventListener("polycss:scene-ready", handler);
    onReady();
  };
  sceneEl.addEventListener("polycss:scene-ready", handler);
  return () => {
    sceneEl.removeEventListener("polycss:scene-ready", handler);
  };
}

/**
 * Build a single-field `Partial<CameraState>` patch for a changed camera
 * attribute so updating e.g. `zoom` preserves live interactive orbit/pan state
 * on all other fields, and removing an attribute resets that field to default.
 */
export function parseSingleCameraAttrPatch(
  name: string,
  newValue: string | null,
): Partial<CameraState> | null {
  switch (name) {
    case "rot-x":
      return { rotX: parseNumber(newValue) ?? DEFAULT_CAMERA_STATE.rotX };
    case "rot-y":
      return { rotY: parseNumber(newValue) ?? DEFAULT_CAMERA_STATE.rotY };
    case "zoom":
      return { zoom: parseNumber(newValue) ?? DEFAULT_CAMERA_STATE.zoom };
    case "distance":
      return { distance: parseNumber(newValue) ?? DEFAULT_CAMERA_STATE.distance };
    case "target":
      return { target: parseVec3(newValue) ?? [...DEFAULT_CAMERA_STATE.target] };
    default:
      return null;
  }
}

/**
 * Push `applyCamera()` to every descendant `<poly-scene>` owned by `camera`
 * (skipping scenes bound to a closer nested camera element).
 */
export function notifyOwnedScenes(
  cameraEl: Element,
  camera: PolyPerspectiveCameraHandle | PolyOrthographicCameraHandle,
): void {
  const scenes = cameraEl.querySelectorAll("poly-scene");
  for (let i = 0; i < scenes.length; i += 1) {
    const sc = getSceneHandle(scenes[i]!);
    if (sc && sc.camera === camera) sc.applyCamera();
  }
}
