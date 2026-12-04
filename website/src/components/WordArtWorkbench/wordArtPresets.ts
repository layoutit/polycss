import { BASE_TILE } from "@layoutit/polycss-react";
import type { Polygon } from "@layoutit/polycss-react";
import type { ExtrudeProfile, WarpShape } from "@layoutit/polycss-fonts";

export type Align = "left" | "center" | "right";
export type FillType = "solid" | "gradient" | "rainbow" | "texture" | "image";
export type FaceFill = "solid" | "texture" | "none";
export type Bezier4 = [number, number, number, number];

// Named CSS easings → cubic-bezier control points, for the custom edge profile.
const CSS_EASINGS: Record<string, Bezier4> = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
};

/** Parse a CSS easing string (`cubic-bezier(...)` or a keyword) to 4 controls. */
export function parseBezier(input: string): Bezier4 | null {
  const s = input.trim().toLowerCase();
  if (CSS_EASINGS[s]) return CSS_EASINGS[s];
  const m = /cubic-bezier\(\s*([\d.+-]+)[ ,]+([\d.+-]+)[ ,]+([\d.+-]+)[ ,]+([\d.+-]+)\s*\)/.exec(s);
  if (!m) return null;
  const p = [m[1], m[2], m[3], m[4]].map(Number) as Bezier4;
  return p.every((n) => !Number.isNaN(n)) ? p : null;
}

export const bezierToCss = (b: Bezier4) => `cubic-bezier(${b.map((n) => +n.toFixed(2)).join(", ")})`;

// Bundled voxel-style block textures (Layoutit voxels set), served locally from
// public/textures/wordart so the atlas canvas stays same-origin (no CORS taint).
export const TEXTURES: { id: string; label: string }[] = [
  { id: "dirt", label: "Dirt" }, { id: "dirt2", label: "Dirt 2" }, { id: "grass3", label: "Grass" },
  { id: "brick", label: "Brick" }, { id: "brick2", label: "Brick 2" }, { id: "wood", label: "Wood" },
  { id: "wood3", label: "Plank" }, { id: "rock", label: "Rock" }, { id: "rock3", label: "Rock 2" },
  { id: "ice", label: "Ice" }, { id: "ice3", label: "Ice 2" }, { id: "glass", label: "Glass" },
  { id: "sand", label: "Sand" }, { id: "cacti", label: "Cactus" }, { id: "mine", label: "Ore" }, { id: "mine4", label: "Ore 2" },
];

export const texUrl = (id: string) => (id ? `/textures/wordart/${id}.svg` : "");

export interface Preset {
  label: string;
  profile: ExtrudeProfile;
  depth: number;
  color: string;
  sideColor: string;
  /** Back-face color (layered look when different + offset > 0). */
  backColor?: string;
  /** Diagonal back offset for the layered block (down-right). */
  offset?: number;
  warp?: { shape: WarpShape; amount: number };
  /** Face fill (defaults to solid `color`). */
  fill?: FillType;
  gradA?: string;
  gradB?: string;
  gradAngle?: number;
  /** Block-texture ids for the front / sides / back faces. */
  faceTex?: string;
  sideTex?: string;
  backTex?: string;
  outline?: { color: string; width: number };
  /** Flat two-layer drop shadow (no extrusion walls). */
  layered?: boolean;
  /** CSS background for the preset tile thumbnail (defaults to `color`). */
  thumb?: string;
}

