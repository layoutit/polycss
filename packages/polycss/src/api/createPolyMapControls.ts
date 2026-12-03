/**
 * createPolyMapControls — map/pan-mode camera input for a PolyScene.
 *
 * Left-drag pans (slippy-map semantics), Shift+left-drag or right-drag orbits,
 * wheel zooms or dollies. Mirrors Three.js MapControls semantics.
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

export type PolyMapControlsOptions = PolyControlsBaseOptions;
export type PolyMapControlsHandle = PolyControlsHandle;

export function createPolyMapControls(
  scene: PolyCameraControlTarget,
  options: PolyMapControlsOptions = {},
): PolyMapControlsHandle {
  return createPointerControls(scene, "map", options);
}
