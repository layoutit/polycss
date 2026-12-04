/**
 * Geometry preparation helpers for receiver shadows: shared-edge maps, caster
 * world-frame items & silhouette edge owners, receiver face planes (with
 * interior occlusion cull and cross-group crease detection), and camera-facing
 * signatures.
 */
import { BASE_TILE } from "../../camera/camera";
import { normalFacesCamera, type CameraCullRotation } from "../../cull/cameraBackfaceCulling";
import { rotateVec3InWrapperCssFrame } from "../../math/rotation";
import {
  groupReceiverFaceGroups,
  RECEIVER_EDGE_PERP_EPS,
  spatialEdge,
  spatialEdgeBoundsOverlap,
  spatialEdgesShareLine,
  worldCssForMesh,
  worldPositionToCss,
  type SpatialEdge,
} from "../receiverFaceGroups";
import {
  buildEdgeOwners as buildEdgeOwnersHelper,
  type EdgeOwners,
} from "../silhouette";
import type { Polygon, Vec3 } from "../../types";
import type {
  CasterPolyItem,
  ReceiverFacePlane,
  ReceiverShadowSignatureLights,
} from "./types";

/**
 * Build a polygon-adjacency map: polygonIndex → set of polygonIndex that
 * share at least one edge (vertex pair, orientation-independent). Used by
 * the receiver-shadow algorithm to cull sliver shadows along mesh seams.
 *
 * Edge match tolerance is small enough to dedupe vertex coordinates that
 * went through `optimizeMeshPolygons` snap-to-plane but not so loose it
 * connects geometrically distinct polygons.
 */
export function buildSharedEdgeMap(
  polygons: readonly Polygon[],
): Map<number, Set<number>> {
  const EDGE_MATCH_PRECISION = 1e-4;
  const quant = (n: number): string => Math.round(n / EDGE_MATCH_PRECISION).toString(36);
  const vertKey = (v: Vec3): string => `${quant(v[0])},${quant(v[1])},${quant(v[2])}`;
  // Edge key: sorted vertex-pair string so orientation doesn't matter.
  const edgeKey = (a: Vec3, b: Vec3): string => {
    const ka = vertKey(a);
    const kb = vertKey(b);
    return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
  };
  // edgeKey → polygon indices touching that edge
  const edgeOwners = new Map<string, number[]>();
  for (let i = 0; i < polygons.length; i++) {
    const poly = polygons[i];
    if (!poly || poly.vertices.length < 2) continue;
    const verts = poly.vertices;
    for (let j = 0; j < verts.length; j++) {
      const a = verts[j]!;
      const b = verts[(j + 1) % verts.length]!;
      const k = edgeKey(a, b);
      let owners = edgeOwners.get(k);
      if (!owners) {
        owners = [];
        edgeOwners.set(k, owners);
      }
      owners.push(i);
    }
  }
  const out = new Map<number, Set<number>>();
  for (const owners of edgeOwners.values()) {
    if (owners.length < 2) continue;
    for (const a of owners) {
      for (const b of owners) {
        if (a === b) continue;
        let set = out.get(a);
        if (!set) {
          set = new Set();
          out.set(a, set);
        }
        set.add(b);
      }
    }
  }
  return out;
}

/**
 * Build silhouette `edgeOwners` for a caster mesh in world-CSS frame.
 * Used by the silhouette path inside `computeReceiverShadowFaces` (H9).
 * Polygons are transformed through the same world-CSS pipeline as
 * `prepareCasterPolyItems` (worldCssForMesh + optional rotation around
 * the CSS-pivot) so the silhouette loop vertices land in the same world
 * frame as the receiver face plane and the light direction.
 *
 * Caller caches by (mesh, polygon-list-identity + position + scale +
 * rotation) — invalidates only when the caster's geometry or transform
 * actually changes. Light direction is NOT a bust key (silhouette
 * adjacency is per-mesh, facing is per-frame).
 */
