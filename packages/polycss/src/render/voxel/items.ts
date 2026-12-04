import type { Polygon, Vec3 } from "@layoutit/polycss-core";
import { BASE_TILE, PROJECTIVE_QUAD_BLEED } from "@layoutit/polycss-core";
import { canonicalBrushColor } from "./shading";
import type {
  DirectMatrixItem,
  VoxelSeamBleed,
  VoxelSeamSide,
  WorldAxisIndex,
} from "./types";
import { FACE_BY_NORMAL } from "./types";

interface VoxelSeamSegment {
  item: DirectMatrixItem;
  side: VoxelSeamSide;
  variableAxis: WorldAxisIndex;
  fixed: [number, number, number];
  start: number;
  end: number;
}

const VOXEL_SEAM_BLEED = PROJECTIVE_QUAD_BLEED;
const VOXEL_SEAM_EPS = 1e-6;

function zeroVoxelSeamBleed(): VoxelSeamBleed {
  return { left: 0, right: 0, top: 0, bottom: 0 };
}

function cssNormalForPolygon(polygon: Polygon): Vec3 | null {
  const vertices = polygon.vertices;
  if (vertices.length < 3) return null;
  const v0 = vertices[0];
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 1; i + 1 < vertices.length; i += 1) {
    const v1 = vertices[i];
    const v2 = vertices[i + 1];
    const e1x = v1[1] - v0[1];
    const e1y = v1[0] - v0[0];
    const e1z = v1[2] - v0[2];
    const e2x = v2[1] - v0[1];
    const e2y = v2[0] - v0[0];
    const e2z = v2[2] - v0[2];
    nx -= e1y * e2z - e1z * e2y;
    ny -= e1z * e2x - e1x * e2z;
    nz -= e1x * e2y - e1y * e2x;
  }
  const len = Math.hypot(nx, ny, nz);
  if (len <= 1e-9) return null;
  return [
    Math.round(nx / len),
    Math.round(ny / len),
    Math.round(nz / len),
  ];
}

function polygonBrush(polygon: Polygon): Omit<DirectMatrixItem, "sourceIndex"> | null {
  if (polygon.texture || polygon.material || polygon.uvs || polygon.textureTriangles) return null;
  if (polygon.vertices.length !== 4) return null;
  const normal = cssNormalForPolygon(polygon);
  const face = normal ? FACE_BY_NORMAL.get(normal.join(",")) : undefined;
  if (!face) return null;

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const v of polygon.vertices) {
    minX = Math.min(minX, v[0]);
    minY = Math.min(minY, v[1]);
    minZ = Math.min(minZ, v[2]);
    maxX = Math.max(maxX, v[0]);
    maxY = Math.max(maxY, v[1]);
    maxZ = Math.max(maxZ, v[2]);
  }

  const eps = 1e-6;
  const baseColor = canonicalBrushColor(polygon.color);
  if (Math.abs(maxZ - minZ) <= eps) {
    return {
      axis: "z",
      face,
      left: minY * BASE_TILE,
      top: minX * BASE_TILE,
      width: Math.max(0, (maxY - minY) * BASE_TILE),
      height: Math.max(0, (maxX - minX) * BASE_TILE),
      z: minZ * BASE_TILE,
      baseColor,
      bleed: zeroVoxelSeamBleed(),
    };
  }
  if (Math.abs(maxX - minX) <= eps) {
    return {
      axis: "x",
      face,
      left: minY * BASE_TILE,
      top: minZ * BASE_TILE,
      width: Math.max(0, (maxY - minY) * BASE_TILE),
      height: Math.max(0, (maxZ - minZ) * BASE_TILE),
      z: -minX * BASE_TILE,
      baseColor,
      bleed: zeroVoxelSeamBleed(),
    };
  }
  if (Math.abs(maxY - minY) <= eps) {
    return {
      axis: "y",
      face,
      left: minZ * BASE_TILE,
      top: minX * BASE_TILE,
      width: Math.max(0, (maxZ - minZ) * BASE_TILE),
      height: Math.max(0, (maxX - minX) * BASE_TILE),
      z: -minY * BASE_TILE,
      baseColor,
      bleed: zeroVoxelSeamBleed(),
    };
  }
  return null;
}

function worldLineKey(segment: VoxelSeamSegment): string {
  const coordKey = (value: number): string => String(Number(value.toFixed(6)));
  let key = `${segment.item.baseColor}|${segment.variableAxis}`;
  for (let axis = 0; axis < 3; axis += 1) {
    if (axis === segment.variableAxis) continue;
    key += `|${axis}:${coordKey(segment.fixed[axis])}`;
  }
  return key;
}

