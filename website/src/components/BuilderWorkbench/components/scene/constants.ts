export const GROUND_FILL_COLORS = {
  gray: "#f5f3ea",
  dark: "#05070b",
} as const;

// The Dock's camera slider feeds a unitless 0.05–2.5 zoom value (legacy
// CSS-scale semantics shared with the gallery). Post-parity the camera
// expects px-per-world-unit, so we multiply the slider value by BASE_TILE
// (50) before handing it to the camera, and divide it back before pushing
// updates into sceneOptions. Same shape as gallery's LEGACY_ZOOM_COMPAT.
export const LEGACY_ZOOM_COMPAT = 50;
