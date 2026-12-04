import type { Polygon, Vec3 } from "../../types";
import {
  DEFAULT_TILE,
  RECT_EPS,
  SURFACE_NORMAL_EPS,
  SURFACE_DISTANCE_EPS,
  SEAM_LIGHT_EPS,
} from "../constants";
import type {
  BasisHint,
  PolygonBasisInfo,
  SolidTrianglePlanOptions,
} from "../types";
import { cssPoints, computeSurfaceNormal } from "../solidTriangle";
import {
  dotVec,
  basisAxisKey,
  makeLocalBasis,
  canonicalEdgeVector,
  edgeKey,
} from "./localBasis";
import { seamLightBrightness } from "./lighting";

export function isBasisOptimizable(polygon: Polygon): boolean {
  return !polygon.texture;
}

export function getPolygonBasisInfo(
  polygon: Polygon,
  tile: number,
  elev: number,
): PolygonBasisInfo | null {
  if (!polygon.vertices || polygon.vertices.length < 3) return null;
  const pts = cssPoints(polygon.vertices, tile, elev);
  const normal = computeSurfaceNormal(pts);
  if (!normal) return null;
  return {
    pts,
    normal,
    planeD: dotVec(normal, pts[0]),
    optimizable: isBasisOptimizable(polygon),
  };
}

export function compatibleSurface(
  a: PolygonBasisInfo | null,
  b: PolygonBasisInfo | null,
): boolean {
  if (!a || !b || !a.optimizable || !b.optimizable) return false;
  return compatibleBleedSurface(a, b);
}

export function compatibleBleedSurface(
  a: PolygonBasisInfo | null,
  b: PolygonBasisInfo | null,
): boolean {
  if (!a || !b) return false;
  if (dotVec(a.normal, b.normal) < 1 - SURFACE_NORMAL_EPS) return false;
  return Math.abs(a.planeD - b.planeD) <= SURFACE_DISTANCE_EPS;
}

export function evaluateIslandAxis(
  component: number[],
  infos: Array<PolygonBasisInfo | null>,
  axis: Vec3,
  boundsOrigin: Vec3,
): { pixelArea: number; rawArea: number } | null {
  let pixelArea = 0;
  let rawArea = 0;
  for (const index of component) {
    const info = infos[index];
    if (!info) return null;
    const basis = makeLocalBasis(info.pts, info.pts[0], info.normal, axis, {
      boundsOrigin,
      snapBounds: true,
    });
    if (!basis) return null;
    pixelArea += basis.pixelArea;
    rawArea += basis.rawArea;
  }
  return { pixelArea, rawArea };
}

export function chooseIslandXAxis(
  component: number[],
  infos: Array<PolygonBasisInfo | null>,
): BasisHint | null {
  const boundsOrigin = infos[component[0]]?.pts[0];
  if (!boundsOrigin) return null;
  let baseline: { pixelArea: number; rawArea: number } | null = { pixelArea: 0, rawArea: 0 };
  let best: { xAxis: Vec3; pixelArea: number; rawArea: number } | null = null;
  const seen = new Set<string>();

  for (const polygonIndex of component) {
    const info = infos[polygonIndex];
    if (!info) continue;

    const firstEdge: Vec3 = [
      info.pts[1][0] - info.pts[0][0],
      info.pts[1][1] - info.pts[0][1],
      info.pts[1][2] - info.pts[0][2],
    ];
    const firstBasis = makeLocalBasis(info.pts, info.pts[0], info.normal, firstEdge);
    if (baseline && firstBasis) {
      baseline.pixelArea += firstBasis.pixelArea;
      baseline.rawArea += firstBasis.rawArea;
    } else {
      baseline = null;
    }

    for (let i = 0; i < info.pts.length; i++) {
      const rawAxis = canonicalEdgeVector(info.pts[i], info.pts[(i + 1) % info.pts.length]);
      const basis = makeLocalBasis(info.pts, info.pts[0], info.normal, rawAxis);
      if (!basis) continue;
      const key = basisAxisKey(basis.xAxis);
      if (seen.has(key)) continue;
      seen.add(key);

      const candidate = evaluateIslandAxis(component, infos, basis.xAxis, boundsOrigin);
      if (!candidate) continue;
      if (
        !best ||
        candidate.pixelArea < best.pixelArea ||
        (candidate.pixelArea === best.pixelArea && candidate.rawArea < best.rawArea - RECT_EPS)
      ) {
        best = { xAxis: basis.xAxis, ...candidate };
      }
    }
  }

  if (!best) return null;
  if (
    baseline &&
    (
      best.pixelArea < baseline.pixelArea ||
      (best.pixelArea === baseline.pixelArea && best.rawArea <= baseline.rawArea + RECT_EPS)
    )
  ) {
    return { xAxis: best.xAxis, boundsOrigin, seamEdges: new Set<number>() };
  }
  return null;
}