function cssPointForVertex(v: Vec3): Vec3 {
  return [v[1] * BASE_TILE, v[0] * BASE_TILE, v[2] * BASE_TILE];
}

function localPointForItem(item: DirectMatrixItem, p: Vec3): [number, number] {
  if (item.axis === "x") return [p[0], p[2]];
  if (item.axis === "y") return [p[2], p[1]];
  return [p[0], p[1]];
}

function sideForLocalEdge(
  item: DirectMatrixItem,
  a: [number, number],
  b: [number, number],
): VoxelSeamSide | null {
  const left = item.left;
  const right = item.left + item.width;
  const top = item.top;
  const bottom = item.top + item.height;
  if (Math.abs(a[0] - b[0]) <= VOXEL_SEAM_EPS) {
    if (Math.abs(a[0] - left) <= VOXEL_SEAM_EPS) return "left";
    if (Math.abs(a[0] - right) <= VOXEL_SEAM_EPS) return "right";
  }
  if (Math.abs(a[1] - b[1]) <= VOXEL_SEAM_EPS) {
    if (Math.abs(a[1] - top) <= VOXEL_SEAM_EPS) return "top";
    if (Math.abs(a[1] - bottom) <= VOXEL_SEAM_EPS) return "bottom";
  }
  return null;
}

function variableAxisForSegment(a: Vec3, b: Vec3): WorldAxisIndex | null {
  let axis: WorldAxisIndex | null = null;
  for (let i = 0; i < 3; i += 1) {
    if (Math.abs(a[i] - b[i]) <= VOXEL_SEAM_EPS) continue;
    if (axis !== null) return null;
    axis = i as WorldAxisIndex;
  }
  return axis;
}

function voxelSeamSegmentForEdge(
  item: DirectMatrixItem,
  polygon: Polygon,
  edgeIndex: number,
): VoxelSeamSegment | null {
  const vertices = polygon.vertices;
  const a = cssPointForVertex(vertices[edgeIndex]);
  const b = cssPointForVertex(vertices[(edgeIndex + 1) % vertices.length]);
  const side = sideForLocalEdge(item, localPointForItem(item, a), localPointForItem(item, b));
  if (!side) return null;
  const variableAxis = variableAxisForSegment(a, b);
  if (variableAxis === null) return null;
  const start = Math.min(a[variableAxis], b[variableAxis]);
  const end = Math.max(a[variableAxis], b[variableAxis]);
  return end - start > VOXEL_SEAM_EPS
    ? { item, side, variableAxis, fixed: a, start, end }
    : null;
}

function markVoxelSeam(segment: VoxelSeamSegment): void {
  segment.item.bleed[segment.side] = Math.max(segment.item.bleed[segment.side], VOXEL_SEAM_BLEED);
}

function applyVoxelSeamBleed(polygons: readonly Polygon[], items: DirectMatrixItem[]): void {
  const groups = new Map<string, VoxelSeamSegment[]>();
  for (const item of items) {
    const polygon = polygons[item.sourceIndex];
    if (!polygon) continue;
    for (let edgeIndex = 0; edgeIndex < polygon.vertices.length; edgeIndex += 1) {
      const segment = voxelSeamSegmentForEdge(item, polygon, edgeIndex);
      if (!segment) continue;
      const key = worldLineKey(segment);
      const group = groups.get(key);
      if (group) group.push(segment);
      else groups.set(key, [segment]);
    }
  }

  for (const segments of groups.values()) {
    if (segments.length < 2) continue;
    segments.sort((a, b) => a.start - b.start || a.end - b.end);
    let active: VoxelSeamSegment[] = [];
    for (const segment of segments) {
      active = active.filter((candidate) => candidate.end > segment.start + VOXEL_SEAM_EPS);
      for (const candidate of active) {
        if (candidate.item.sourceIndex === segment.item.sourceIndex) continue;
        markVoxelSeam(candidate);
        markVoxelSeam(segment);
      }
      active.push(segment);
    }
  }
}

export function buildDirectMatrixItems(polygons: readonly Polygon[] | undefined): DirectMatrixItem[] {
  if (!polygons?.length) return [];
  const items: DirectMatrixItem[] = [];
  for (let sourceIndex = 0; sourceIndex < polygons.length; sourceIndex += 1) {
    const polygon = polygons[sourceIndex];
    const brush = polygonBrush(polygon);
    if (!brush || brush.width <= 0 || brush.height <= 0) return [];
    items.push({
      ...brush,
      sourceIndex,
    });
  }
  applyVoxelSeamBleed(polygons, items);
  return items;
}
