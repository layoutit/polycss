/**
 * Shared base custom element for `<poly-orbit-controls>` and
 * `<poly-map-controls>`.
 */
import { PolySceneElement } from "./PolySceneElement";
import type { PolySceneHandle } from "../api/createPolyScene";
import type { PolyControlsBaseOptions, PolyControlsHandle } from "../api/controls/common";
import { parseNumber, parseBoolAttr, parseInvert, parseAxis } from "./parseAttr";

const ELEMENT_BASE: typeof HTMLElement =
  typeof HTMLElement !== "undefined"
    ? HTMLElement
    : (class {} as unknown as typeof HTMLElement);

const OBSERVED_ATTRS = [
  "drag",
  "wheel",
  "dolly",
  "min-distance",
  "max-distance",
  "invert",
  "zoom-min",
  "zoom-max",
  "animate-speed",
  "animate-axis",
  "animate-pause-on-interaction",
] as const;

export abstract class PolyPointerControlsElement extends ELEMENT_BASE {
  static get observedAttributes(): string[] {
    return [...OBSERVED_ATTRS];
  }

  private _controls: PolyControlsHandle | null = null;
  private _pendingReadyCleanup: (() => void) | null = null;

  protected abstract _createControls(
    scene: PolySceneHandle,
    options: PolyControlsBaseOptions,
  ): PolyControlsHandle;

  getControls(): PolyControlsHandle | null {
    return this._controls;
  }

  private _readAnimate(): PolyControlsBaseOptions["animate"] | undefined {
    const speed = parseNumber(this.getAttribute("animate-speed"));
    const axis = parseAxis(this.getAttribute("animate-axis"));
    const pauseAttr = this.getAttribute("animate-pause-on-interaction");
    const hasAny =
      this.hasAttribute("animate-speed") ||
      this.hasAttribute("animate-axis") ||
      this.hasAttribute("animate-pause-on-interaction");
    if (!hasAny) return undefined;
    return {
      ...(speed !== undefined ? { speed } : {}),
      ...(axis !== undefined ? { axis } : {}),
      ...(pauseAttr !== null ? { pauseOnInteraction: parseBoolAttr(pauseAttr) } : {}),
    };
  }

  private _readOptions(): PolyControlsBaseOptions {
    const opts: PolyControlsBaseOptions = {};
    const drag = parseBoolAttr(this.getAttribute("drag"));
    if (drag !== undefined) opts.drag = drag;
    const wheel = parseBoolAttr(this.getAttribute("wheel"));
    if (wheel !== undefined) opts.wheel = wheel;
    if (this.hasAttribute("dolly")) opts.dolly = true;
    const minDistance = parseNumber(this.getAttribute("min-distance"));
    if (minDistance !== undefined) opts.minDistance = minDistance;
    const maxDistance = parseNumber(this.getAttribute("max-distance"));
    if (maxDistance !== undefined) opts.maxDistance = maxDistance;
    const invert = parseInvert(this.getAttribute("invert"));
    if (invert !== undefined) opts.invert = invert;
    const zoomMin = parseNumber(this.getAttribute("zoom-min"));
    const zoomMax = parseNumber(this.getAttribute("zoom-max"));
    if (zoomMin !== undefined) opts.minZoom = zoomMin;
    if (zoomMax !== undefined) opts.maxZoom = zoomMax;
    opts.animate = this._readAnimate() ?? false;
    return opts;
  }

  private _findScene(): PolySceneElement | null {
    let node: Node | null = this.parentNode;
    while (node) {
      if (node instanceof PolySceneElement) return node;
      node = node.parentNode;
    }
    return null;
  }

  private _clearPendingReady(): void {
    this._pendingReadyCleanup?.();
    this._pendingReadyCleanup = null;
  }

  private _attach(): void {
    if (this._controls) return;
    this._clearPendingReady();
    const sceneEl = this._findScene();
    const handle = sceneEl?.getScene();
    if (!handle) {
      if (sceneEl) {
        const onReady = (): void => {
          this._clearPendingReady();
          if (!this.isConnected) return;
          this._attach();
        };
        sceneEl.addEventListener("polycss:scene-ready", onReady);
        this._pendingReadyCleanup = () =>
          sceneEl.removeEventListener("polycss:scene-ready", onReady);
      }
      return;
    }
    this._controls = this._createControls(handle, this._readOptions());
  }

  connectedCallback(): void {
    this._attach();
  }

  disconnectedCallback(): void {
    this._clearPendingReady();
    if (this._controls) {
      this._controls.destroy();
      this._controls = null;
    }
  }

  attributeChangedCallback(
    _name: string,
    oldValue: string | null,
    newValue: string | null,
  ): void {
    if (oldValue === newValue) return;
    if (!this._controls) return;
    this._controls.update(this._readOptions());
  }
}
