/**
 * <poly-directional-light-helper> custom element. Vanilla counterpart to the
 * React/Vue helper components. Drops a small octahedron at the directional
 * light's source position inside the nearest <poly-scene>.
 *
 * Attributes (all optional except `direction`):
 *   direction    — "x,y,z" world-frame light direction vector (required)
 *   target       — "x,y,z" world coords; usually the mesh bbox center (default 0,0,0)
 *   distance     — number, world units from target along the light direction (default 5)
 *   size         — number, marker half-extent in world units (default 0.35)
 *   color        — hex string; defaults to a warm yellow
 */
import { octahedronPolygons } from "@layoutit/polycss-core";
import type { ParseResult, Vec3 } from "@layoutit/polycss-core";
import type { PolyMeshHandle } from "../api/createPolyScene";
import type { PolySceneElement } from "./PolySceneElement";
import { parseVec3 } from "./parseAttr";

const ELEMENT_BASE: typeof HTMLElement =
  typeof HTMLElement !== "undefined"
    ? HTMLElement
    : (class {} as unknown as typeof HTMLElement);

const OBSERVED_ATTRS = [
  "direction",
  "target",
  "distance",
  "size",
  "color",
] as const;

const DEFAULT_DISTANCE = 5;
const DEFAULT_SIZE = 0.35;
const DEFAULT_COLOR = "#ffd54a";

function findScene(el: HTMLElement): PolySceneElement | null {
  return (el.closest("poly-scene") as unknown as PolySceneElement | null) ?? null;
}

function parseNumber(value: string | null, fallback: number): number {
  if (value == null) return fallback;
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : fallback;
}

export class PolyDirectionalLightHelperElement extends ELEMENT_BASE {
  static get observedAttributes(): string[] {
    return [...OBSERVED_ATTRS];
  }

  private _handle: PolyMeshHandle | null = null;

  connectedCallback(): void {
    this._mount();
  }

  disconnectedCallback(): void {
    this._tearDown();
  }

  attributeChangedCallback(
    _name: string,
    oldValue: string | null,
    newValue: string | null,
  ): void {
    if (oldValue === newValue) return;
    if (!this._handle) return;
    // direction / target / distance only affect placement — update the
    // wrapper transform without rebuilding polygons. size/color require
    // rebuilding the octahedron.
    if (_name === "size" || _name === "color") {
      this._remount();
      return;
    }
    this._handle.setTransform({ position: this._meshPosition() });
  }

  private _meshPosition(): Vec3 | undefined {
    const direction = parseVec3(this.getAttribute("direction"));
    if (!direction) return undefined;
    const target = parseVec3(this.getAttribute("target")) ?? [0, 0, 0];
    const distance = parseNumber(this.getAttribute("distance"), DEFAULT_DISTANCE);
    const [dx, dy, dz] = direction;
    const len = Math.hypot(dx, dy, dz) || 1;
    // World-frame position. setTransform/worldPositionToCss handles the
    // axis swap + ×DEFAULT_TILE conversion at the scene boundary.
    return [
      target[0] + (dx / len) * distance,
      target[1] + (dy / len) * distance,
      target[2] + (dz / len) * distance,
    ];
  }

  private _mount(): void {
    const sceneEl = findScene(this);
    if (!sceneEl) return;
    const scene = sceneEl.getScene();
    if (!scene) return;
    const size = parseNumber(this.getAttribute("size"), DEFAULT_SIZE);
    const color = this.getAttribute("color") ?? DEFAULT_COLOR;
    const parsed: ParseResult = {
      polygons: octahedronPolygons({ center: [0, 0, 0], size, color }),
      objectUrls: [],
      dispose: () => {},
      warnings: [],
    };
    this._handle = scene.add(parsed, {
      position: this._meshPosition(),
      excludeFromAutoCenter: true,
      merge: false,
    });
  }

  private _remount(): void {
    this._tearDown();
    this._mount();
  }

  private _tearDown(): void {
    if (this._handle) {
      try { this._handle.dispose(); } catch { /* ignore */ }
      this._handle = null;
    }
  }
}