function transformCasterVertices(
  vertices: readonly Vec3[],
  position: Vec3,
  worldCss: (vert: Vec3, pos: Vec3) => Vec3,
  rotation: Vec3 | null | undefined,
  cssPivot: Vec3 | null,
): Vec3[] {
  const wv = vertices.map((vert) => worldCss(vert, position));
  if (!cssPivot || !rotation) return wv;
  return wv.map((w) => {
    const local: Vec3 = [w[0] - cssPivot[0], w[1] - cssPivot[1], w[2] - cssPivot[2]];
    const r = rotateVec3InWrapperCssFrame(local, rotation);
    return [r[0] + cssPivot[0], r[1] + cssPivot[1], r[2] + cssPivot[2]];
  });
}

export function prepareCasterEdgeOwners(
  polygons: readonly Polygon[],
  position: Vec3,
  scale: number | Vec3 | undefined | null,
  rotation?: Vec3 | null,
): ReadonlyMap<string, EdgeOwners> {
  const worldCss = worldCssForMesh(scale);
  const hasRotation = !!rotation && (rotation[0] !== 0 || rotation[1] !== 0 || rotation[2] !== 0);
  const cssPivot = hasRotation ? worldPositionToCss(position) : null;
  // Lightweight stub list — buildEdgeOwners only reads `.vertices`.
  const worldPolys: Polygon[] = polygons.map((p) => {
    if (!p) return { vertices: [], color: "" };
    return { vertices: transformCasterVertices(p.vertices, position, worldCss, rotation, cssPivot), color: "" };
  });
  return buildEdgeOwnersHelper(worldPolys);
}

/**
 * Build CasterPolyItem[] for a caster mesh. Pure: same inputs → same output.
 * The caller memoizes by mesh ref + bust key. `includePolygonIndex(idx)`
 * decides which polygons participate (e.g. dedup drop + atlas-plan filter
 * in vanilla; just dedup drop in React/Vue without an atlas-plan concept).
 */
export function prepareCasterPolyItems(
  polygons: readonly Polygon[],
  position: Vec3,
  scale: number | Vec3 | undefined | null,
  includePolygonIndex: (polygonIndex: number) => boolean,
  rotation?: Vec3 | null,
): CasterPolyItem[] {
  const out: CasterPolyItem[] = [];
  const worldCss = worldCssForMesh(scale);
  // Mesh rotation lives on the wrapper as a CSS rotate around the wrapper
  // local origin. To put caster vertices into the SAME world-space the
  // wrapper composites into, we apply the wrapper's CSS rotation matrix
  // around the wrapper's CSS-space origin (which is `cssPos`). Without
  // this, shadows stay attached to the un-rotated mesh while the visible
  // mesh tips/swings.
  const hasRotation = !!rotation && (rotation[0] !== 0 || rotation[1] !== 0 || rotation[2] !== 0);
  const cssPivot = hasRotation ? worldPositionToCss(position) : null;
  for (let i = 0; i < polygons.length; i++) {
    if (!includePolygonIndex(i)) continue;
    const polygon = polygons[i];
    if (!polygon) continue;
    const wv = transformCasterVertices(polygon.vertices, position, worldCss, rotation, cssPivot);
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const w of wv) {
      if (w[0] < minX) minX = w[0]; if (w[0] > maxX) maxX = w[0];
      if (w[1] < minY) minY = w[1]; if (w[1] > maxY) maxY = w[1];
      if (w[2] < minZ) minZ = w[2]; if (w[2] > maxZ) maxZ = w[2];
    }
    const bboxCorners: Vec3[] = [
      [minX, minY, minZ], [maxX, minY, minZ],
      [minX, maxY, minZ], [maxX, maxY, minZ],
      [minX, minY, maxZ], [maxX, minY, maxZ],
      [minX, maxY, maxZ], [maxX, maxY, maxZ],
    ];
    let planeN: Vec3 | null = null;
    let planeOffset = 0;
    if (wv.length >= 3) {
      const O = wv[0]!, w1 = wv[1]!, w2 = wv[2]!;
      const e1: Vec3 = [w1[0] - O[0], w1[1] - O[1], w1[2] - O[2]];
      const e2: Vec3 = [w2[0] - O[0], w2[1] - O[1], w2[2] - O[2]];
      const nx = e2[1] * e1[2] - e2[2] * e1[1];
      const ny = e2[2] * e1[0] - e2[0] * e1[2];
      const nz = e2[0] * e1[1] - e2[1] * e1[0];
      const nLen = Math.hypot(nx, ny, nz);
      if (nLen > 1e-9) {
        planeN = [nx / nLen, ny / nLen, nz / nLen];
        planeOffset = planeN[0] * O[0] + planeN[1] * O[1] + planeN[2] * O[2];
      }
    }
    out.push({ wv, bboxCorners, planeN, planeOffset, polygonIndex: i });
  }
  return out;
}

