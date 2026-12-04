import { crossVec } from "../../math/vec3";
import type { Polygon, Vec2, Vec3 } from "../../types";
import {
  applyVertexPositionMoves,
  averagedVertexPositionMoves,
  canUseTexturedLossyMerge,
  dotVec,
  edgeKey,
  hasTextureMergeState,
  materialKeyForPolygon,
  normalizeVec,
  planeOfPolygon,
  projectVecToPlane,
  sharedEdgeIndices,
  signedPlaneDistance,
  subVec,
  textureTrianglesForPolygons,
  textureTriangleVertexProjectionMoves,
  vertexKey,
} from "./geometry";
import type {
  PairCandidate,
  PairCandidateRank,
  PlaneFit,
  PlaneNormalizeMeta,
  PreparedPairCandidate,
  PreprocessCache,
  ResolvedGeometryNormalizeOptions,
  TrianglePairSourceCache,
} from "./types";

const PREPARED_PAIR_MAX_ANGLE_DEG = 60;
const PREPARED_PAIR_MAX_BOUNDARY_DISPLACEMENT = 0.06;

export function mergeIsolatedTrianglePairs(
  polygons: Polygon[],
  options: ResolvedGeometryNormalizeOptions,
  cache?: PreprocessCache,
): Polygon[] {
  const source = trianglePairSourceFor(polygons, cache);

  const candidates: PairCandidate[] = [];
  for (const prepared of preparedPairCandidatesFor(polygons, source)) {
    if (preparedPairCandidateMatchesOptions(prepared, options)) {
      candidates.push(prepared.candidate);
    }
  }
  const selected = choosePairCandidates(candidates);
  if (selected.length === 0) return polygons;

  return buildIsolatedTrianglePairOutput(polygons, selected);
}

function trianglePairSourceFor(
  polygons: Polygon[],
  cache?: PreprocessCache,
): TrianglePairSourceCache {
  if (cache?.trianglePairSource?.polygons === polygons) return cache.trianglePairSource;

  const metas = polygons.map((polygon): PlaneNormalizeMeta | null => {
    const plane = planeOfPolygon(polygon);
    if (!plane) return null;
    return {
      polygon,
      normal: plane.normal,
      area: plane.area,
      materialKey: materialKeyForPolygon(polygon),
    };
  });
  const edgeOwners = new Map<string, number[]>();
  for (let i = 0; i < polygons.length; i++) {
    const polygon = polygons[i];
    if (polygon.vertices.length !== 3 || !metas[i]) continue;
    for (let j = 0; j < polygon.vertices.length; j++) {
      const key = edgeKey(polygon.vertices[j], polygon.vertices[(j + 1) % polygon.vertices.length]);
      const owners = edgeOwners.get(key);
      if (owners) owners.push(i);
      else edgeOwners.set(key, [i]);
    }
  }

  const edgeOwnerPairs: Array<[number, number]> = [];
  for (const owners of edgeOwners.values()) {
    if (owners.length === 2) edgeOwnerPairs.push([owners[0], owners[1]]);
  }

  const source = { polygons, metas, edgeOwnerPairs };
  if (cache) cache.trianglePairSource = source;
  return source;
}

function preparedPairCandidatesFor(
  polygons: Polygon[],
  source: TrianglePairSourceCache,
): PreparedPairCandidate[] {
  if (source.preparedCandidates) return source.preparedCandidates;
  const prepared: PreparedPairCandidate[] = [];
  for (const [a, b] of source.edgeOwnerPairs) {
    const candidate = prepareTrianglePairCandidate(a, b, polygons, source.metas);
    if (candidate) prepared.push(candidate);
  }
  source.preparedCandidates = prepared;
  return prepared;
}

function preparedPairCandidateMatchesOptions(
  prepared: PreparedPairCandidate,
  options: ResolvedGeometryNormalizeOptions,
): boolean {
  const minNormalDot = Math.cos((options.maxAngleDeg * Math.PI) / 180);
  return prepared.normalDot >= minNormalDot &&
    prepared.maxDistance <= Math.min(options.maxPlaneDisplacement, options.maxBoundaryDisplacement);
}

function buildIsolatedTrianglePairOutput(
  polygons: Polygon[],
  selected: PairCandidate[],
): Polygon[] {
  const replacements = new Map<number, Polygon>();
  const skipped = new Set<number>();
  const vertexMoves = averagedVertexPositionMoves(selected.flatMap((candidate) => candidate.vertexMoves));
  for (const candidate of selected) {
    const outputIndex = Math.min(candidate.a, candidate.b);
    replacements.set(outputIndex, candidate.polygon);
    skipped.add(Math.max(candidate.a, candidate.b));
  }

  const output: Polygon[] = [];
  for (let i = 0; i < polygons.length; i++) {
    const replacement = replacements.get(i);
    if (replacement) {
      output.push(replacement);
      continue;
    }
    if (skipped.has(i)) continue;
    output.push(polygons[i]);
  }
  return vertexMoves.size > 0 ? applyVertexPositionMoves(output, vertexMoves) : output;
}

