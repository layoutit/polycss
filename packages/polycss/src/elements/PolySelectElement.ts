/**
 * <poly-select> — declarative wrapper around `createSelect`.
 *
 * Behavior element: no rendered output. Sits inside <poly-scene> and walks
 * up via parent nodes to attach itself to the parent scene.
 *
 * Attributes:
 *   multiple     — boolean attr; when present, allows multi-select
 *   clear-on-miss — enabled by default; set clear-on-miss="false" to keep
 *                   the selection when clicking the background
 *
 * Dispatches:
 *   polycss:select — fires on every selection change with
 *     { detail: { selected: PolyMeshHandle[] } }
 */
import { createSelect, type PolySelectionHandle } from "../api/createSelect";
import type { PolyMeshHandle } from "../api/createPolyScene";
import { parseBoolAttr } from "./parseAttr";
import { findSceneElement, getSceneHandle, waitForSceneReady } from "./sceneReady";

const ELEMENT_BASE: typeof HTMLElement =
  typeof HTMLElement !== "undefined"
    ? HTMLElement
    : (class {} as unknown as typeof HTMLElement);

const OBSERVED_ATTRS = [
  "multiple",
  "clear-on-miss",
] as const;

export class PolySelectElement extends ELEMENT_BASE {
  static get observedAttributes(): string[] {
    return [...OBSERVED_ATTRS];
  }

  private _selection: PolySelectionHandle | null = null;
  private _pendingReadyCleanup: (() => void) | null = null;
  private _connected = false;

  private _readOptions() {
    return {
      multiple: parseBoolAttr(this.getAttribute("multiple")) ?? false,
      clearOnMiss: parseBoolAttr(this.getAttribute("clear-on-miss")) ?? true,
      onChange: (meshes: PolyMeshHandle[]) => {
        this.dispatchEvent(
          new CustomEvent("polycss:select", {
            bubbles: true,
            detail: { selected: meshes },
          }),
        );
      },
    };
  }

  private _clearPendingReady(): void {
    this._pendingReadyCleanup?.();
    this._pendingReadyCleanup = null;
  }

  private _attach(): void {
    if (this._selection) return;
    this._clearPendingReady();
    const sceneEl = findSceneElement(this);
    const handle = getSceneHandle(sceneEl);
    if (!handle) {
      if (sceneEl) {
        this._pendingReadyCleanup = waitForSceneReady(sceneEl, () => {
          this._pendingReadyCleanup = null;
          if (this._connected) this._attach();
        });
      }
      return;
    }
    this._selection = createSelect(handle, this._readOptions());
  }

  connectedCallback(): void {
    this._connected = true;
    this._attach();
  }

  disconnectedCallback(): void {
    this._connected = false;
    this._clearPendingReady();
    if (this._selection) {
      this._selection.destroy();
      this._selection = null;
    }
  }

  attributeChangedCallback(
    _name: string,
    oldValue: string | null,
    newValue: string | null,
  ): void {
    if (oldValue === newValue) return;
    if (!this._connected) return;
    // Re-create to pick up the new options (createSelect doesn't have an update() method)
    if (this._selection) {
      this._selection.destroy();
      this._selection = null;
    }
    this._attach();
  }
}