/**
 * Build ReceiverFacePlane[] for a receiver mesh. Pure: groups coplanar
 * polygons, computes (u,v) basis + outline, applies interior occlusion cull
 * (drops face planes hidden behind a parallel face plane within wall-
 * thickness range).
 *
 * `shadowLift` is the world-unit lift applied along each face normal so the
 * shadow SVG composites above the surface without z-fighting (matches the
 * ground-shadow `shadow.lift` option).
 */
export function prepareReceiverFacePlanes(
  polygons: readonly Polygon[],
  position: Vec3,
  scale: number | Vec3 | undefined | null,
  dedupDrop: ReadonlySet<number>,
  shadowLift: number,
  rotation?: Vec3 | null,
): ReceiverFacePlane[] {
  const baseWorldCss = worldCssForMesh(scale);
  // Same as the caster path: rotation lives on the wrapper as a CSS
  // rotate around its local origin (CSS-pivot = `worldPositionToCss(pos)`).
  // Wrap the per-vertex worldCss so the receiver face planes match where
  // the rotated mesh actually composites — otherwise the shadow projects
  // onto the un-rotated face plane and detaches from the visible surface.
  const hasRotation = !!rotation && (rotation[0] !== 0 || rotation[1] !== 0 || rotation[2] !== 0);
  const cssPivot = hasRotation ? worldPositionToCss(position) : null;
  const worldCss: (vert: Vec3, pos: Vec3) => Vec3 = (hasRotation && cssPivot && rotation)
    ? (vert, pos) => {
        const w = baseWorldCss(vert, pos);
        const local: Vec3 = [w[0] - cssPivot[0], w[1] - cssPivot[1], w[2] - cssPivot[2]];
        const r = rotateVec3InWrapperCssFrame(local, rotation);
        return [r[0] + cssPivot[0], r[1] + cssPivot[1], r[2] + cssPivot[2]];
      }
    : baseWorldCss;
  const surfaces = groupReceiverFaceGroups(polygons, position, worldCss, dedupDrop);
  let planes: ReceiverFacePlane[] = surfaces.map((group, faceIndex): ReceiverFacePlane => {
    const {
      O, n, u, v, outlineUv,
      memberPolysUv, memberPolysWorld, memberPolyIndices, memberSharedEdges,
    } = group;
    let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
    for (const pt of outlineUv) {
      if (pt[0] < minU) minU = pt[0];
      if (pt[1] < minV) minV = pt[1];
      if (pt[0] > maxU) maxU = pt[0];
      if (pt[1] > maxV) maxV = pt[1];
    }
    const width = maxU - minU;
    const height = maxV - minV;
    const lift = shadowLift * BASE_TILE;
    const Ox = O[0] + minU * u[0] + minV * v[0] + lift * n[0];
    const Oy = O[1] + minU * u[1] + minV * v[1] + lift * n[1];
    const Oz = O[2] + minU * u[2] + minV * v[2] + lift * n[2];
    const m = [
      u[0], u[1], u[2], 0,
      v[0], v[1], v[2], 0,
      n[0], n[1], n[2], 0,
      Ox,   Oy,   Oz,   1,
    ];
    const matrixCss = `matrix3d(${m.map((x) => x.toFixed(4)).join(",")})`;
    return {
      O, n, u, v, outlineUv,
      memberPolysUv, memberPolysWorld, memberPolyIndices, memberSharedEdges,
      memberCreaseEdges: memberPolysUv.map(() => undefined),
      minU, minV, width, height, matrixCss, faceIndex, lift,
    };
  });

  // Interior occlusion cull. Drop face planes hidden behind a parallel
  // plane along the outward normal (interior wall layers inside imported
  // building meshes). Without z-buffer occlusion the interior wall's shadow
  // would paint where the user can't see it.
  const OCCL_NORMAL_TOL = 0.015;
  const OCCL_OFFSET_TOL = 0.5;
  // Wall thickness is typically 1-10 CSS px; beyond that the planes are
  // separated by air, not nested geometry.
  const OCCL_MAX_GAP = 20;
  const occluded = new Set<number>();
  for (let i = 0; i < planes.length; i++) {
    if (occluded.has(i)) continue;
    const pi = planes[i]!;
    const offsetI = pi.n[0] * pi.O[0] + pi.n[1] * pi.O[1] + pi.n[2] * pi.O[2];
    const iMinU = pi.minU, iMinV = pi.minV;
    const iMaxU = pi.minU + pi.width, iMaxV = pi.minV + pi.height;
    for (let j = 0; j < planes.length; j++) {
      if (j === i || occluded.has(j)) continue;
      const pj = planes[j]!;
      const dotN = pi.n[0] * pj.n[0] + pi.n[1] * pj.n[1] + pi.n[2] * pj.n[2];
      if (dotN < 1 - OCCL_NORMAL_TOL) continue;
      const offsetJ = pi.n[0] * pj.O[0] + pi.n[1] * pj.O[1] + pi.n[2] * pj.O[2];
      if (offsetJ <= offsetI + OCCL_OFFSET_TOL) continue;
      if (offsetJ - offsetI > OCCL_MAX_GAP) continue;
      let jMinU = Infinity, jMinV = Infinity, jMaxU = -Infinity, jMaxV = -Infinity;
      for (const pt of pj.outlineUv) {
        const wx = pj.O[0] + pt[0] * pj.u[0] + pt[1] * pj.v[0];
        const wy = pj.O[1] + pt[0] * pj.u[1] + pt[1] * pj.v[1];
        const wz = pj.O[2] + pt[0] * pj.u[2] + pt[1] * pj.v[2];
        const dx = wx - pi.O[0], dy = wy - pi.O[1], dz = wz - pi.O[2];
        const iu = dx * pi.u[0] + dy * pi.u[1] + dz * pi.u[2];
        const iv = dx * pi.v[0] + dy * pi.v[1] + dz * pi.v[2];
        if (iu < jMinU) jMinU = iu;
        if (iu > jMaxU) jMaxU = iu;
        if (iv < jMinV) jMinV = iv;
        if (iv > jMaxV) jMaxV = iv;
      }
      if (jMinU <= iMinU && jMaxU >= iMaxU && jMinV <= iMinV && jMaxV >= iMaxV) {
        // Don't cull when j is much LARGER than i — small surface feature
        // (door frame, recess) sitting inside a broader wall.
        const iArea = Math.max(0, iMaxU - iMinU) * Math.max(0, iMaxV - iMinV);
        const jArea = Math.max(0, jMaxU - jMinU) * Math.max(0, jMaxV - jMinV);
        const OCCL_AREA_RATIO = 2.0;
        if (jArea > iArea * OCCL_AREA_RATIO) continue;
        occluded.add(i);
        break;
      }
    }
  }
  planes = planes.filter((_, i) => !occluded.has(i));
  fillCrossGroupCreaseEdges(planes);
  return planes;
}