export function buildBasisHints(
  polygons: Polygon[],
  options: SolidTrianglePlanOptions,
): Array<BasisHint | undefined> {
  const tile = options.tileSize ?? DEFAULT_TILE;
  const elev = options.layerElevation ?? tile;
  const infos = polygons.map((polygon) => getPolygonBasisInfo(polygon, tile, elev));
  const edgeOwners = new Map<string, Array<{ polygon: number; edge: number }>>();
  const seamEdges = polygons.map(() => new Set<number>());
  const textureEdgeRepairEdges = polygons.map(() => new Set<number>());
  for (let polygonIndex = 0; polygonIndex < polygons.length; polygonIndex++) {
    const vertices = polygons[polygonIndex].vertices;
    if (!vertices || vertices.length < 3) continue;
    for (let edgeIndex = 0; edgeIndex < vertices.length; edgeIndex++) {
      const key = edgeKey(
        vertices[edgeIndex],
        vertices[(edgeIndex + 1) % vertices.length],
      );
      const owners = edgeOwners.get(key);
      const owner = { polygon: polygonIndex, edge: edgeIndex };
      if (owners) owners.push(owner);
      else edgeOwners.set(key, [owner]);
    }
  }

  const adjacency = polygons.map(() => new Set<number>());
  for (const owners of edgeOwners.values()) {
    if (owners.length < 2) continue;
    for (let i = 0; i < owners.length; i++) {
      for (let j = i + 1; j < owners.length; j++) {
        const aOwner = owners[i];
        const bOwner = owners[j];
        const a = aOwner.polygon;
        const b = bOwner.polygon;
        if (polygons[a].texture && polygons[b].texture) {
          textureEdgeRepairEdges[aOwner.polygon].add(aOwner.edge);
          textureEdgeRepairEdges[bOwner.polygon].add(bOwner.edge);
        }
        if (compatibleBleedSurface(infos[a], infos[b])) {
          seamEdges[aOwner.polygon].add(aOwner.edge);
          seamEdges[bOwner.polygon].add(bOwner.edge);
        } else {
          const aLight = seamLightBrightness(infos[a], options);
          const bLight = seamLightBrightness(infos[b], options);
          if (aLight !== null && bLight !== null) {
            if (aLight <= bLight + SEAM_LIGHT_EPS) seamEdges[aOwner.polygon].add(aOwner.edge);
            if (bLight <= aLight + SEAM_LIGHT_EPS) seamEdges[bOwner.polygon].add(bOwner.edge);
          }
        }
        if (!compatibleSurface(infos[a], infos[b])) continue;
        adjacency[a].add(b);
        adjacency[b].add(a);
      }
    }
  }

  const hints: Array<BasisHint | undefined> = Array(polygons.length).fill(undefined);
  const visited = new Set<number>();
  for (let i = 0; i < polygons.length; i++) {
    if (visited.has(i) || !infos[i]?.optimizable) continue;
    const component: number[] = [];
    const stack = [i];
    visited.add(i);
    while (stack.length > 0) {
      const current = stack.pop()!;
      component.push(current);
      for (const next of adjacency[current]) {
        if (visited.has(next)) continue;
        visited.add(next);
        stack.push(next);
      }
    }

    if (component.length < 2) continue;
    const hint = chooseIslandXAxis(component, infos);
    if (!hint) continue;
    for (const index of component) {
      hints[index] = {
        xAxis: hint.xAxis,
        boundsOrigin: hint.boundsOrigin,
        seamEdges: seamEdges[index],
        textureEdgeRepairEdges: textureEdgeRepairEdges[index],
      };
    }
  }

  for (let i = 0; i < polygons.length; i++) {
    if (!hints[i] && (seamEdges[i].size > 0 || textureEdgeRepairEdges[i].size > 0)) {
      hints[i] = {
        seamEdges: seamEdges[i],
        textureEdgeRepairEdges: textureEdgeRepairEdges[i],
      };
    }
  }

  return hints;
}
