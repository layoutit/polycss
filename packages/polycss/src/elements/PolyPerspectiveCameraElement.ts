/**
 * <poly-perspective-camera> — standalone perspective camera element.
 *
 * Pure camera context provider wrapping `createLiveRuntimeCamera`. Descendant
 * `<poly-scene>` elements pick up this camera handle via `getCamera()` and own
 * the single `.polycss-camera` viewport element — avoiding child reparenting
 * cascades and duplicate perspective wrappers.
 *
 * Attributes (all optional):
 *   perspective   — number, CSS perspective in pixels (default 32000)
 *   zoom          — number
 *   rot-x         — number, degrees (default 65)
 *   rot-y         — number, degrees (default 45)
 *   target        — "x,y,z" comma-separated world coordinates
 *   distance      — number, camera pull-back in CSS pixels
 */
import type { PolyPerspectiveCameraHandle } from "../api/createPolyCamera";
import { createLiveRuntimeCamera } from "../api/cameraSnapshotAttrs";
import { parseNumber, parseVec3 } from "./parseAttr";
import { notifyOwnedScenes, parseSingleCameraAttrPatch } from "./sceneReady";

const ELEMENT_BASE: typeof HTMLElement =
  typeof HTMLElement !== "undefined"
    ? HTMLElement
    : (class {} as unknown as typeof HTMLElement);

const OBSERVED_ATTRS = [
  "perspective",
  "zoom",
  "rot-x",
  "rot-y",
  "target",
  "distance",
] as const;


export class PolyPerspectiveCameraElement extends ELEMENT_BASE {
  static get observedAttributes(): string[] {
    return [...OBSERVED_ATTRS];
  }

  private _camera: PolyPerspectiveCameraHandle | null = null;

  /** Returns the camera handle, or null if not yet connected. */
  getCamera(): PolyPerspectiveCameraHandle | null {
    return this._camera;
  }

  private _readOptions() {
    return {
      perspective: parseNumber(this.getAttribute("perspective")),
      zoom: parseNumber(this.getAttribute("zoom")),
      rotX: parseNumber(this.getAttribute("rot-x")),
      rotY: parseNumber(this.getAttribute("rot-y")),
      target: parseVec3(this.getAttribute("target")),
      distance: parseNumber(this.getAttribute("distance")),
    };
  }

  private _readPerspectiveStyle(): string {
    const px = parseNumber(this.getAttribute("perspective"));
    return px !== undefined && px > 0 ? `${px}px` : "32000px";
  }

  private _mount(): void {
    if (this._camera) return;
    const opts = this._readOptions();
    const initialPerspectiveStyle = this._readPerspectiveStyle();
    this._camera = createLiveRuntimeCamera({
      initialProjection: "perspective",
      initialPerspectiveStyle,
      zoom: opts.zoom,
      rotX: opts.rotX,
      rotY: opts.rotY,
      target: opts.target,
      distance: opts.distance,
      getProjection: () => "perspective",
      getPerspectiveStyle: () => this._readPerspectiveStyle(),
    }) as PolyPerspectiveCameraHandle;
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
    if (name === "perspective") {
      // Live perspective getter on this._camera now reflects the updated px;
      // push through to every owned descendant <poly-scene>.
      notifyOwnedScenes(this, this._camera);
      return;
    }
    const patch = parseSingleCameraAttrPatch(name, newValue);
    if (!patch) return;
    this._camera.update(patch);
    notifyOwnedScenes(this, this._camera);
  }
}