/**
 * Fill each plane's `memberCreaseEdges`: member edges whose neighbouring
 * surface belongs to a DIFFERENT face plane. On imported architecture (the
 * castle) this is the dominant receiver-edge class — merlon face vs merlon top
 * vs wall — and each group's shadow SVG stops exactly at the crease with an
 * antialiased edge, so two abutting layers leave a pale hairline.
 *
 * Matching runs on `memberPolysWorld` — the members' TRUE world vertices — not
 * on the (u, v) outlines lifted back to 3D. That lift is exact only for members
 * that are perfectly coplanar with their group plane, and imported architecture
 * is routinely not: the castle has quads with vertices ~0.3 CSS px off their
 * own plane. Projecting drops that offset, so each of two groups snaps the SAME
 * shared vertex to a different point, moving an exactly-shared crease edge
 * further apart than `RECEIVER_EDGE_PERP_EPS` (0.25) allows — and the crease
 * silently vanished, leaving the pale hairline it exists to close.
 *
 * Two passes mirroring `detectMemberSharedEdges`: an exact quantized
 * endpoint-pair hash, then a collinear-overlap pass over a uniform spatial
 * hash for T-junctions where a crease neighbour covers only part of the edge.
 * Edges already in `memberSharedEdges` stay in the candidate pool AND record
 * their crease neighbours like any other edge. Doing so cannot change their own
 * clip expansion — an edge gets one bleed amount whether it is shared, crease,
 * or both — but the mark is also what flips the face to its opaque pre-blend
 * (`creaseBled`), and that is required for soundness: when a wall's bottom edge
 * lands on a seam interior to a floor group, the wall's opaque bleed overlaps a
 * floor still painting at alpha unless the floor is marked too, and the
 * composite then depends on SVG paint order. It is also the direction
 * `qualifiesCrease` condition 4 reads, so suppressing the mark made BOTH sides
 * refuse to bleed and the hairline came back. The 2D `planarEdgesShareLine`
 * predicate cannot be reused here
 * because crease neighbours are by definition not coplanar —
 * `spatialEdgesShareLine` is its world-space sibling with the same tolerances.
 *
 * Runs AFTER the occlusion cull so hidden interior planes cannot mark a
 * visible plane's edge as a crease.
 */
