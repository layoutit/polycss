/**
 * Shared prop types for PolyOrbitControls and PolyMapControls.
 */
import type {
  PolyControlsAnimateOptions,
  PolyControlsCamera,
} from "@layoutit/polycss-core";

export type { PolyControlsAnimateOptions, PolyControlsCamera } from "@layoutit/polycss-core";

export interface SharedControlsProps {
  /** Pointer-drag. Default true. */
  drag?: boolean;
  /** Wheel / pinch zoom. Default true. */
  wheel?: boolean;
  /** Dolly mode: wheel changes `distance` instead of `zoom`. Default false. */
  dolly?: boolean;
  /** Drag-direction inversion. Number = sensitivity multiplier. Default false. */
  invert?: boolean | number;
  /** Minimum zoom (CSS scale). Default 0.1. */
  minZoom?: number;
  /** Maximum zoom (CSS scale). Default 10. */
  maxZoom?: number;
  /** Minimum camera distance in CSS pixels when dolly is enabled. Default 0. */
  minDistance?: number;
  /** Maximum camera distance in CSS pixels when dolly is enabled. Default Infinity. */
  maxDistance?: number;
  /** Auto-rotate. Pass false (or omit) to disable. */
  animate?: false | PolyControlsAnimateOptions;
  /** Fires whenever the controls mutate camera state. */
  onChange?: (camera: PolyControlsCamera) => void;
  onInteractionStart?: (camera: PolyControlsCamera) => void;
  onInteractionEnd?: (camera: PolyControlsCamera) => void;
}
