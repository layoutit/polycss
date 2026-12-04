/**
 * <poly-transform-controls> — declarative wrapper around `createTransformControls`.
 *
 * Behavior element: no rendered output. Sits inside <poly-scene> and walks
 * up via parent nodes to attach itself to the parent scene.
 *
 * Attributes:
 *   mode      — "translate" | "rotate" (default "translate")
 *   target    — CSS selector or id of a <poly-mesh> element to attach to
 *   size      — number, gizmo size multiplier (default 1)
 *   enabled   — boolean attr (default true, presence enables)
 *
 * Dispatches standard DOM events:
 *   polycss:object-change — fires on each drag tick with
 *     { detail: { position?, rotation? } }
 */
import {
  createTransformControls,
  type PolyTransformControlsHandle,
  type PolyTransformControlsOptions,
} from "../api/createTransformControls";
import type { PolyMeshHandle } from "../api/createPolyScene";
import { parseBoolAttr, parseNumber } from "./parseAttr";
import { findSceneElement, getSceneHandle, waitForSceneReady } from "./sceneReady";

type MeshTargetElement = Element & { getMeshHandle?: () => PolyMeshHandle | null };

const ELEMENT_BASE: typeof HTMLElement =
  typeof HTMLElement !== "undefined"
    ? HTMLElement
    : (class {} as unknown as typeof HTMLElement);

const OBSERVED_ATTRS = [
  "mode",
  "target",
  "size",
  "enabled",
] as const;

function parseMode(value: string | null): "translate" | "rotate" | undefined {
  if (value === "translate" || value === "rotate") return value;
  return undefined;
}

export class PolyTransformControlsElement extends ELEMENT_BASE {
  static get observedAttributes(): string[] {
    return [...OBSERVED_ATTRS];
  }

  private _tc: PolyTransformControlsHandle | null = null;
  private _pendingReadyCleanup: (() => void) | null = null;
  private _targetListenerCleanup: (() => void) | null = null;
  private _connected = false;

  private _findTargetMesh(): MeshTargetElement | null {
    const selector = this.getAttribute("target")?.trim();
    if (!selector) return null;
    const sceneEl = findSceneElement(this);
    if (!sceneEl) return null;
    let el: Element | null = null;
    // Bare id shorthand (e.g. target="hero") first, then full CSS selector,
    // then literal id scan for ids with non-identifier characters.
    if (/^[A-Za-z_][\w-]*$/.test(selector)) {
      el = sceneEl.querySelector(`#${selector}`);
    }
    if (!el) {
      try {
        el = sceneEl.querySelector(selector);
      } catch {
        el = null;
      }
    }
    if (!el) {
      const candidates = sceneEl.querySelectorAll("[id]");
      for (let i = 0; i < candidates.length; i += 1) {
        if (candidates[i]!.id === selector) {
          el = candidates[i]!;
          break;
        }
      }
    }
    if (!el) return null;
    const candidate = el as MeshTargetElement;
    if (
      typeof candidate.getMeshHandle === "function" ||
      el.tagName.toLowerCase() === "poly-mesh"
    ) {
      return candidate;
    }
    return null;
  }

  private _readOptions(): PolyTransformControlsOptions {
    const opts: PolyTransformControlsOptions = {};
    const mode = parseMode(this.getAttribute("mode"));
    if (mode !== undefined) opts.mode = mode;
    const size = parseNumber(this.getAttribute("size"));
    if (size !== undefined) opts.size = size;
    const enabled = parseBoolAttr(this.getAttribute("enabled"));
    if (enabled !== undefined) opts.enabled = enabled;
    opts.onObjectChange = (event) => {
      this.dispatchEvent(
        new CustomEvent("polycss:object-change", {
          bubbles: true,
          detail: { position: event.position, rotation: event.rotation },
        }),
      );
    };
    return opts;
  }

  private _clearPendingReady(): void {
    this._pendingReadyCleanup?.();
    this._pendingReadyCleanup = null;
  }

  private _clearTargetListener(): void {
    this._targetListenerCleanup?.();
    this._targetListenerCleanup = null;
  }

  private _bindTarget(): void {
    this._clearTargetListener();
    if (!this._tc) return;
    const meshEl = this._findTargetMesh();
    if (!meshEl) {
      this._tc.attach(null);
      return;
    }
    const meshHandle = meshEl.getMeshHandle?.() ?? null;
    this._tc.attach(meshHandle);
    // Attach once async <poly-mesh> finishes loading (and re-attach on src reloads).
    const onLoaded = (): void => {
      if (!this._connected || !this._tc) return;
      this._tc.attach(meshEl.getMeshHandle?.() ?? null);
    };
    meshEl.addEventListener("polycss:loaded", onLoaded);
    this._targetListenerCleanup = () => {
      meshEl.removeEventListener("polycss:loaded", onLoaded);
    };
  }

  private _attach(): void {
    if (this._tc) return;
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
    this._tc = createTransformControls(handle, this._readOptions());
    this._bindTarget();
  }

  connectedCallback(): void {
    this._connected = true;
    this._attach();
  }

  disconnectedCallback(): void {
    this._connected = false;
    this._clearPendingReady();
    this._clearTargetListener();
    if (this._tc) {
      this._tc.destroy();
      this._tc = null;
    }
  }

  attributeChangedCallback(
    name: string,
    oldValue: string | null,
    newValue: string | null,
  ): void {
    if (oldValue === newValue) return;
    if (!this._connected || !this._tc) return;
    if (name === "mode") {
      this._tc.setMode(parseMode(newValue) ?? "translate");
    } else if (name === "target") {
      this._bindTarget();
    } else if (name === "size") {
      this._tc.setOptions({ size: parseNumber(newValue) ?? 1 });
    } else if (name === "enabled") {
      this._tc.setOptions({ enabled: parseBoolAttr(newValue) ?? true });
    }
  }
}