function fillCrossGroupCreaseEdges(planes: ReceiverFacePlane[]): void {
  if (planes.length < 2) return;
  type Ref = SpatialEdge & { plane: number; member: number; edge: number; pre: boolean };
  const refs: Ref[] = [];
  for (let pi = 0; pi < planes.length; pi++) {
    const plane = planes[pi]!;
    const memberWorld = plane.memberPolysWorld;
    if (!memberWorld) continue;
    for (let mi = 0; mi < memberWorld.length; mi++) {
      const world = memberWorld[mi]!;
      if (world.length < 3) continue;
      const shared = plane.memberSharedEdges?.[mi];
      for (let e = 0; e < world.length; e++) {
        const built = spatialEdge(world[e]!, world[(e + 1) % world.length]!);
        // `pre` = already bled as a within-group seam. It still records crease
        // neighbours (see the header); `pre` only means the collinear pass need
        // not spend a query initiating from it, since its bleed amount is
        // already decided and the other side of any T-junction queries it.
        if (built) refs.push({ ...built, plane: pi, member: mi, edge: e, pre: !!shared?.has(e) });
      }
    }
  }
  if (refs.length < 2) return;

  const marked: Array<Map<number, number[]> | undefined>[] = planes.map((p) =>
    p.memberPolysUv.map(() => undefined),
  );
  const neighbourPlanes: Array<Set<number>> = planes.map(() => new Set<number>());
  const mark = (r: Ref, neighbourPlane: number): void => {
    const perPlane = marked[r.plane]!;
    let map = perPlane[r.member];
    if (!map) { map = new Map(); perPlane[r.member] = map; }
    neighbourPlanes[r.plane]!.add(neighbourPlane);
    const existing = map.get(r.edge);
    if (!existing) { map.set(r.edge, [neighbourPlane]); return; }
    if (!existing.includes(neighbourPlane)) existing.push(neighbourPlane);
  };
  const isMarked = (r: Ref): boolean =>
    r.pre || !!marked[r.plane]![r.member]?.has(r.edge);

  const QUANT = 1000;
  const ptKey = (x: number, y: number, z: number): string =>
    `${Math.round(x * QUANT)},${Math.round(y * QUANT)},${Math.round(z * QUANT)}`;
  const owners = new Map<string, Ref[]>();
  for (const r of refs) {
    const ka = ptKey(r.ax, r.ay, r.az);
    const kb = ptKey(r.bx, r.by, r.bz);
    const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    let list = owners.get(key);
    if (!list) { list = []; owners.set(key, list); }
    list.push(r);
  }
  for (const list of owners.values()) {
    if (list.length < 2) continue;
    let crossPlane = false;
    for (let i = 1; i < list.length; i++) {
      if (list[i]!.plane !== list[0]!.plane) { crossPlane = true; break; }
    }
    if (!crossPlane) continue;
    for (const r of list) {
      for (const other of list) {
        if (other.plane !== r.plane) mark(r, other.plane);
      }
    }
  }

  // Collinear-overlap pass for crease T-JUNCTIONS: a member edge lying along
  // part of a neighbouring surface's longer edge, which the exact endpoint-pair
  // hash above cannot see. Creases are LOCAL in world space, so candidates come
  // from a uniform spatial hash rather than a linear sweep — on the coliseum a
  // minX sweep still visited 2.1M pairs (94% of edges are already matched by
  // the exact pass, so almost every visit was wasted), which dominated the
  // whole preparation.
  //
  // Cell hash collisions merely widen a bucket; the geometric predicate still
  // decides, so they cost time and never correctness. Edges whose padded AABB
  // spans more cells than CELL_CAP go in `oversized` and are tested against
  // everything, which keeps a few long edges from exploding the grid.
  const EPS = RECEIVER_EDGE_PERP_EPS;
  let lenSum = 0;
  for (const r of refs) lenSum += r.len;
  const cell = Math.max(2 * EPS, lenSum / refs.length);
  const CELL_CAP = 32;
  const cellKey = (ix: number, iy: number, iz: number): number =>
    (Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791)) | 0;
  const grid = new Map<number, number[]>();
  const oversized: number[] = [];
  const cellRange = (r: Ref) => ({
    x0: Math.floor((r.minX - EPS) / cell), x1: Math.floor((r.maxX + EPS) / cell),
    y0: Math.floor((r.minY - EPS) / cell), y1: Math.floor((r.maxY + EPS) / cell),
    z0: Math.floor((r.minZ - EPS) / cell), z1: Math.floor((r.maxZ + EPS) / cell),
  });
  for (let i = 0; i < refs.length; i++) {
    const c = cellRange(refs[i]!);
    const span = (c.x1 - c.x0 + 1) * (c.y1 - c.y0 + 1) * (c.z1 - c.z0 + 1);
    if (span > CELL_CAP) { oversized.push(i); continue; }
    for (let ix = c.x0; ix <= c.x1; ix++) {
      for (let iy = c.y0; iy <= c.y1; iy++) {
        for (let iz = c.z0; iz <= c.z1; iz++) {
          const k = cellKey(ix, iy, iz);
          let bucket = grid.get(k);
          if (!bucket) { bucket = []; grid.set(k, bucket); }
          bucket.push(i);
        }
      }
    }
  }
  // Stamp so a pair sharing several cells is only evaluated once.
  const stamp = new Int32Array(refs.length).fill(-1);
  const test = (i: number, j: number): void => {
    const A = refs[i]!, B = refs[j]!;
    if (A.plane === B.plane) return;
    if (isMarked(A) && isMarked(B)) return;
    if (!spatialEdgeBoundsOverlap(A, B)) return;
    if (!spatialEdgesShareLine(A, B)) return;
    mark(A, B.plane);
    mark(B, A.plane);
  };
  // Only edges the exact pass left UNMATCHED need querying: a pair whose two
  // edges are both already marked is skipped by `test`, and every pair with an
  // unmatched member is reached from that member's own query. On the coliseum
  // that is ~600 queries instead of ~10600.
  for (let i = 0; i < refs.length; i++) {
    if (isMarked(refs[i]!)) continue;
    const c = cellRange(refs[i]!);
    const span = (c.x1 - c.x0 + 1) * (c.y1 - c.y0 + 1) * (c.z1 - c.z0 + 1);
    if (span > CELL_CAP) continue;
    for (let ix = c.x0; ix <= c.x1; ix++) {
      for (let iy = c.y0; iy <= c.y1; iy++) {
        for (let iz = c.z0; iz <= c.z1; iz++) {
          const bucket = grid.get(cellKey(ix, iy, iz));
          if (!bucket) continue;
          for (const j of bucket) {
            if (j === i || stamp[j] === i) continue;
            stamp[j] = i;
            test(i, j);
          }
        }
      }
    }
  }
  for (const i of oversized) {
    for (let j = 0; j < refs.length; j++) {
      if (j === i) continue;
      test(i, j);
    }
  }

  for (let pi = 0; pi < planes.length; pi++) {
    planes[pi]!.memberCreaseEdges = marked[pi]!;
    planes[pi]!.creaseNeighbourPlanes = neighbourPlanes[pi]!;
  }
}

