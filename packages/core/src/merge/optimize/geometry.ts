import { crossVec } from "../../math/vec3";
import type { Polygon, TextureTriangle, Vec2, Vec3 } from "../../types";
import { cloneTextureTriangles, fanTextureTriangles } from "../textureTriangles";
import type { PlaneFit, PreprocessCache, VertexPositionMove } from "./types";

export function polygonRenderCost(polygons: Polygon[]): number {
  let cost = 0;
  for (const polygon of polygons) {
    const vertexCount = polygon.vertices.length;
    const irregularPenalty = vertexCount <= 4 ? 0 : Math.min(4, vertexCount - 4) * 0.12;
    const texturePenalty = polygon.texture || polygon.material?.texture || polygon.textureTriangles?.length ? 0.15 : 0;
    cost += 1 + irregularPenalty + texturePenalty;
  }
  return cost;
}

export function snappedPolygonsForMerge(polygons: Polygon[], cache?: PreprocessCache): Polygon[] {
  if (!cache) return snapGeometryForMerge(polygons);
  if (!cache.snapped) cache.snapped = snapGeometryForMerge(polygons);
  return cache.snapped;
}

export function snapGeometryForMerge(polygons: Polygon[]): Polygon[] {
  const geometryEpsilon = geometrySnapEpsilon(polygons);
  const uvEpsilon = 1e-4;
  if (geometryEpsilon <= 0) return polygons;

  const vertices = createVec3Snapper(geometryEpsilon);
  const uvs = createVec2Snapper(uvEpsilon);
  let anyChanged = false;

  const snapped = polygons.map((polygon) => {
    let changed = false;
    const snapVertex = (vertex: Vec3): Vec3 => {
      const next = vertices.snap(vertex);
      if (!eqVec(next, vertex)) changed = true;
      return next;
    };
    const snappedVertices = polygon.vertices.map(snapVertex);
    const snappedUvs = polygon.uvs && polygon.uvs.length === polygon.vertices.length
      ? polygon.uvs.map((uv) => {
        const next = uvs.snap(uv);
        if (!eqUv(next, uv)) changed = true;
        return next;
      })
      : undefined;
    const snappedTextureTriangles = mapTextureTriangleVertices(polygon.textureTriangles, snapVertex);
    if (!changed && !polygon.texture) return polygon;
    const snappedPolygon: Polygon = {
      ...polygon,
      vertices: snappedVertices,
      ...(snappedUvs ? { uvs: snappedUvs } : {}),
      ...(snappedTextureTriangles ? { textureTriangles: snappedTextureTriangles } : {}),
    };
    anyChanged = true;
    return {
      ...snappedPolygon,
      ...(snappedPolygon.texture
        ? { textureTriangles: textureTrianglesForPolygon(snappedPolygon) }
        : {}),
    };
  });
  return anyChanged ? snapped : polygons;
}

export function geometrySnapEpsilon(polygons: Polygon[]): number {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (const polygon of polygons) {
    for (const [x, y, z] of polygon.vertices) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      minZ = Math.min(minZ, z);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      maxZ = Math.max(maxZ, z);
    }
  }

  if (!Number.isFinite(minX)) return 0;
  const diagonal = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ);
  if (diagonal <= 0) return 0;
  return Math.min(0.025, Math.max(0.0001, diagonal * 0.00025));
}

function createVec3Snapper(epsilon: number) {
  const buckets = new Map<string, Vec3[]>();
  const cell = (value: number) => Math.floor(value / epsilon);
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

  return {
    snap(input: Vec3): Vec3 {
      const cx = cell(input[0]);
      const cy = cell(input[1]);
      const cz = cell(input[2]);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            const bucket = buckets.get(key(cx + dx, cy + dy, cz + dz));
            if (!bucket) continue;
            for (const candidate of bucket) {
              if (distanceVec(input, candidate) <= epsilon) {
                return [candidate[0], candidate[1], candidate[2]];
              }
            }
          }
        }
      }

      const snapped: Vec3 = [input[0], input[1], input[2]];
      const bucketKey = key(cx, cy, cz);
      const bucket = buckets.get(bucketKey);
      if (bucket) bucket.push(snapped);
      else buckets.set(bucketKey, [snapped]);
      return snapped;
    },
  };
}