function choosePairCandidates(candidates: PairCandidate[]): PairCandidate[] {
  if (candidates.length > 3000) return choosePairCandidatesStatic(candidates);
  return choosePairCandidatesDynamic(candidates);
}

function choosePairCandidatesStatic(candidates: PairCandidate[]): PairCandidate[] {
  const pairDegrees = new Map<number, number>();
  for (const candidate of candidates) {
    pairDegrees.set(candidate.a, (pairDegrees.get(candidate.a) ?? 0) + 1);
    pairDegrees.set(candidate.b, (pairDegrees.get(candidate.b) ?? 0) + 1);
  }

  const sorted = [...candidates].sort((a, b) => {
    const degreeA = (pairDegrees.get(a.a) ?? 0) + (pairDegrees.get(a.b) ?? 0);
    const degreeB = (pairDegrees.get(b.a) ?? 0) + (pairDegrees.get(b.b) ?? 0);
    return degreeA - degreeB || a.score - b.score;
  });

  const used = new Set<number>();
  const selected: PairCandidate[] = [];
  for (const candidate of sorted) {
    if (used.has(candidate.a) || used.has(candidate.b)) continue;
    used.add(candidate.a);
    used.add(candidate.b);
    selected.push(candidate);
  }
  return selected;
}

function choosePairCandidatesDynamic(candidates: PairCandidate[]): PairCandidate[] {
  const incident = new Map<number, number[]>();
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const aIncident = incident.get(candidate.a);
    if (aIncident) aIncident.push(i);
    else incident.set(candidate.a, [i]);
    const bIncident = incident.get(candidate.b);
    if (bIncident) bIncident.push(i);
    else incident.set(candidate.b, [i]);
  }

  const selected: PairCandidate[] = [];
  const live = new Array(candidates.length).fill(true);
  const liveIncidentCount = new Map<number, number>();
  const heap = new PairCandidateRankHeap();

  for (const [polygon, list] of incident) liveIncidentCount.set(polygon, list.length);
  const liveDegree = (candidate: PairCandidate): number =>
    (liveIncidentCount.get(candidate.a) ?? 0) + (liveIncidentCount.get(candidate.b) ?? 0);
  const pushRank = (index: number): void => {
    const candidate = candidates[index];
    heap.push({
      degree: liveDegree(candidate),
      score: candidate.score,
      index,
    });
  };
  const invalidate = (index: number, changedPolygons: Set<number>): void => {
    if (!live[index]) return;
    live[index] = false;
    const candidate = candidates[index];
    for (const polygon of [candidate.a, candidate.b]) {
      liveIncidentCount.set(polygon, (liveIncidentCount.get(polygon) ?? 0) - 1);
      changedPolygons.add(polygon);
    }
  };

  for (let i = 0; i < candidates.length; i++) pushRank(i);

  while (heap.size() > 0) {
    const rank = heap.pop()!;
    if (!live[rank.index]) continue;

    const candidate = candidates[rank.index];
    const degree = liveDegree(candidate);
    if (degree !== rank.degree) {
      pushRank(rank.index);
      continue;
    }

    selected.push(candidate);

    const changedPolygons = new Set<number>();
    for (const polygon of [candidate.a, candidate.b]) {
      for (const index of incident.get(polygon) ?? []) {
        invalidate(index, changedPolygons);
      }
    }

    for (const polygon of changedPolygons) {
      for (const index of incident.get(polygon) ?? []) {
        if (live[index]) pushRank(index);
      }
    }
  }
  return selected;
}

class PairCandidateRankHeap {
  private items: PairCandidateRank[] = [];

  size(): number {
    return this.items.length;
  }

  push(item: PairCandidateRank): void {
    this.items.push(item);
    let index = this.items.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (comparePairCandidateRanks(this.items[parent], this.items[index]) <= 0) break;
      [this.items[parent], this.items[index]] = [this.items[index], this.items[parent]];
      index = parent;
    }
  }

  pop(): PairCandidateRank | null {
    if (this.items.length === 0) return null;
    const top = this.items[0];
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      let index = 0;
      for (;;) {
        const left = index * 2 + 1;
        const right = left + 1;
        let best = index;
        if (left < this.items.length && comparePairCandidateRanks(this.items[left], this.items[best]) < 0) best = left;
        if (right < this.items.length && comparePairCandidateRanks(this.items[right], this.items[best]) < 0) best = right;
        if (best === index) break;
        [this.items[index], this.items[best]] = [this.items[best], this.items[index]];
        index = best;
      }
    }
    return top;
  }
}

function comparePairCandidateRanks(a: PairCandidateRank, b: PairCandidateRank): number {
  return a.degree - b.degree || a.score - b.score || a.index - b.index;
}

