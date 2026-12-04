/**
 * <poly-iframe src="…"> custom element. Vanilla counterpart to React's
 * <PolyIframe> / Vue's <PolyIframe>. A flat textured "quad" whose texture
 * is a live document instead of an atlas slice — the iframe inherits the
 * scene's preserve-3d context so `matrix3d` transforms compose naturally
 * with surrounding polygons.
 *
 * Conventions match `<poly-mesh>` post-parity:
 *   - `position` (Vec3, world units, world-axis order +X right +Y forward +Z up)
 *   - `rotation` (Vec3, Euler degrees, world XYZ)
 *   - `scale`    (number or Vec3, defaults to 1)
 *   - `width` / `height` (numbers, world units — the iframe surface size)
 *
 * The iframe is centered at the wrapper's local origin (the trailing
 * `translate(-w/2, -h/2)` in the transform string), so rotation/scale
 * pivot at the visible center — matching `<poly-icosahedron size>` and
 * other primitive shapes whose vertices straddle the origin.
 *
 * On connect: walks up to the nearest `<poly-scene>` and appends a
 * wrapper div + iframe inside the scene's `.polycss-scene` element so
 * the CSS camera transform applies. On disconnect: removes the wrapper.
 */
import { BASE_TILE, buildPolyIframeTransform } from "@layoutit/polycss-core";
import type { Vec3 } from "@layoutit/polycss-core";
import { parseVec3 } from "./parseAttr";
import { findSceneElement, waitForSceneReady } from "./sceneReady";

const ELEMENT_BASE: typeof HTMLElement =
  typeof HTMLElement !== "undefined"
    ? HTMLElement
    : (class {} as unknown as typeof HTMLElement);

const OBSERVED_ATTRS = [
  "src",
  "width",
  "height",
  "position",
  "rotation",
  "scale",
  "allow",
  "loading",
  "referrerpolicy",
  "sandbox",
  "title",
] as const;

function parseScale(value: string | null): number | Vec3 | undefined {
  if (!value) return undefined;
  if (!value.includes(",")) {
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return parseVec3(value);
}

function parseNumber(value: string | null, fallback: number): number {
  if (value === null) return fallback;
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : fallback;
}

export class PolyIframeElement extends ELEMENT_BASE {
  static get observedAttributes(): string[] {
    return [...OBSERVED_ATTRS];
  }

  private _wrapper: HTMLDivElement | null = null;
  private _iframe: HTMLIFrameElement | null = null;
  private _pendingSceneReadyCleanup: (() => void) | null = null;

  /** The iframe element this <poly-iframe> mounted, or null when detached. */
  getIframeElement(): HTMLIFrameElement | null {
    return this._iframe;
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
    if (!this._wrapper || !this._iframe) return;
    if (name === "src") {
      this._iframe.src = this.getAttribute("src") ?? "";
      return;
    }
    if (name === "allow" || name === "loading" || name === "referrerpolicy" || name === "sandbox" || name === "title") {
      const v = this.getAttribute(name);
      if (v === null) this._iframe.removeAttribute(name);
      else this._iframe.setAttribute(name, v);
      return;
    }
    // Geometry-affecting attribute: rebuild transform + iframe size.
    this._applyGeometry();
  }

  private _clearPendingSceneReady(): void {
    this._pendingSceneReadyCleanup?.();
    this._pendingSceneReadyCleanup = null;
  }

  private _mount(): void {
    if (this._wrapper) return;
    const sceneEl = findSceneElement(this);
    if (!sceneEl) return;
    // createPolyScene mounts `.polycss-scene` two levels deep inside
    // `<poly-scene>` (`<poly-scene> > .polycss-camera > .polycss-scene`).
    const sceneRoot = sceneEl.querySelector(".polycss-scene") as HTMLElement | null;
    if (!sceneRoot) {
      this._clearPendingSceneReady();
      this._pendingSceneReadyCleanup = waitForSceneReady(sceneEl, () => {
        this._pendingSceneReadyCleanup = null;
        if (this.isConnected) this._mount();
      });
      return;
    }
    const doc = this.ownerDocument;
    if (!doc) return;

    const wrapper = doc.createElement("div");
    wrapper.className = "polycss-iframe";
    wrapper.style.position = "absolute";
    wrapper.style.left = "0";
    wrapper.style.top = "0";
    wrapper.style.transformOrigin = "0 0";
    wrapper.style.transformStyle = "preserve-3d";

    const iframe = doc.createElement("iframe");
    iframe.style.display = "block";
    iframe.style.border = "0";
    iframe.style.background = "#000";
    // Forward iframe-specific attributes if they're set on the custom
    // element. Useful for autoplay (`allow="autoplay"`), iOS inline
    // playback (`playsinline` — passed via the src URL params on YouTube
    // embeds, not via an attribute), permissions, etc.
    const src = this.getAttribute("src");
    if (src) iframe.src = src;
    const allow = this.getAttribute("allow");
    if (allow) iframe.setAttribute("allow", allow);
    for (const attr of ["loading", "referrerpolicy", "sandbox", "title"] as const) {
      const v = this.getAttribute(attr);
      if (v !== null) iframe.setAttribute(attr, v);
    }

    wrapper.appendChild(iframe);
    sceneRoot.appendChild(wrapper);
    this._wrapper = wrapper;
    this._iframe = iframe;
    this._applyGeometry();
  }

  private _applyGeometry(): void {
    if (!this._wrapper || !this._iframe) return;
    const width = parseNumber(this.getAttribute("width"), 16);
    const height = parseNumber(this.getAttribute("height"), 9);
    const cssW = width * BASE_TILE;
    const cssH = height * BASE_TILE;
    this._iframe.style.width = `${cssW}px`;
    this._iframe.style.height = `${cssH}px`;
    const position = parseVec3(this.getAttribute("position"));
    const rotation = parseVec3(this.getAttribute("rotation"));
    const scale = parseScale(this.getAttribute("scale"));
    this._wrapper.style.transform = buildPolyIframeTransform(position, rotation, scale, cssW, cssH);
  }

  private _teardown(): void {
    this._clearPendingSceneReady();
    if (this._wrapper?.parentNode) {
      this._wrapper.parentNode.removeChild(this._wrapper);
    }
    this._wrapper = null;
    this._iframe = null;
  }
}