function createVec2Snapper(epsilon: number) {
  const buckets = new Map<string, Vec2[]>();
  const cell = (value: number) => Math.floor(value / epsilon);
  const key = (x: number, y: number) => `${x},${y}`;

  return {
    snap(input: Vec2): Vec2 {
      const cx = cell(input[0]);
      const cy = cell(input[1]);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const bucket = buckets.get(key(cx + dx, cy + dy));
          if (!bucket) continue;
          for (const candidate of bucket) {
            if (Math.hypot(input[0] - candidate[0], input[1] - candidate[1]) <= epsilon) {
              return [candidate[0], candidate[1]];
            }
          }
        }
      }

      const snapped: Vec2 = [input[0], input[1]];
      const bucketKey = key(cx, cy);
      const bucket = buckets.get(bucketKey);
      if (bucket) bucket.push(snapped);
      else buckets.set(bucketKey, [snapped]);
      return snapped;
    },
  };
}

export function textureTrianglesForPolygon(polygon: Polygon): TextureTriangle[] | undefined {
  if (!polygon.texture) return undefined;
  if (polygon.textureTriangles?.length) return cloneTextureTriangles(polygon.textureTriangles);
  if (polygon.uvs && polygon.uvs.length === polygon.vertices.length) {
    return fanTextureTriangles(polygon.vertices, polygon.uvs);
  }
  return undefined;
}

export function textureTrianglesForPolygons(polygons: Polygon[]): TextureTriangle[] | undefined {
  const triangles = polygons.flatMap((polygon) => textureTrianglesForPolygon(polygon) ?? []);
  return triangles.length > 0 ? triangles : undefined;
}

export function mapTextureTriangleVertices(
  triangles: TextureTriangle[] | undefined,
  mapVertex: (vertex: Vec3) => Vec3,
): TextureTriangle[] | undefined {
  if (!triangles?.length) return undefined;
  return triangles.map((triangle) => ({
    vertices: triangle.vertices.map(mapVertex) as [Vec3, Vec3, Vec3],
    uvs: triangle.uvs.map((uv) => [...uv] as Vec2) as [Vec2, Vec2, Vec2],
  }));
}

export function averagedVertexPositionMoves(moves: VertexPositionMove[]): Map<string, Vec3> {
  const totals = new Map<string, { x: number; y: number; z: number; count: number }>();
  for (const move of moves) {
    const total = totals.get(move.key);
    if (total) {
      total.x += move.target[0];
      total.y += move.target[1];
      total.z += move.target[2];
      total.count += 1;
    } else {
      totals.set(move.key, {
        x: move.target[0],
        y: move.target[1],
        z: move.target[2],
        count: 1,
      });
    }
  }

  const averaged = new Map<string, Vec3>();
  for (const [key, total] of totals) {
    averaged.set(key, [
      total.x / total.count,
      total.y / total.count,
      total.z / total.count,
    ]);
  }
  return averaged;
}

export function vertexPositionMovesForProjection(source: Polygon[], projected: Polygon[]): VertexPositionMove[] {
  const moves: VertexPositionMove[] = [];
  for (let i = 0; i < source.length; i++) {
    const sourceVertices = source[i].vertices;
    const projectedVertices = projected[i]?.vertices;
    if (!projectedVertices || projectedVertices.length !== sourceVertices.length) continue;
    for (let j = 0; j < sourceVertices.length; j++) {
      moves.push({
        key: vertexKey(sourceVertices[j]),
        target: projectedVertices[j],
      });
    }
    const sourceTriangles = source[i].textureTriangles ?? [];
    const projectedTriangles = projected[i]?.textureTriangles ?? [];
    for (let j = 0; j < sourceTriangles.length; j++) {
      const projectedTriangle = projectedTriangles[j];
      if (!projectedTriangle) continue;
      for (let k = 0; k < sourceTriangles[j].vertices.length; k++) {
        moves.push({
          key: vertexKey(sourceTriangles[j].vertices[k]),
          target: projectedTriangle.vertices[k],
        });
      }
    }
  }
  return moves;
}

export function textureTriangleVertexProjectionMoves(polygons: Polygon[], fit: PlaneFit): VertexPositionMove[] {
  const moves: VertexPositionMove[] = [];
  for (const polygon of polygons) {
    for (const triangle of polygon.textureTriangles ?? []) {
      for (const vertex of triangle.vertices) {
        moves.push({
          key: vertexKey(vertex),
          target: projectVecToPlane(vertex, fit),
        });
      }
    }
  }
  return moves;
}

export function applyVertexPositionMoves(polygons: Polygon[], moves: Map<string, Vec3>): Polygon[] {
  return polygons.map((polygon) => {
    let changed = false;
    const moveVertex = (vertex: Vec3): Vec3 => {
      const target = moves.get(vertexKey(vertex));
      if (!target) return vertex;
      changed = true;
      return target;
    };
    const vertices = polygon.vertices.map(moveVertex);
    const textureTriangles = mapTextureTriangleVertices(polygon.textureTriangles, moveVertex);
    return changed ? {
      ...polygon,
      vertices,
      ...(textureTriangles ? { textureTriangles } : {}),
    } : polygon;
  });
}

