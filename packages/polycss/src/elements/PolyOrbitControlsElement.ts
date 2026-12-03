/**
 * <poly-orbit-controls> — declarative wrapper around `createPolyOrbitControls`.
 */
import type { PolySceneHandle } from "../api/createPolyScene";
import {
  createPolyOrbitControls,
  type PolyOrbitControlsHandle,
  type PolyOrbitControlsOptions,
} from "../api/createPolyOrbitControls";
import { PolyPointerControlsElement } from "./PolyPointerControlsElement";

export class PolyOrbitControlsElement extends PolyPointerControlsElement {
  protected _createControls(
    scene: PolySceneHandle,
    options: PolyOrbitControlsOptions,
  ): PolyOrbitControlsHandle {
    return createPolyOrbitControls(scene, options);
  }
}
