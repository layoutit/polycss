import type { Polygon } from "@layoutit/polycss-react";
import type { SceneOptionsState } from "../../../types";
import { meshBbox } from "../../geometry/meshBbox";
import { snapWorldToCellCenter } from "../../geometry/snap";
import type { PlacedItem } from "../../types";

export interface PlacementSurface {
  baseWorldZ: number;
  surfaceWorldZ: number;
  minWorldX: number;
  maxWorldX: number;
  minWorldY: number;
  maxWorldY: number;
}

export type PaintLeafFace = "top" | "side" | "other";

// Post-parity `<PolyMesh position>` is `T·R·S` pivoting at the local origin,
// so visible(v) = T + S·v (no rotation here — XY surfaces are axis-aligned).
// `position[2]` is the world-Z translate, so the visible bottom of a vertex
// at v.z = minZ sits at `position[2] + scale * minZ`.
export function selectedSurfaceWorldZ(item: PlacedItem): number {
  if (!item.rawPolygons) return item.elevation ?? 0;
  const bbox = meshBbox(item.rawPolygons);
  const scale = Math.max(item.fitScale * item.scale, 0.0001);
  return item.position[2] + scale * bbox.minZ;
}

function itemTopSurfaceWorldZ(item: PlacedItem & { rawPolygons: Polygon[] }, polygons: Polygon[]): number {
  const bbox = meshBbox(polygons);
  const scale = Math.max(item.fitScale * item.scale, 0.0001);
  return item.position[2] + scale * bbox.maxZ;
}

function itemBaseSurfaceWorldZ(item: PlacedItem & { rawPolygons: Polygon[] }, polygons: Polygon[]): number {
  const bbox = meshBbox(polygons);
  const scale = Math.max(item.fitScale * item.scale, 0.0001);
  return item.position[2] + scale * bbox.minZ;
}

function transformNormalZ(transform: string): number | null {
  const matrix3d = transform.match(/^matrix3d\((.+)\)$/);
  if (matrix3d) {
    const values = matrix3d[1].split(",").map((value) => Number(value.trim()));
    if (values.length !== 16 || values.some((value) => !Number.isFinite(value))) return null;
    const nx = values[8];
    const ny = values[9];
    const nz = values[10];
    const len = Math.hypot(nx, ny, nz);
    return len > 0 ? nz / len : null;
  }

  const matrix = transform.match(/^matrix\((.+)\)$/);
  if (matrix) return 1;
  return null;
}

export function paintLeafFace(target: EventTarget | null): PaintLeafFace {
  const el = target as Element | null;
  const leaf = el?.closest("b,i,s,u") as HTMLElement | null;
  if (!leaf || !leaf.closest(".builder-placed")) return "other";
  const normalZ = transformNormalZ(getComputedStyle(leaf).transform);
  if (normalZ === null) return "other";
  if (normalZ > 0.5) return "top";
  if (Math.abs(normalZ) < 0.25) return "side";
  return "other";
}

