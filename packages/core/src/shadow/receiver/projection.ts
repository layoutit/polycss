/**
 * Single-plane shadow projection, clipping (3D half-space, reach rect, outline,
 * seam/crease-bled member polygons), and tight SVG spec emission.
 */
import { safePlanSeamBleedAmount } from "../../atlas/edgeRepair";
import { offsetConvexPolygonPointsByEdgeAmounts } from "../../atlas/solidTriangle";
import { clipPolygonToConvex2D } from "../clipping";
import { ensureCcw2D } from "../projection";
import { expandConvexHullOutward, RECEIVER_OUTLINE_EXPAND } from "../receiverFaceGroups";
import type { Vec2, Vec3 } from "../../types";
import {
  SHADOW_CLIP_SEAM_BLEED,
  type PlaneShading,
  type ReceiverCasterInput,
  type ReceiverFacePlane,
  type ReceiverShadowFaceSpec,
  type ReceiverShadowPath,
} from "./types";

/**
 * How much wider than `RECEIVER_OUTLINE_EXPAND` the shadow pre-clip has to be
 * so it never caps the per-edge member bleed. The pre-clip runs BEFORE the
 * per-member clips, so at the stored 0.5 px outline a crease sitting on the
 * group hull (91% of the castle's) kept only 0.5 px of its granted 0.75 px.
 * Applied ONLY where a crease edge was actually bled, because the stored outline also
 * sizes the face plane's matrix and box — widening that unconditionally moves
 * emitted geometry on multi-light and textured receivers, which get no crease
 * bleed at all. The group hull is not the surface boundary (the member clips
 * are, and they still bound every edge), so widening the clip copy cannot push
 * shadow past a member outline.
 */
const CLIP_OUTLINE_EXTRA = Math.max(0, SHADOW_CLIP_SEAM_BLEED - RECEIVER_OUTLINE_EXPAND);

// 3D half-space clip: keep the portion of `loop` where planeDist > eps.
// Sutherland-Hodgman style — used to clip silhouette loops that dip
// below the receiver plane before projection. Returns `[]` if the loop
// ends up fully below.
function clipLoopAbovePlane(
  loop: ReadonlyArray<Vec3>,
  O: Vec3, n: Vec3, eps: number,
): Vec3[] {
  if (loop.length < 3) return [];
  const out: Vec3[] = [];
  const dist = (p: Vec3) =>
    (p[0] - O[0]) * n[0] + (p[1] - O[1]) * n[1] + (p[2] - O[2]) * n[2];
  const cross = (a: Vec3, b: Vec3, da: number, db: number): Vec3 => {
    const s = (da - eps) / (da - db);
    return [
      a[0] + s * (b[0] - a[0]),
      a[1] + s * (b[1] - a[1]),
      a[2] + s * (b[2] - a[2]),
    ];
  };
  for (let i = 0; i < loop.length; i++) {
    const curr = loop[i]!;
    const prev = loop[(i + loop.length - 1) % loop.length]!;
    const dCurr = dist(curr);
    const dPrev = dist(prev);
    const inCurr = dCurr > eps;
    const inPrev = dPrev > eps;
    if (inCurr) {
      if (!inPrev) out.push(cross(prev, curr, dPrev, dCurr));
      out.push(curr);
    } else if (inPrev) {
      out.push(cross(prev, curr, dPrev, dCurr));
    }
  }
  return out;
}

export interface PlaneProjectionContext<T = unknown> {
  casters: ReceiverCasterInput<T>[];
  silhouetteByCaster: ReadonlyArray<Vec3[][] | null>;
  doubleSidedByCaster: readonly boolean[];
  isPoint: boolean;
  Lx: number;
  Ly: number;
  Lz: number;
  dirAt: (p: Vec3) => Vec3;
  maxExtend: number;
}

/**
 * One receiver face's spec, or null when the face paints nothing.
 *
 * `allowedCreaseNeighbours` is the set of neighbouring PLANE INDICES this
 * face may bleed its member clips into; null disables crease bleed entirely.
 * The caller resolves it (see the two-phase driver) because it depends
 * on whether those neighbours emit a layer in this same pass.
 */