// Left-rail style presets — each is a full "look": extrusion, layered front/back,
// and/or a baked-in WordArt warp (like the builder's shape tiles).
export const PRESETS: Preset[] = [
  { label: "Gold Gradient", profile: "bevel", depth: 26, color: "#ffd23f", sideColor: "#7c4a12",
    fill: "gradient", gradA: "#ffe14d", gradB: "#ff7a1a", gradAngle: 270, thumb: "linear-gradient(#ffe14d,#ff7a1a)" },
  { label: "Grape Pop", profile: "flat", depth: 5, color: "#b14be0", sideColor: "#7a8cff", backColor: "#8aa0ff", offset: 14, layered: true,
    fill: "gradient", gradA: "#c45cf0", gradB: "#7a1fb8", gradAngle: 270, thumb: "linear-gradient(#c45cf0,#7a1fb8)" },
  { label: "Chrome", profile: "bevel", depth: 22, color: "#d7dde4", sideColor: "#3a2222",
    fill: "gradient", gradA: "#f4f8ff", gradB: "#9a4b4b", gradAngle: 270, thumb: "linear-gradient(#f4f8ff 45%,#9a4b4b)" },
  { label: "Rainbow", profile: "flat", depth: 10, color: "#ff5e3a", sideColor: "#7a2a55",
    fill: "rainbow", gradAngle: 0, thumb: "linear-gradient(90deg,#ff3b30,#ffcc00,#34c759,#007aff,#af52de)" },
  { label: "Sky Outline", profile: "flat", depth: 8, color: "#7ec8ff", sideColor: "#2b50b0",
    outline: { color: "#1838b8", width: 3 }, thumb: "#7ec8ff" },
  { label: "Grass Block", profile: "flat", depth: 18, color: "#6ab04c", sideColor: "#6b4a2b",
    fill: "texture", faceTex: "grass3", sideTex: "dirt", thumb: "url(/textures/wordart/grass3.svg) center/cover" },
  { label: "Brick Wall", profile: "bevel", depth: 22, color: "#a8432a", sideColor: "#7a2f1d",
    fill: "texture", faceTex: "brick", sideTex: "brick2", thumb: "url(/textures/wordart/brick.svg) center/cover" },
  { label: "Stone", profile: "flat", depth: 20, color: "#8d8d8d", sideColor: "#5a5a5a",
    fill: "texture", faceTex: "rock", sideTex: "rock3", thumb: "url(/textures/wordart/rock.svg) center/cover" },
  { label: "Ice", profile: "bevel", depth: 18, color: "#b9e6ff", sideColor: "#6aa9cc",
    fill: "texture", faceTex: "ice", sideTex: "ice3", thumb: "url(/textures/wordart/ice.svg) center/cover" },
  { label: "Gold Bevel", profile: "bevel", depth: 26, color: "#d4a82a", sideColor: "#7c5e16" },
  { label: "Retro Block", profile: "flat", depth: 6, color: "#ff4d6d", sideColor: "#3a0ca3", backColor: "#3a0ca3", offset: 16, layered: true, thumb: "#ff4d6d" },
  { label: "Arch Gold", profile: "bevel", depth: 22, color: "#e9b949", sideColor: "#8a5a12", warp: { shape: "arch", amount: 0.6 } },
  { label: "Wave Mint", profile: "round", depth: 24, color: "#7cffb2", sideColor: "#2f8f5e", warp: { shape: "wave", amount: 0.55 } },
  { label: "Ink Shadow", profile: "flat", depth: 4, color: "#e8edf2", sideColor: "#2b313b", backColor: "#2b313b", offset: 12, layered: true, thumb: "#e8edf2" },
];

export function applyCase(text: string, mode: "as-typed" | "upper" | "lower" | "title"): string {
  if (mode === "upper") return text.toUpperCase();
  if (mode === "lower") return text.toLowerCase();
  if (mode === "title") return text.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
  return text;
}

export function readable(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#000";
  const n = parseInt(m[1], 16);
  const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 150 ? "#0b0f18" : "#ffffff";
}

export function fitZoom(polygons: Polygon[], stageW: number, stageH: number, scaleX = 1, scaleY = 1): number {
  if (!polygons.length) return 0.06;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of polygons) {
    for (const v of p.vertices) {
      if (v[0] < minX) minX = v[0]; if (v[0] > maxX) maxX = v[0];
      if (v[1] < minY) minY = v[1]; if (v[1] > maxY) maxY = v[1];
      if (v[2] < minZ) minZ = v[2]; if (v[2] > maxZ) maxZ = v[2];
    }
  }
  // Flat text: Y = width (screen-right), X = height (screen-down), Z = depth.
  // As the mesh turntables, width swings into depth, so fit the larger of the
  // two. Scale X/Y are applied as a CSS transform on the mesh (not baked), so
  // multiply the base bounds by them here to frame the *scaled* word.
  const horizontal = Math.max((maxY - minY) * scaleX, maxZ - minZ);
  const vertical = (maxX - minX) * scaleY;
  const fitW = (stageW * 0.7) / (Math.max(horizontal, 1) * BASE_TILE);
  const fitH = (stageH * 0.68) / (Math.max(vertical, 1) * BASE_TILE);
  return Math.max(0.01, Math.min(0.2, Math.min(fitW, fitH)));
}