export function materialKeyForPolygon(polygon: Polygon): string {
  return [
    polygon.color ?? "#cccccc",
    polygon.texture ?? "",
    polygon.texture && polygon.textureWrap ? `${polygon.textureWrap.s}/${polygon.textureWrap.t}` : "",
    polygon.texture && polygon.textureAlphaMode ? polygon.textureAlphaMode : "",
    polygon.uvs ? "uv" : "plain",
    polygon.doubleSided === true ? "double-sided" : "single-sided",
  ].join("|");
}

export function planeOfPolygon(polygon: Polygon): { normal: Vec3; area: number } | null {
  const vertices = polygon.vertices;
  if (!vertices || vertices.length < 3) return null;

  let nx = 0;
  let ny = 0;
  let nz = 0;
  const origin = vertices[0];
  for (let i = 1; i < vertices.length - 1; i++) {
    const a = subVec(vertices[i], origin);
    const b = subVec(vertices[i + 1], origin);
    const cross = crossVec(a, b);
    nx += cross[0];
    ny += cross[1];
    nz += cross[2];
  }

  const len = Math.hypot(nx, ny, nz);
  if (len <= 1e-10) return null;
  return {
    normal: [nx / len, ny / len, nz / len],
    area: len / 2,
  };
}

export function hasTextureMergeState(polygon: Polygon): boolean {
  return Boolean(polygon.texture || polygon.material?.texture || polygon.textureTriangles?.length);
}

export function canUseTexturedLossyMerge(a: Polygon, b: Polygon): boolean {
  if (!a.texture || !b.texture || a.texture !== b.texture) return false;
  if ((a.textureWrap?.s ?? "") !== (b.textureWrap?.s ?? "")) return false;
  if ((a.textureWrap?.t ?? "") !== (b.textureWrap?.t ?? "")) return false;
  if ((a.textureAlphaMode ?? "") !== (b.textureAlphaMode ?? "")) return false;
  if (a.material?.texture || b.material?.texture) return false;
  if (!a.uvs || !b.uvs) return false;
  if (a.uvs.length !== a.vertices.length || b.uvs.length !== b.vertices.length) return false;

  const shared = sharedEdgeIndices(a, b);
  if (!shared) return false;
  const [ai0, ai1, bi0, bi1] = shared;
  return eqUv(a.uvs[ai0], b.uvs[bi0]) && eqUv(a.uvs[ai1], b.uvs[bi1]);
}

export function sharedEdgeIndices(a: Polygon, b: Polygon): [number, number, number, number] | null {
  for (let ai0 = 0; ai0 < a.vertices.length; ai0++) {
    const ai1 = (ai0 + 1) % a.vertices.length;
    for (let bi0 = 0; bi0 < b.vertices.length; bi0++) {
      const bi1 = (bi0 + 1) % b.vertices.length;
      if (eqVec(a.vertices[ai0], b.vertices[bi0]) && eqVec(a.vertices[ai1], b.vertices[bi1])) {
        return [ai0, ai1, bi0, bi1];
      }
      if (eqVec(a.vertices[ai0], b.vertices[bi1]) && eqVec(a.vertices[ai1], b.vertices[bi0])) {
        return [ai0, ai1, bi1, bi0];
      }
    }
  }
  return null;
}

export function edgeKey(a: Vec3, b: Vec3): string {
  const ak = vertexKey(a);
  const bk = vertexKey(b);
  return ak < bk ? `${ak}|${bk}` : `${bk}|${ak}`;
}

export function vertexKey(vertex: Vec3): string {
  return `${vertex[0]},${vertex[1]},${vertex[2]}`;
}

export function eqVec(a: Vec3, b: Vec3): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

export function eqUv(a: Vec2, b: Vec2): boolean {
  return Math.abs(a[0] - b[0]) <= 1e-4 && Math.abs(a[1] - b[1]) <= 1e-4;
}

export function subVec(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function dotVec(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function distanceVec(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function normalizeVec(value: Vec3): Vec3 | null {
  const length = Math.hypot(value[0], value[1], value[2]);
  if (length <= 1e-10) return null;
  return [value[0] / length, value[1] / length, value[2] / length];
}

export function signedPlaneDistance(vertex: Vec3, fit: PlaneFit): number {
  return dotVec(subVec(vertex, fit.point), fit.normal);
}

export function projectVecToPlane(vertex: Vec3, fit: PlaneFit): Vec3 {
  const distance = signedPlaneDistance(vertex, fit);
  return [
    vertex[0] - fit.normal[0] * distance,
    vertex[1] - fit.normal[1] * distance,
    vertex[2] - fit.normal[2] * distance,
  ];
}
