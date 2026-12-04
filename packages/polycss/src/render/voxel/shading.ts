import type {
  PolyAmbientLight,
  PolyDirectionalLight,
  Vec3,
} from "@layoutit/polycss-core";
import {
  parsePureColor,
  rgbToHex,
  shadePolygon,
} from "@layoutit/polycss-core";

interface RGB {
  r: number;
  g: number;
  b: number;
  alpha: number;
}

const DEFAULT_LIGHT_DIR: Vec3 = [0.4, -0.7, 0.59];
const DEFAULT_LIGHT_COLOR = "#ffffff";
const DEFAULT_LIGHT_INTENSITY = 1;
const DEFAULT_AMBIENT_COLOR = "#ffffff";
const DEFAULT_AMBIENT_INTENSITY = 0.4;

function parseColor(input: string): RGB {
  const parsed = parsePureColor(input);
  if (!parsed) return { r: 255, g: 255, b: 255, alpha: 1 };
  return {
    r: parsed.rgb[0],
    g: parsed.rgb[1],
    b: parsed.rgb[2],
    alpha: parsed.alpha,
  };
}

function clampChannel(value: number): number {
  return Math.round(Math.max(0, Math.min(255, value)));
}

export function canonicalBrushColor(input: string | undefined): string {
  if (!input) return "#cccccc";
  const parsed = parsePureColor(input);
  if (!parsed) return input;
  const rgb: RGB = {
    r: parsed.rgb[0],
    g: parsed.rgb[1],
    b: parsed.rgb[2],
    alpha: parsed.alpha,
  };
  if (rgb.alpha < 1) {
    const alpha = Math.round(Math.max(0, rgb.alpha) * 1000) / 1000;
    return `rgba(${clampChannel(rgb.r)}, ${clampChannel(rgb.g)}, ${clampChannel(rgb.b)}, ${alpha})`;
  }
  return rgbToHex(rgb);
}

export function shadeBrushColor(
  normal: Vec3,
  baseColor: string,
  directionalLight: PolyDirectionalLight | undefined,
  ambientLight: PolyAmbientLight | undefined,
): string {
  const lightDir = directionalLight?.direction ?? DEFAULT_LIGHT_DIR;
  const lightLen = Math.hypot(lightDir[0], lightDir[1], lightDir[2]) || 1;
  const lx = lightDir[0] / lightLen;
  const ly = lightDir[1] / lightLen;
  const lz = lightDir[2] / lightLen;
  const directScale = Math.max(0, directionalLight?.intensity ?? DEFAULT_LIGHT_INTENSITY) *
    Math.max(0, normal[0] * lx + normal[1] * ly + normal[2] * lz);
  const ambientIntensity = Math.max(0, ambientLight?.intensity ?? DEFAULT_AMBIENT_INTENSITY);
  const lightColor = directionalLight?.color ?? DEFAULT_LIGHT_COLOR;
  const ambientColor = ambientLight?.color ?? DEFAULT_AMBIENT_COLOR;
  // Delegate to the same physically-based Lambert (sRGB→linear, /π, sRGB
  // back) that polygon meshes use, so voxel brushes match Three.js parity.
  // Without this the voxel path used pre-parity multiply-in-sRGB, which
  // came out ~π× brighter than the polygon-path shading for the same
  // light + base color (visible as blown-out voxel scenes vs polygon
  // scenes side by side).
  const shaded = shadePolygon(baseColor, directScale, lightColor, ambientColor, ambientIntensity);
  // Preserve alpha when the source had it (rare but supported for
  // translucent voxels). shadePolygon returns a hex string; if the input
  // had non-1 alpha, re-attach it via rgba(...).
  const base = parseColor(baseColor);
  if (base.alpha >= 1) return shaded;
  const r = parseInt(shaded.slice(1, 3), 16);
  const g = parseInt(shaded.slice(3, 5), 16);
  const b = parseInt(shaded.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${base.alpha})`;
}
