/**
 * Shared base custom element for `<poly-orbit-controls>` and
 * `<poly-map-controls>`.
 */
import type { PolySceneHandle } from "../api/createPolyScene";
import {
  BASE_DEFAULTS,
  type PolyControlsBaseOptions,
  type PolyControlsHandle,
} from "../api/controls/common";
import { parseNumber, parseBoolAttr, parseInvert, parseAxis } from "./parseAttr";
import { findSceneElement, getSceneHandle, waitForSceneReady } from "./sceneReady";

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
    return {
      drag: parseBoolAttr(this.getAttribute("drag")) ?? BASE_DEFAULTS.drag,
      wheel: parseBoolAttr(this.getAttribute("wheel")) ?? BASE_DEFAULTS.wheel,
      dolly: parseBoolAttr(this.getAttribute("dolly")) ?? BASE_DEFAULTS.dolly,
      minDistance: parseNumber(this.getAttribute("min-distance")) ?? BASE_DEFAULTS.minDistance,
      maxDistance: parseNumber(this.getAttribute("max-distance")) ?? BASE_DEFAULTS.maxDistance,
      invert: parseInvert(this.getAttribute("invert")) ?? BASE_DEFAULTS.invert,
      minZoom: parseNumber(this.getAttribute("zoom-min")) ?? BASE_DEFAULTS.minZoom,
      maxZoom: parseNumber(this.getAttribute("zoom-max")) ?? BASE_DEFAULTS.maxZoom,
      animate: this._readAnimate() ?? BASE_DEFAULTS.animate,
    };
  }

  private _clearPendingReady(): void {
    this._pendingReadyCleanup?.();
    this._pendingReadyCleanup = null;
  }

  private _attach(): void {
    if (this._controls) return;
    this._clearPendingReady();
    const sceneEl = findSceneElement(this);
    const handle = getSceneHandle(sceneEl);
    if (!handle) {
      if (sceneEl) {
        this._pendingReadyCleanup = waitForSceneReady(sceneEl, () => {
          this._pendingReadyCleanup = null;
          if (this.isConnected) this._attach();
        });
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
