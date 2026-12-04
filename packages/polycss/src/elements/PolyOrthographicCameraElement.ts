/**
 * <poly-orthographic-camera> — standalone orthographic camera element.
 *
 * Pure camera context provider wrapping `createPolyOrthographicCamera`.
 * Descendant `<poly-scene>` elements pick up this camera handle via
 * `getCamera()` and own the single `.polycss-camera` viewport element.
 *
 * Attributes (all optional):
 *   zoom          — number
 *   rot-x         — number, degrees (default 65)
 *   rot-y         — number, degrees (default 45)
 *   target        — "x,y,z" comma-separated world coordinates
 *   distance      — number, camera pull-back in CSS pixels
 */
import {
  createPolyOrthographicCamera,
  type PolyOrthographicCameraHandle,
} from "../api/createPolyCamera";
import { parseNumber, parseVec3 } from "./parseAttr";
import { notifyOwnedScenes, parseSingleCameraAttrPatch } from "./sceneReady";

const ELEMENT_BASE: typeof HTMLElement =
  typeof HTMLElement !== "undefined"
    ? HTMLElement
    : (class {} as unknown as typeof HTMLElement);

const OBSERVED_ATTRS = [
  "zoom",
  "rot-x",
  "rot-y",
  "target",
  "distance",
] as const;


export class PolyOrthographicCameraElement extends ELEMENT_BASE {
  static get observedAttributes(): string[] {
    return [...OBSERVED_ATTRS];
  }

  private _camera: PolyOrthographicCameraHandle | null = null;

  /** Returns the camera handle, or null if not yet connected. */
  getCamera(): PolyOrthographicCameraHandle | null {
    return this._camera;
  }

  private _readOptions() {
    return {
      zoom: parseNumber(this.getAttribute("zoom")),
      rotX: parseNumber(this.getAttribute("rot-x")),
      rotY: parseNumber(this.getAttribute("rot-y")),
      target: parseVec3(this.getAttribute("target")),
      distance: parseNumber(this.getAttribute("distance")),
    };
  }

  private _mount(): void {
    if (this._camera) return;
    const opts = this._readOptions();
    this._camera = createPolyOrthographicCamera(opts);
    this.dispatchEvent(new CustomEvent("polycss:camera-ready", { bubbles: false }));
  }

  private _teardown(): void {
    this._camera = null;
  }

  connectedCallback(): void {
    this._mount();
  }

  disconnectedCallback(): void {
    this._teardown();
  }

  attributeChangedCallback(
    name: string,
    oldValue: string | null,
    newValue: string | null,
  ): void {
    if (oldValue === newValue) return;
    if (!this._camera) return;
    const patch = parseSingleCameraAttrPatch(name, newValue);
    if (!patch) return;
    this._camera.update(patch);
    notifyOwnedScenes(this, this._camera);
  }
}