/** Mirrors the per-plane `L·n` gate the passes themselves apply (point lights
 *  use the to-source direction at the face origin, exactly as `dirAt(O)` does),
 *  so a plane is dropped from the signature only when every pass would reject
 *  it anyway. */
function planeReceivesAnyLight(
  plane: ReceiverFacePlane,
  lights: ReceiverShadowSignatureLights,
): boolean {
  const n = plane.n;
  const dir = lights.lightDir;
  if (dir) {
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    if ((dir[0] * n[0] + dir[1] * n[1] + dir[2] * n[2]) / len > 1e-6) return true;
  }
  for (const p of lights.pointLightPositions ?? []) {
    const O = plane.O;
    const dx = p[0] - O[0], dy = p[1] - O[1], dz = p[2] - O[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    if ((dx * n[0] + dy * n[1] + dz * n[2]) / len > 1e-6) return true;
  }
  return false;
}

/**
 * Compact signature of every CAMERA-dependent decision in a receiver's shadow
 * output. Two camera orientations with the same signature produce byte-
 * identical shadow SVGs for that receiver; a different signature means the
 * camera has crossed a facing boundary and the shadows must be re-emitted.
 *
 * The camera enters the pipeline at exactly one predicate — is this face plane
 * turned toward the camera — read twice: once to decide whether the face paints
 * at all, and once per crease to decide whether the neighbour on the far side
 * is drawn there (`qualifiesCrease` condition 1). Both reduce to the same
 * per-plane boolean, so the whole camera dependence is the bit vector of
 * `normalFacesCamera` over the receiver's planes. Packing it base-32 keeps the
 * key short enough to compare as a string on every camera frame; the count of
 * CONTRIBUTING planes prefixes the packed bits because the final group is
 * zero-padded to five, so without it an all-back-facing 2-plane receiver and an
 * all-back-facing 5-plane one both read "0" and a plane-set change between them
 * would be missed.
 *
 * Mesh rotation is deliberately NOT folded in — the plane normals are already
 * in world frame, so `normalFacesCamera` must not re-apply it. That makes the
 * signature meaningless against planes built for a different mesh rotation, so
 * the CALLER must rebuild its planes (and re-emit) whenever the mesh transform
 * changes, before comparing keys. Mirrors the per-mesh voxel DOM cull's
 * `cameraCullVisibleSignature` — recompute on boundary crossings, not per frame.
 */
export function receiverShadowCameraSignature(
  planes: readonly ReceiverFacePlane[],
  cameraRot: CameraCullRotation,
  lights?: ReceiverShadowSignatureLights,
): string {
  const cameraOnlyRot: CameraCullRotation = { rotX: cameraRot.rotX, rotY: cameraRot.rotY };
  let out = "";
  let acc = 0;
  let bits = 0;
  let contributing = 0;
  for (const plane of planes) {
    // A plane no light can reach fails the `L·n` test in every pass, so it
    // emits nothing and cannot qualify as a crease neighbour at ANY camera
    // angle. Its facing bit could never change the output, and including it
    // would invent boundary crossings that re-emit the scene for nothing.
    if (lights && !planeReceivesAnyLight(plane, lights)) continue;
    acc = (acc << 1) | (normalFacesCamera(plane.n, cameraOnlyRot) ? 1 : 0);
    bits += 1;
    contributing += 1;
    if (bits === 5) {
      out += acc.toString(32);
      acc = 0;
      bits = 0;
    }
  }
  if (bits > 0) out += (acc << (5 - bits)).toString(32);
  return `${contributing.toString(32)}:${out}`;
}