export function placementSurfaceForItem(
  item: PlacedItem & { rawPolygons: Polygon[] },
  polygons: Polygon[],
): PlacementSurface {
  const bbox = meshBbox(polygons);
  const scale = Math.max(item.fitScale * item.scale, 0.0001);
  const rz = ((item.rotation[2] ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rz);
  const sin = Math.sin(rz);
  let minWorldX = Infinity;
  let maxWorldX = -Infinity;
  let minWorldY = Infinity;
  let maxWorldY = -Infinity;
  for (const [x, y] of [
    [bbox.minX, bbox.minY],
    [bbox.maxX, bbox.minY],
    [bbox.maxX, bbox.maxY],
    [bbox.minX, bbox.maxY],
  ] as const) {
    const dx = (x - bbox.midX) * scale;
    const dy = (y - bbox.midY) * scale;
    const worldX = item.worldX + dx * cos - dy * sin;
    const worldY = item.worldY + dx * sin + dy * cos;
    minWorldX = Math.min(minWorldX, worldX);
    maxWorldX = Math.max(maxWorldX, worldX);
    minWorldY = Math.min(minWorldY, worldY);
    maxWorldY = Math.max(maxWorldY, worldY);
  }
  return {
    baseWorldZ: itemBaseSurfaceWorldZ(item, polygons),
    surfaceWorldZ: itemTopSurfaceWorldZ(item, polygons),
    minWorldX,
    maxWorldX,
    minWorldY,
    maxWorldY,
  };
}

export function snapPlacementHit(
  hit: [number, number],
  options: Pick<SceneOptionsState, "snapToGrid" | "gridResolution">,
): [number, number] {
  if (!options.snapToGrid || options.gridResolution <= 0) return hit;
  return snapWorldToCellCenter(hit[0], hit[1], options.gridResolution);
}

export function clampHitToSurface(
  hit: [number, number],
  surface: PlacementSurface,
  options: Pick<SceneOptionsState, "snapToGrid" | "gridResolution">,
): [number, number] {
  if (!options.snapToGrid || options.gridResolution <= 0) {
    return [
      Math.min(surface.maxWorldX, Math.max(surface.minWorldX, hit[0])),
      Math.min(surface.maxWorldY, Math.max(surface.minWorldY, hit[1])),
    ];
  }

  const step = options.gridResolution;
  const minCenterX = surface.minWorldX + step / 2;
  const maxCenterX = surface.maxWorldX - step / 2;
  const minCenterY = surface.minWorldY + step / 2;
  const maxCenterY = surface.maxWorldY - step / 2;
  const centerX = (surface.minWorldX + surface.maxWorldX) / 2;
  const centerY = (surface.minWorldY + surface.maxWorldY) / 2;
  return [
    minCenterX <= maxCenterX
      ? Math.min(maxCenterX, Math.max(minCenterX, hit[0]))
      : centerX,
    minCenterY <= maxCenterY
      ? Math.min(maxCenterY, Math.max(minCenterY, hit[1]))
      : centerY,
  ];
}

export function highestSurfaceWorldZAt(
  worldX: number,
  worldY: number,
  fallback: PlacementSurface,
  placementSurfaceById: ReadonlyMap<string, PlacementSurface>,
  gridResolution: number,
): number {
  const epsilon = Math.max(0.001, gridResolution * 0.01);
  let top = fallback.surfaceWorldZ;
  for (const surface of placementSurfaceById.values()) {
    if (
      worldX >= surface.minWorldX - epsilon &&
      worldX <= surface.maxWorldX + epsilon &&
      worldY >= surface.minWorldY - epsilon &&
      worldY <= surface.maxWorldY + epsilon
    ) {
      top = Math.max(top, surface.surfaceWorldZ);
    }
  }
  return top;
}

export function computeSidePlacementTarget(
  hit: [number, number],
  surface: PlacementSurface,
  options: Pick<SceneOptionsState, "snapToGrid" | "gridResolution">,
): [number, number] {
  const step = options.gridResolution > 0
    ? options.gridResolution
    : Math.max(surface.maxWorldX - surface.minWorldX, surface.maxWorldY - surface.minWorldY, 1);
  const centerX = (surface.minWorldX + surface.maxWorldX) / 2;
  const centerY = (surface.minWorldY + surface.maxWorldY) / 2;
  const snapped = options.snapToGrid && options.gridResolution > 0
    ? snapWorldToCellCenter(hit[0], hit[1], step)
    : hit;
  const minCenterX = surface.minWorldX + step / 2;
  const maxCenterX = surface.maxWorldX - step / 2;
  const minCenterY = surface.minWorldY + step / 2;
  const maxCenterY = surface.maxWorldY - step / 2;
  const clampX = (value: number): number =>
    minCenterX <= maxCenterX
      ? Math.min(maxCenterX, Math.max(minCenterX, value))
      : centerX;
  const clampY = (value: number): number =>
    minCenterY <= maxCenterY
      ? Math.min(maxCenterY, Math.max(minCenterY, value))
      : centerY;
  const sides = [
    { axis: "x" as const, sign: -1 as const, distance: Math.abs(hit[0] - surface.minWorldX) },
    { axis: "x" as const, sign: 1 as const, distance: Math.abs(hit[0] - surface.maxWorldX) },
    { axis: "y" as const, sign: -1 as const, distance: Math.abs(hit[1] - surface.minWorldY) },
    { axis: "y" as const, sign: 1 as const, distance: Math.abs(hit[1] - surface.maxWorldY) },
  ].sort((a, b) => a.distance - b.distance);
  const side = sides[0];
  if (side.axis === "x") {
    return [
      side.sign < 0 ? surface.minWorldX - step / 2 : surface.maxWorldX + step / 2,
      clampY(snapped[1]),
    ];
  }
  return [
    clampX(snapped[0]),
    side.sign < 0 ? surface.minWorldY - step / 2 : surface.maxWorldY + step / 2,
  ];
}
