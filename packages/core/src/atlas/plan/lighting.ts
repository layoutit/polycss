import type { Polygon, PolyPointLight, Vec3 } from "../../types";
import {
  DEFAULT_LIGHT_DIR,
  DEFAULT_LIGHT_COLOR,
  DEFAULT_LIGHT_INTENSITY,
  DEFAULT_AMBIENT_COLOR,
  DEFAULT_AMBIENT_INTENSITY,
} from "../constants";
import type {
  PolygonBasisInfo,
  RGBFactors,
  SolidTrianglePlanOptions,
} from "../types";
import {
  textureTintFactors,
  shadePolygon,
  type PointLightContrib,
} from "../paintDefaults";

export function seamLightBrightness(
  info: PolygonBasisInfo | null,
  options: SolidTrianglePlanOptions,
): number | null {
  if (!info) return null;
  const directionalCfg = options.directionalLight;
  const ambientCfg = options.ambientLight;
  const lightDir = directionalCfg?.direction ?? DEFAULT_LIGHT_DIR;
  const lightColor = directionalCfg?.color ?? DEFAULT_LIGHT_COLOR;
  const lightIntensity = Math.max(0, directionalCfg?.intensity ?? DEFAULT_LIGHT_INTENSITY);
  const ambientColor = ambientCfg?.color ?? DEFAULT_AMBIENT_COLOR;
  const ambientIntensity = Math.max(0, ambientCfg?.intensity ?? DEFAULT_AMBIENT_INTENSITY);
  const lLen = Math.hypot(lightDir[0], lightDir[1], lightDir[2]) || 1;
  const lx = lightDir[0] / lLen, ly = lightDir[1] / lLen, lz = lightDir[2] / lLen;
  const directScale = lightIntensity * Math.max(0, info.normal[0] * lx + info.normal[1] * ly + info.normal[2] * lz);
  const tint = textureTintFactors(directScale, lightColor, ambientColor, ambientIntensity);
  return tint.r * 0.2126 + tint.g * 0.7152 + tint.b * 0.0722;
}

/**
 * Per-face point-light contributions for a polygon. Each scene point light
 * (already in MESH-LOCAL user coords via the renderer) is converted to the
 * CSS frame the polygon's `cssPts` use, then a direction-only Lambert scale
 * is computed against the face centroid + normal. Returns `undefined` when
 * there are no point lights so the shading fast path is unchanged.
 */
export function computePointContribs(
  pointLights: readonly PolyPointLight[] | undefined,
  cssPts: Vec3[],
  normal: Vec3,
  tile: number,
  elev: number,
): PointLightContrib[] | undefined {
  if (!pointLights || pointLights.length === 0) return undefined;
  let cx = 0, cy = 0, cz = 0;
  for (const p of cssPts) { cx += p[0]; cy += p[1]; cz += p[2]; }
  const inv = 1 / cssPts.length;
  cx *= inv; cy *= inv; cz *= inv;
  const out: PointLightContrib[] = [];
  for (const pl of pointLights) {
    // Mesh-local user position → CSS frame (same axis swap × tile/elev as cssPoints).
    const px = pl.position[1] * tile, py = pl.position[0] * tile, pz = pl.position[2] * elev;
    let dx = px - cx, dy = py - cy, dz = pz - cz;
    const d = Math.hypot(dx, dy, dz) || 1;
    dx /= d; dy /= d; dz /= d;
    const lambert = normal[0] * dx + normal[1] * dy + normal[2] * dz;
    if (lambert <= 0) continue;
    out.push({ color: pl.color ?? "#ffffff", scale: Math.max(0, pl.intensity ?? 1) * lambert });
  }
  return out.length ? out : undefined;
}

export function computePlanLighting(
  polygon: Polygon,
  index: number,
  pts: Vec3[],
  normal: Vec3,
  tile: number,
  elev: number,
  options: SolidTrianglePlanOptions,
): { textureTint: RGBFactors; shadedColor: string } {
  const directionalCfg = options.directionalLight;
  const ambientCfg = options.ambientLight;
  const lightDir = directionalCfg?.direction ?? DEFAULT_LIGHT_DIR;
  const lightColor = directionalCfg?.color ?? DEFAULT_LIGHT_COLOR;
  const lightIntensity = Math.max(0, directionalCfg?.intensity ?? DEFAULT_LIGHT_INTENSITY);
  const ambientColor = ambientCfg?.color ?? DEFAULT_AMBIENT_COLOR;
  const ambientIntensity = Math.max(0, ambientCfg?.intensity ?? DEFAULT_AMBIENT_INTENSITY);
  const lLen = Math.hypot(lightDir[0], lightDir[1], lightDir[2]) || 1;
  const lx = lightDir[0] / lLen, ly = lightDir[1] / lLen, lz = lightDir[2] / lLen;
  // Decoupled: directional and ambient sum independently. No (1 - ambient)
  // budget — matches three.js's lighting model.
  const occluded = options.lightOccludedPolyIndices?.has(index) ?? false;
  const directScale = occluded
    ? 0
    : lightIntensity * Math.max(0, normal[0] * lx + normal[1] * ly + normal[2] * lz);
  // Point lights are occlusion-shaded the same as directional: a polygon the
  // directional light can't reach (occluded) still gets point-light + ambient.
  const pointContribs = computePointContribs(options.pointLights, pts, normal, tile, elev);
  const textureTint = textureTintFactors(directScale, lightColor, ambientColor, ambientIntensity, pointContribs);
  const shadedColor = shadePolygon(polygon.color ?? "#cccccc", directScale, lightColor, ambientColor, ambientIntensity, pointContribs);
  return { textureTint, shadedColor };
}
