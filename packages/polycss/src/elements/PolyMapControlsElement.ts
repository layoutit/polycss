/**
 * <poly-map-controls> — declarative wrapper around `createPolyMapControls`.
 */
import type { PolySceneHandle } from "../api/createPolyScene";
import {
  createPolyMapControls,
  type PolyMapControlsHandle,
  type PolyMapControlsOptions,
} from "../api/createPolyMapControls";
import { PolyPointerControlsElement } from "./PolyPointerControlsElement";

export class PolyMapControlsElement extends PolyPointerControlsElement {
  protected _createControls(
    scene: PolySceneHandle,
    options: PolyMapControlsOptions,
  ): PolyMapControlsHandle {
    return createPolyMapControls(scene, options);
  }
}
