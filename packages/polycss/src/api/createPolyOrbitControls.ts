/**
 * createPolyOrbitControls — orbit-mode camera input for a PolyScene.
 *
 * Left-drag orbits, Shift+left-drag or right-drag pans, wheel zooms or dollies.
 * Mirrors Three.js OrbitControls semantics.
 */
import type { PolyCameraControlTarget } from "./scene/types";
import type { PolyControlsBaseOptions, PolyControlsHandle } from "./controls/common";
import { createPointerControls } from "./controls/pointerControlsCore";

export type {
  PolyControlsAnimateOptions,
  PolyControlsCamera,
  PolyControlsChangeEvent,
  PolyControlsInteractionEvent,
  PolyControlsEvent,
  PolyControlsListener,
  PolyControlsHandle,
} from "./controls/common";

export type PolyOrbitControlsOptions = PolyControlsBaseOptions;
export type PolyOrbitControlsHandle = PolyControlsHandle;

export function createPolyOrbitControls(
  scene: PolyCameraControlTarget,
  options: PolyOrbitControlsOptions = {},
): PolyOrbitControlsHandle {
  return createPointerControls(scene, "orbit", options);
}
