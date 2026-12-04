/**
 * <poly-first-person-controls> — declarative wrapper around `createPolyFirstPersonControls`.
 *
 * Behavior element: no rendered output. Sits inside <poly-scene> and walks
 * up via parent nodes to attach itself to the parent scene.
 * The full options surface from createPolyFirstPersonControls is exposed via
 * kebab-case attributes:
 *
 *   <poly-first-person-controls
 *     enabled="false"
 *     look-enabled="false"
 *     move-enabled="false"
 *     jump-enabled="false"
 *     crouch-enabled="false"
 *     look-sensitivity="0.2"
 *     invert-y
 *     move-speed="8"
 *     jump-velocity="10"
 *     gravity="20"
 *     eye-height="1.7"
 *     crouch-height="1"
 *     ground-z="0"
 *     min-pitch="5"
 *     max-pitch="175"
 *   ></poly-first-person-controls>
 */
import { FIRST_PERSON_DEFAULTS } from "@layoutit/polycss-core";
import {
  createPolyFirstPersonControls,
  type PolyFirstPersonControlsHandle,
  type PolyFirstPersonControlsOptions,
} from "../api/createPolyFirstPersonControls";
import { parseNumber, parseBoolAttr } from "./parseAttr";
import { findSceneElement, getSceneHandle, waitForSceneReady } from "./sceneReady";

const ELEMENT_BASE: typeof HTMLElement =
  typeof HTMLElement !== "undefined"
    ? HTMLElement
    : (class {} as unknown as typeof HTMLElement);

const OBSERVED_ATTRS = [
  "enabled",
  "look-enabled",
  "move-enabled",
  "jump-enabled",
  "crouch-enabled",
  "look-sensitivity",
  "invert-y",
  "move-speed",
  "jump-velocity",
  "gravity",
  "eye-height",
  "crouch-height",
  "ground-z",
  "min-pitch",
  "max-pitch",
] as const;


export class PolyFirstPersonControlsElement extends ELEMENT_BASE {
  static get observedAttributes(): string[] {
    return [...OBSERVED_ATTRS];
  }

  private _controls: PolyFirstPersonControlsHandle | null = null;
  private _pendingReadyCleanup: (() => void) | null = null;

  private _readOptions(): PolyFirstPersonControlsOptions {
    return {
      enabled: parseBoolAttr(this.getAttribute("enabled")) ?? FIRST_PERSON_DEFAULTS.enabled,
      lookEnabled: parseBoolAttr(this.getAttribute("look-enabled")) ?? FIRST_PERSON_DEFAULTS.lookEnabled,
      moveEnabled: parseBoolAttr(this.getAttribute("move-enabled")) ?? FIRST_PERSON_DEFAULTS.moveEnabled,
      jumpEnabled: parseBoolAttr(this.getAttribute("jump-enabled")) ?? FIRST_PERSON_DEFAULTS.jumpEnabled,
      crouchEnabled: parseBoolAttr(this.getAttribute("crouch-enabled")) ?? FIRST_PERSON_DEFAULTS.crouchEnabled,
      lookSensitivity: parseNumber(this.getAttribute("look-sensitivity")) ?? FIRST_PERSON_DEFAULTS.lookSensitivity,
      invertY: parseBoolAttr(this.getAttribute("invert-y")) ?? FIRST_PERSON_DEFAULTS.invertY,
      moveSpeed: parseNumber(this.getAttribute("move-speed")) ?? FIRST_PERSON_DEFAULTS.moveSpeed,
      jumpVelocity: parseNumber(this.getAttribute("jump-velocity")) ?? FIRST_PERSON_DEFAULTS.jumpVelocity,
      gravity: parseNumber(this.getAttribute("gravity")) ?? FIRST_PERSON_DEFAULTS.gravity,
      eyeHeight: parseNumber(this.getAttribute("eye-height")) ?? FIRST_PERSON_DEFAULTS.eyeHeight,
      crouchHeight: parseNumber(this.getAttribute("crouch-height")) ?? FIRST_PERSON_DEFAULTS.crouchHeight,
      groundZ: parseNumber(this.getAttribute("ground-z")) ?? FIRST_PERSON_DEFAULTS.groundZ,
      minPitch: parseNumber(this.getAttribute("min-pitch")) ?? FIRST_PERSON_DEFAULTS.minPitch,
      maxPitch: parseNumber(this.getAttribute("max-pitch")) ?? FIRST_PERSON_DEFAULTS.maxPitch,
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
    this._controls = createPolyFirstPersonControls(handle, this._readOptions());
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