export function computePlaneShadowSpec<T = unknown>(
  group: ReceiverFacePlane,
  shading: PlaneShading,
  allowedCreaseNeighbours: ReadonlySet<number> | null,
  ctx: PlaneProjectionContext<T>,
): ReceiverShadowFaceSpec<T> | null {
  if (!shading.lit || !shading.camFacing) return null;
  const {
    casters, silhouetteByCaster, doubleSidedByCaster,
    isPoint, Lx, Ly, Lz, dirAt, maxExtend,
  } = ctx;
  const { effOp, fillColor, fullLitFill, preblendEligible } = shading;
  const { O, n, u, v, outlineUv, minU, minV, width, height } = group;
  // Denominator of the directional projection (to-source · face normal),
  // known positive here because `shading.lit` already passed.
  const faceDir = dirAt(O);
  const Ldotn = faceDir[0] * n[0] + faceDir[1] * n[1] + faceDir[2] * n[2];

  const planeDist = (w: Vec3): number =>
    (w[0] - O[0]) * n[0] + (w[1] - O[1]) * n[1] + (w[2] - O[2]) * n[2];
  const planeCross = (a: Vec3, b: Vec3, da: number, db: number): Vec3 => {
    const s = da / (da - db);
    return [a[0] + s * (b[0] - a[0]), a[1] + s * (b[1] - a[1]), a[2] + s * (b[2] - a[2])];
  };
  const projectOntoPlane = (w: Vec3): [number, number] => {
    const VmOx = w[0] - O[0];
    const VmOy = w[1] - O[1];
    const VmOz = w[2] - O[2];
    // Directional: constant to-source L, denom = Ldotn. Point: per-vertex
    // to-source direction, denom = d·n. Clamp denom to a small positive so
    // a grazing point-light vertex projects far (then gets reach/outline
    // clipped) instead of dividing by ~0.
    const d = isPoint ? dirAt(w) : ([Lx, Ly, Lz] as Vec3);
    const denomRaw = isPoint ? d[0] * n[0] + d[1] * n[1] + d[2] * n[2] : Ldotn;
    const denom = denomRaw > 1e-3 ? denomRaw : 1e-3;
    const t = (VmOx * n[0] + VmOy * n[1] + VmOz * n[2]) / denom;
    const Px = w[0] - t * d[0];
    const Py = w[1] - t * d[1];
    const Pz = w[2] - t * d[2];
    const dx = Px - O[0];
    const dy = Py - O[1];
    const dz = Pz - O[2];
    return [dx * u[0] + dy * u[1] + dz * u[2], dx * v[0] + dy * v[1] + dz * v[2]];
  };

  type PerCasterClip = {
    id: T;
    verts: Array<Array<[number, number]>>;
    subPolygonIndices: number[];
  };
  const clippedByCaster = new Map<T, PerCasterClip>();
  let totalClipped = 0;

  // Per-plane shadow-reach rect: union of all casters' perpendicular
  // footprints on this receiver face in (u,v), expanded by maxExtend.
  // Mirrors groundShadow.ts's `clipBounds = fp ± maxExtend` semantic so
  // `shadow.maxExtend` caps shadow reach uniformly across the ground
  // path and the receiver-mesh path.
  let footMinU = Infinity, footMinV = Infinity;
  let footMaxU = -Infinity, footMaxV = -Infinity;
  for (const casterEntry of casters) {
    for (const item of casterEntry.items) {
      for (const w of item.wv) {
        const dx = w[0] - O[0];
        const dy = w[1] - O[1];
        const dz = w[2] - O[2];
        const cu = dx * u[0] + dy * u[1] + dz * u[2];
        const cv = dx * v[0] + dy * v[1] + dz * v[2];
        if (cu < footMinU) footMinU = cu;
        if (cu > footMaxU) footMaxU = cu;
        if (cv < footMinV) footMinV = cv;
        if (cv > footMaxV) footMaxV = cv;
      }
    }
  }
  const reachRect: Array<[number, number]> = Number.isFinite(footMinU) ? [
    [footMinU - maxExtend, footMinV - maxExtend],
    [footMaxU + maxExtend, footMinV - maxExtend],
    [footMaxU + maxExtend, footMaxV + maxExtend],
    [footMinU - maxExtend, footMaxV + maxExtend],
  ] : [];
  const SELF_SHADOW_EPS = 0.05;
  const receiverPlaneOffset = n[0] * O[0] + n[1] * O[1] + n[2] * O[2];
  const COPLANAR_NORMAL_TOL = 0.0025;
  const COPLANAR_OFFSET_TOL = 5.0;
  // Seam cull fires only when the caster face is within ~20° of coplanar
  // with the receiver face (|n·n| > cos 20°). Edge-neighbours on a smooth
  // mesh sit a few degrees apart (culled as sub-pixel slivers); a faceted
  // occluder across a hard edge is far more angled (kept as a real shadow).
  const SEAM_COPLANAR_TOL = 0.94;
  // Member clip polygons with seam bleed: each member's CCW outline is
  // expanded outward by SHADOW_CLIP_SEAM_BLEED along the edges it SHARES
  // with another member of this group (non-shared edges stay put), so the
  // clipped shadow subpaths of abutting members overlap across the seam
  // instead of leaving a hairline light strip under SVG antialiasing.
  // Overlapping pieces land in the same nonzero compound path, so they
  // cannot double-darken. `safePlanSeamBleedAmount` fits each edge's
  // amount to the polygon (tiny/degenerate members fall back to 0), and
  // `offsetConvexPolygonPointsByEdgeAmounts` returns the input unchanged
  // for non-convex/degenerate outlines — the unexpanded member is the
  // fallback in every failure mode.
  //
  // CREASE edges (neighbour in a different, non-coplanar group) are unioned
  // into the same expansion when `applyCreaseBleed` holds. Those two groups
  // are separate SVGs, so their expanded clips OVERLAP rather than landing in
  // one nonzero path — safe only because the caller then paints the
  // pre-blended color opaque (idempotent under overlap).
  //
  // Which crease edges may bleed is decided by the caller, per neighbouring
  // PLANE, and handed down as `allowedCreaseNeighbours` — see
  // `qualifiesCrease` for the three conditions a neighbour must meet
  // (camera-facing, emits an abutting layer in this pass, paints the same
  // resolved colour).
  const applyCreaseBleed = allowedCreaseNeighbours !== null;
  const creaseBleedsIntoNeighbour = (neighbours: number[] | undefined): boolean => {
    if (!neighbours || !allowedCreaseNeighbours) return false;
    for (const b of neighbours) if (allowedCreaseNeighbours.has(b)) return true;
    return false;
  };
  let anyCreaseBled = false;
  const memberClipsUv: Array<Array<[number, number]>> = group.memberPolysUv.map(
    (memberPoly, mi) => {
      const ccw = ensureCcw2D(memberPoly);
      const shared = group.memberSharedEdges?.[mi];
      const crease = applyCreaseBleed ? group.memberCreaseEdges?.[mi] : undefined;
      const sharedCount = shared?.size ?? 0;
      const creaseCount = crease?.size ?? 0;
      if ((sharedCount === 0 && creaseCount === 0) || ccw.length < 3) return ccw;
      const flat: number[] = [];
      for (const p of ccw) flat.push(p[0], p[1]);
      let bledCrease = false;
      const amounts = ccw.map((_, e) => {
        const isCrease = creaseBleedsIntoNeighbour(crease?.get(e));
        if (!shared?.has(e) && !isCrease) return 0;
        const amount = safePlanSeamBleedAmount(flat, e, SHADOW_CLIP_SEAM_BLEED);
        if (amount > 0 && isCrease) bledCrease = true;
        return amount;
      });
      let any = false;
      for (const a of amounts) if (a > 0) { any = true; break; }
      if (!any) return ccw;
      const expanded = offsetConvexPolygonPointsByEdgeAmounts(flat, amounts);
      if (expanded === flat || expanded.length !== flat.length) return ccw;
      if (bledCrease) anyCreaseBled = true;
      const out2: Array<[number, number]> = [];
      for (let i = 0; i < expanded.length; i += 2) {
        out2.push([expanded[i]!, expanded[i + 1]!]);
      }
      return out2;
    },
  );
  // Widen the PRE-CLIP copy of the group hull so it cannot cap a bled member
  // edge (see CLIP_OUTLINE_EXTRA). Only where a crease edge was actually
  // bled: everywhere else the stored outline must be used verbatim or
  // multi-light and textured receivers would shift. Within-group shared edges
  // are interior to the hull and never need it. The stored `outlineUv` — and
  // therefore the face plane's box and matrix — is never touched either way.
  const clipOutlineUv = anyCreaseBled && CLIP_OUTLINE_EXTRA > 0
    ? expandConvexHullOutward(outlineUv, CLIP_OUTLINE_EXTRA)
    : outlineUv;
  const clipPad = clipOutlineUv === outlineUv ? 0 : CLIP_OUTLINE_EXTRA;
  // Projection prefilter bounds. Padded with the clip widening so a caster
  // whose footprint only reaches into the bled margin is not rejected here.
  const fMinU = minU - clipPad, fMinV = minV - clipPad;
  const fMaxU = group.minU + width + clipPad;
  const fMaxV = group.minV + height + clipPad;
  for (let casterIdx = 0; casterIdx < casters.length; casterIdx++) {
    const casterEntry = casters[casterIdx]!;
    const sharedEdgeMap = casterEntry.selfShadowEdgeMap;

    // Silhouette path: when the caster qualified for silhouette
    // extraction, project each closed loop onto this receiver face
    // instead of fan-triangulating every front-facing polygon. One
    // sub-path per loop replaces O(items) sub-paths.
    const silhouette = silhouetteByCaster[casterIdx];
    if (silhouette !== null) {
      // Empty loop set means "light fully behind mesh" → no shadow on
      // this receiver from this caster.
      if (silhouette.length === 0) continue;
      // Parametric (override) loops carry coverage holes (courtyards, the
      // coliseum arena) as opposite-wound loops. Preserving that relative
      // winding lets them subtract under the path's nonzero fill. The
      // (u,v) basis may flip handedness, so pick one global orientation from
      // the largest loop (→ outer CCW) and apply it uniformly. The exact
      // silhouette path keeps per-loop `ensureCcw2D` (no holes there).
      const isOverride = !!casterEntry.overrideSilhouette;
      let overrideFlip = false;
      if (isOverride) {
        let bestAbs = 0;
        for (const loop of silhouette) {
          if (loop.length < 3) continue;
          const ab = clipLoopAbovePlane(loop, O, n, SELF_SHADOW_EPS);
          if (ab.length < 3) continue;
          const pr = ab.map(projectOntoPlane);
          let area = 0;
          for (let i = 0; i < pr.length; i++) {
            const p = pr[i]!, q = pr[(i + 1) % pr.length]!;
            area += p[0] * q[1] - q[0] * p[1];
          }
          if (Math.abs(area) > bestAbs) { bestAbs = Math.abs(area); overrideFlip = area < 0; }
        }
      }
      for (const loop of silhouette) {
        if (loop.length < 3) continue;
        // 3D clip against the receiver plane half-space first — silhouette
        // vertices that sit BELOW the receiver project to the wrong side
        // of the (u,v) basis and produce inverted shadows.
        const above3D = clipLoopAbovePlane(loop, O, n, SELF_SHADOW_EPS);
        if (above3D.length < 3) continue;
        const projected = above3D.map(projectOntoPlane);
        const subjectCcw = isOverride
          ? (overrideFlip ? [...projected].reverse() : projected)
          : ensureCcw2D(projected);
        const reachClipped = reachRect.length === 4
          ? clipPolygonToConvex2D(subjectCcw, reachRect)
          : subjectCcw;
        if (reachClipped.length < 3) continue;
        const clip = clipPolygonToConvex2D(reachClipped, clipOutlineUv);
        if (clip.length < 3) continue;
        let bucket: { id: T; verts: Vec2[][]; subPolygonIndices: number[] } | undefined;
        for (const memberClipPoly of memberClipsUv) {
          const memberClip = clipPolygonToConvex2D(clip, memberClipPoly);
          if (memberClip.length < 3) continue;
          if (!bucket) {
            bucket = clippedByCaster.get(casterEntry.id);
            if (!bucket) {
              bucket = { id: casterEntry.id, verts: [], subPolygonIndices: [] };
              clippedByCaster.set(casterEntry.id, bucket);
            }
          }
          bucket.verts.push(memberClip);
          // Silhouette path has no source-polygon attribution; use -1
          // so DevTools tooling can tell it apart from per-poly indices.
          bucket.subPolygonIndices.push(-1);
          totalClipped++;
        }
      }
      continue;
    }

    for (const item of casterEntry.items) {
      // Seam-shadow cull: if this caster polygon shares an edge with ANY
      // of the receiver face's member polygons, skip — projecting a
      // shared-edge poly always produces a thin sliver along the seam,
      // independent of plane angle. Without this cull, smooth-shaded
      // GLB meshes (apple, sphere, teapot) get a dark spiderweb of
      // shadow streaks at every vertex.
      if (sharedEdgeMap) {
        const adj = sharedEdgeMap.get(item.polygonIndex);
        if (adj) {
          let sharesEdge = false;
          for (const memberIdx of group.memberPolyIndices) {
            if (adj.has(memberIdx)) { sharesEdge = true; break; }
          }
          // Seam-shadow cull, but ONLY when the caster is near-COPLANAR with
          // the receiver face. That's the smooth-shaded-mesh case the cull is
          // for: edge-neighbour faces a few degrees apart project sub-pixel
          // slivers (the apple/sphere/teapot "spiderweb"). A caster at a real
          // angle to the receiver across a shared edge — a wing over a
          // fuselage, a wall meeting a floor — casts a genuine self-shadow and
          // must be kept (culling it left big holes on faceted meshes).
          if (sharesEdge) {
            const cn = item.planeN;
            const coplanar = !cn ||
              Math.abs(cn[0] * n[0] + cn[1] * n[1] + cn[2] * n[2]) > SEAM_COPLANAR_TOL;
            if (coplanar) continue;
          }
        }
      }
      // Light back-face cull: a caster polygon whose normal points AWAY
      // from the light cannot cast shadow on anything beyond what the
      // matching front-facing polygons (across the same closed mesh
      // silhouette) already cover. For convex closed meshes the projected
      // shadow is unchanged; for concave closed meshes the union under
      // fill-rule=nonzero collapses to the same silhouette. For open
      // one-sided meshes lit from behind the shadow disappears — this
      // is the "single-sided material" semantic that most pipelines
      // default to. Use a small epsilon so polygons exactly edge-on
      // (grazing the light) still cast — they're the silhouette edge
      // of a closed mesh.
      if (item.planeN && !doubleSidedByCaster[casterIdx]) {
        let lx = Lx, ly = Ly, lz = Lz;
        if (isPoint) {
          // To-source direction from the caster polygon's centroid.
          let cx = 0, cy = 0, cz = 0;
          for (const w of item.wv) { cx += w[0]; cy += w[1]; cz += w[2]; }
          const inv = item.wv.length > 0 ? 1 / item.wv.length : 0;
          const d = dirAt([cx * inv, cy * inv, cz * inv]);
          lx = d[0]; ly = d[1]; lz = d[2];
        }
        const cnDotL = item.planeN[0] * lx + item.planeN[1] * ly + item.planeN[2] * lz;
        if (cnDotL > -1e-6) continue;
      }
      // Coplanar caster skip.
      if (item.planeN) {
        const cn = item.planeN;
        const dot = cn[0] * n[0] + cn[1] * n[1] + cn[2] * n[2];
        if (Math.abs(dot) > 1 - COPLANAR_NORMAL_TOL) {
          const sign = dot > 0 ? 1 : -1;
          if (Math.abs(item.planeOffset - sign * receiverPlaneOffset) < COPLANAR_OFFSET_TOL) {
            continue;
          }
        }
      }
      // 8-projection bbox prefilter, also confirms ≥ 1 corner ABOVE plane.
      const corners = item.bboxCorners;
      let anyAbove = false;
      let pMinU = Infinity, pMinV = Infinity, pMaxU = -Infinity, pMaxV = -Infinity;
      for (let ci = 0; ci < 8; ci++) {
        const c = corners[ci]!;
        if (planeDist(c) > SELF_SHADOW_EPS) anyAbove = true;
        const pr = projectOntoPlane(c);
        if (pr[0] < pMinU) pMinU = pr[0];
        if (pr[0] > pMaxU) pMaxU = pr[0];
        if (pr[1] < pMinV) pMinV = pr[1];
        if (pr[1] > pMaxV) pMaxV = pr[1];
      }
      if (!anyAbove) continue;
      if (pMaxU < fMinU || pMinU > fMaxU || pMaxV < fMinV || pMinV > fMaxV) continue;
      const wv = item.wv;
      // Fan-triangulate.
      for (let triIdx = 1; triIdx < wv.length - 1; triIdx++) {
        const tA = wv[0]!, tB = wv[triIdx]!, tC = wv[triIdx + 1]!;
        const dA = planeDist(tA), dB = planeDist(tB), dC = planeDist(tC);
        const above: Vec3[] = [];
        const cycle: Array<[Vec3, number]> = [[tA, dA], [tB, dB], [tC, dC]];
        for (let k = 0; k < 3; k++) {
          const [p, dp] = cycle[k]!;
          const [q, dq] = cycle[(k + 1) % 3]!;
          const pAbove = dp > SELF_SHADOW_EPS;
          const qAbove = dq > SELF_SHADOW_EPS;
          if (pAbove) above.push(p);
          if (pAbove !== qAbove) above.push(planeCross(p, q, dp, dq));
        }
        if (above.length < 3) continue;
        const projected = above.map(projectOntoPlane);
        const subjectCcw = ensureCcw2D(projected);
        // Shadow-reach clip: cap how far the projected shadow can stretch
        // beyond the caster mesh's perpendicular footprint on this face,
        // before the (potentially expensive) outline + member clips.
        const reachClipped = reachRect.length === 4
          ? clipPolygonToConvex2D(subjectCcw, reachRect)
          : subjectCcw;
        if (reachClipped.length < 3) continue;
        const clip = clipPolygonToConvex2D(reachClipped, clipOutlineUv);
        if (clip.length < 3) continue;
        // Clip the projected shadow against each MEMBER polygon of the
        // receiver face group, not just the group's outer outline. The
        // outline can span concave regions / holes / disconnected
        // coplanar islands where the mesh has no actual surface;
        // clipping against the union of members keeps shadow pixels
        // strictly over real mesh polygons.
        //
        // Self-shadow sliver cull is applied PER MEMBER-CLIP (not on the
        // outline-clip): smooth-shaded GLBs produce many near-coplanar
        // adjacent polys whose individual member-clips come out as long
        // thin sub-pixel-adjacent streaks the user reads as visual
        // noise. Earlier the cull ran on the outline-clip and would
        // drop legitimate thin shadows landing on a thin-but-real
        // member polygon (e.g. flight-system poly 38, a long diagonal
        // slab receiving a thin shadow from the outer ring). Moving the
        // cull onto each member-clip lets real thin shadows through
        // while still discarding tiny-area / extreme-aspect noise.
        let bucket: { id: T; verts: Vec2[][]; subPolygonIndices: number[] } | undefined;
        for (const memberClipPoly of memberClipsUv) {
          const memberClip = clipPolygonToConvex2D(clip, memberClipPoly);
          if (memberClip.length < 3) continue;
          if (sharedEdgeMap) {
            let twiceArea = 0;
            let minClipX = Infinity, maxClipX = -Infinity;
            let minClipY = Infinity, maxClipY = -Infinity;
            for (let pi = 0; pi < memberClip.length; pi++) {
              const p1 = memberClip[pi]!;
              const p2 = memberClip[(pi + 1) % memberClip.length]!;
              twiceArea += p1[0] * p2[1] - p2[0] * p1[1];
              if (p1[0] < minClipX) minClipX = p1[0];
              if (p1[0] > maxClipX) maxClipX = p1[0];
              if (p1[1] < minClipY) minClipY = p1[1];
              if (p1[1] > maxClipY) maxClipY = p1[1];
            }
            const clipArea = Math.abs(twiceArea) * 0.5;
            // Pure tiny-area noise → drop. Aspect-only filter is gone:
            // legitimate thin shadows (poly 38) trip it; member-clip is
            // the geometric guard against bridging-region false positives.
            if (clipArea < 5) continue;
          }
          if (!bucket) {
            bucket = clippedByCaster.get(casterEntry.id);
            if (!bucket) {
              bucket = { id: casterEntry.id, verts: [], subPolygonIndices: [] };
              clippedByCaster.set(casterEntry.id, bucket);
            }
          }
          bucket.verts.push(memberClip);
          bucket.subPolygonIndices.push(item.polygonIndex);
          totalClipped++;
        }
      }
    }
  }

  if (totalClipped === 0 || !(width > 0) || !(height > 0)) return null;

  // Tight shadow-content bbox in (u, v). The receiver face outline can be
  // huge (e.g. a 17500×17500 CSS-px floor at world units × BASE_TILE), but
  // the actual shadow content typically covers a fraction of that area.
  // Sizing the SVG to the receiver outline made Chrome's compositor drop
  // the entire layer past certain perspective angles (the projected
  // trapezoid grew unboundedly when one corner approached the horizon).
  // Clipping the SVG to the shadow's tight bbox keeps the layer small
  // enough that compositor heuristics keep painting it at every camera
  // orientation. The on-screen geometry is unchanged: matrix3d is rebased
  // to the tight bbox and path coordinates are emitted relative to it.
  let shMinU = Infinity, shMinV = Infinity, shMaxU = -Infinity, shMaxV = -Infinity;
  for (const entry of clippedByCaster.values()) {
    for (const verts of entry.verts) {
      for (const pt of verts) {
        if (pt[0] < shMinU) shMinU = pt[0];
        if (pt[0] > shMaxU) shMaxU = pt[0];
        if (pt[1] < shMinV) shMinV = pt[1];
        if (pt[1] > shMaxV) shMaxV = pt[1];
      }
    }
  }
  // Round outward to whole pixels so the SVG covers the path with one px
  // of slack on each side (matches the path's `.toFixed(1)` precision).
  shMinU = Math.floor(shMinU - 1);
  shMinV = Math.floor(shMinV - 1);
  shMaxU = Math.ceil(shMaxU + 1);
  shMaxV = Math.ceil(shMaxV + 1);
  // Clamp the tight bbox to the face outline so we never extend the SVG
  // past the receiver surface (would let a stray pixel render off-face).
  if (shMinU < minU - clipPad) shMinU = minU - clipPad;
  if (shMinV < minV - clipPad) shMinV = minV - clipPad;
  if (shMaxU > minU + width + clipPad) shMaxU = minU + width + clipPad;
  if (shMaxV > minV + height + clipPad) shMaxV = minV + height + clipPad;
  const tightW = shMaxU - shMinU;
  const tightH = shMaxV - shMinV;
  if (!(tightW > 0) || !(tightH > 0)) return null;

  // matrix3d for the tight SVG: O + shMinU*u + shMinV*v + lift*n
  const liftN = group.lift;
  const tx = O[0] + shMinU * u[0] + shMinV * v[0] + liftN * n[0];
  const ty = O[1] + shMinU * u[1] + shMinV * v[1] + liftN * n[1];
  const tz = O[2] + shMinU * u[2] + shMinV * v[2] + liftN * n[2];
  const tm = [
    u[0], u[1], u[2], 0,
    v[0], v[1], v[2], 0,
    n[0], n[1], n[2], 0,
    tx,   ty,   tz,   1,
  ];
  const tightMatrixCss = `matrix3d(${tm.map((x) => x.toFixed(4)).join(",")})`;

  const paths: Array<ReceiverShadowPath<T>> = [];
  const facePolysUv: Array<Array<[number, number]>> = [];
  for (const entry of clippedByCaster.values()) {
    let d = "";
    for (const verts of entry.verts) {
      d += `M${(verts[0]![0] - shMinU).toFixed(1)},${(verts[0]![1] - shMinV).toFixed(1)}`;
      for (let j = 1; j < verts.length; j++) {
        d += `L${(verts[j]![0] - shMinU).toFixed(1)},${(verts[j]![1] - shMinV).toFixed(1)}`;
      }
      d += "Z";
      facePolysUv.push(verts.map((p) => [p[0], p[1]] as [number, number]));
    }
    paths.push({ casterId: entry.id, d, casterPolygonIndices: entry.subPolygonIndices });
  }

  return {
    faceIndex: group.faceIndex,
    memberPolyIndices: group.memberPolyIndices,
    matrixCss: tightMatrixCss,
    width: tightW,
    height: tightH,
    fill: fillColor,
    opacity: effOp,
    paths,
    fullLitFill,
    facePolysUv,
    preblendEligible,
    creaseBled: anyCreaseBled,
  };
}