function prepareTrianglePairCandidate(
  aIndex: number,
  bIndex: number,
  polygons: Polygon[],
  metas: Array<PlaneNormalizeMeta | null>,
): PreparedPairCandidate | null {
  const a = polygons[aIndex];
  const b = polygons[bIndex];
  const aMeta = metas[aIndex];
  const bMeta = metas[bIndex];
  if (!aMeta || !bMeta) return null;
  if (a.vertices.length !== 3 || b.vertices.length !== 3) return null;
  if (!canApproximatePairMerge(a, b, aMeta, bMeta)) return null;

  const shared = sharedEdgeIndices(a, b);
  if (!shared) return null;
  const [ai0, ai1, bi0, bi1] = shared;
  const bGoesSameDirection = (bi0 + 1) % b.vertices.length === bi1;
  if (bGoesSameDirection) return null;

  const normalDot = Math.abs(dotVec(aMeta.normal, bMeta.normal));
  const minNormalDot = Math.cos((PREPARED_PAIR_MAX_ANGLE_DEG * Math.PI) / 180);
  if (normalDot < minNormalDot) return null;

  const aThird = (ai1 + 1) % a.vertices.length;
  const bThird = 3 - bi0 - bi1;
  const ring = [
    a.vertices[ai1],
    a.vertices[aThird],
    a.vertices[ai0],
    b.vertices[bThird],
  ];
  const fit = fitPlaneForVertices(ring);
  if (!fit) return null;

  let maxDistance = 0;
  let squaredDistance = 0;
  for (const vertex of ring) {
    const distance = Math.abs(signedPlaneDistance(vertex, fit));
    maxDistance = Math.max(maxDistance, distance);
    squaredDistance += distance * distance;
  }
  if (maxDistance > PREPARED_PAIR_MAX_BOUNDARY_DISPLACEMENT) return null;

  const projected = ring.map((vertex) => projectVecToPlane(vertex, fit));
  if (!isConvexPolygon(projected, fit.normal)) return null;
  const projectedPlane = planeOfPolygon({ vertices: projected });
  if (
    !projectedPlane ||
    dotVec(projectedPlane.normal, aMeta.normal) < 0.2 ||
    dotVec(projectedPlane.normal, bMeta.normal) < 0.2
  ) {
    return null;
  }
  const polygon: Polygon = {
    vertices: ring,
    color: a.color,
    ...(a.doubleSided ? { doubleSided: true } : {}),
    ...(a.data ? { data: { ...a.data } } : {}),
  };
  if (canUseTexturedLossyMerge(a, b) && a.uvs && b.uvs && a.texture) {
    polygon.texture = a.texture;
    if (a.textureWrap) polygon.textureWrap = { ...a.textureWrap };
    if (a.textureAlphaMode) polygon.textureAlphaMode = a.textureAlphaMode;
    polygon.uvs = [
      [...a.uvs[ai1]] as Vec2,
      [...a.uvs[aThird]] as Vec2,
      [...a.uvs[ai0]] as Vec2,
      [...b.uvs[bThird]] as Vec2,
    ];
    const textureTriangles = textureTrianglesForPolygons([a, b]);
    if (textureTriangles?.length) polygon.textureTriangles = textureTriangles;
  }

  return {
    normalDot,
    maxDistance,
    candidate: {
      a: aIndex,
      b: bIndex,
      polygon,
      vertexMoves: [
        ...ring.map((vertex, index) => ({
          key: vertexKey(vertex),
          target: projected[index],
        })),
        ...textureTriangleVertexProjectionMoves([a, b], fit),
      ],
      score: squaredDistance / ring.length + maxDistance * 0.25 + (1 - normalDot) * 0.1,
    },
  };
}

function canApproximatePairMerge(
  a: Polygon,
  b: Polygon,
  aMeta: PlaneNormalizeMeta,
  bMeta: PlaneNormalizeMeta,
): boolean {
  if (aMeta.materialKey !== bMeta.materialKey) return false;
  if (hasTextureMergeState(a) || hasTextureMergeState(b)) return canUseTexturedLossyMerge(a, b);
  return !a.uvs && !b.uvs && !a.textureTriangles?.length && !b.textureTriangles?.length;
}

function fitPlaneForVertices(vertices: Vec3[]): PlaneFit | null {
  if (vertices.length < 3) return null;
  let nx = 0;
  let ny = 0;
  let nz = 0;
  let px = 0;
  let py = 0;
  let pz = 0;
  for (let i = 0; i < vertices.length; i++) {
    const current = vertices[i];
    const next = vertices[(i + 1) % vertices.length];
    nx += (current[1] - next[1]) * (current[2] + next[2]);
    ny += (current[2] - next[2]) * (current[0] + next[0]);
    nz += (current[0] - next[0]) * (current[1] + next[1]);
    px += current[0];
    py += current[1];
    pz += current[2];
  }
  const normal = normalizeVec([nx, ny, nz]);
  if (!normal) return null;
  return {
    normal,
    point: [px / vertices.length, py / vertices.length, pz / vertices.length],
  };
}

function isConvexPolygon(vertices: Vec3[], normal: Vec3): boolean {
  let sign = 0;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    const c = vertices[(i + 2) % vertices.length];
    const turn = dotVec(crossVec(subVec(b, a), subVec(c, b)), normal);
    if (Math.abs(turn) <= 1e-9) continue;
    const nextSign = turn > 0 ? 1 : -1;
    if (sign === 0) sign = nextSign;
    else if (sign !== nextSign) return false;
  }
  return true;
}
