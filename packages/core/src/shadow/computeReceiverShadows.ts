/**
 * Pure receiver-shadow algorithm. For each coplanar receiver face group on a
 * `receiveShadow: true` mesh, project every caster polygon onto that face's
 * plane along the directional-light vector, Sutherland-Hodgman-clip against
 * the face outline, and emit one ShadowFaceSpec per visible group.
 *
 * Shared across vanilla / React / Vue. Renderers handle cache invalidation
 * + DOM mounting; this module owns the geometry.
 *
 * Caching strategy: every input is precomputed by the caller (caster items +
 * receiver face planes). The caller maintains WeakMap<Mesh, ...> caches and
 * re-runs the prepare* helpers only when their bust keys change. The
 * compute step is pure data-in/data-out so it's safe to call every frame.
 */
import type { CameraCullRotation } from "../cull/cameraBackfaceCulling";
import { meshScaleVec3 } from "./receiverFaceGroups";
import {
  classifyFacing,
  extractSilhouetteLoops,
  silhouetteReliable,
} from "./silhouette";
import type { Vec3 } from "../types";
import { mergeReceiverShadowPasses } from "./receiver/merge";
import { computePlaneShadowSpec, type PlaneProjectionContext } from "./receiver/projection";
import { computePlaneShading, type PlaneShadingContext } from "./receiver/shading";
import type {
  ComputeReceiverShadowFacesInput,
  MergedReceiverShadowInput,
  MergedShadowFace,
  PlaneShading,
  ReceiverShadowFaceSpec,
} from "./receiver/types";

export {
  POLY_DEFAULT_SHADOW_LIFT,
  SHADOW_CLIP_SEAM_BLEED,
  type CasterPolyItem,
  type ComputeReceiverShadowFacesInput,
  type MergedReceiverShadowInput,
  type MergedShadowFace,
  type MergedShadowLayer,
  type ReceiverCasterInput,
  type ReceiverFacePlane,
  type ReceiverShadowFaceSpec,
  type ReceiverShadowPath,
  type ReceiverShadowSignatureLights,
} from "./receiver/types";

export {
  buildSharedEdgeMap,
  prepareCasterEdgeOwners,
  prepareCasterPolyItems,
  prepareReceiverFacePlanes,
  receiverShadowCameraSignature,
} from "./receiver/preparation";

/** Minimum item count required to attempt per-caster-mesh silhouette
 *  extraction. For smaller meshes (crates, simple primitives) the
 *  per-poly path stays cheaper than building the edge map and walking
 *  loops. See `bench/notes/SHADOW_PERF_LOG.md` H9. */
const SILHOUETTE_MIN_POLYS = 40;

/**
 * The pure per-frame algorithm. Returns one ReceiverShadowFaceSpec for each
 * visible receiver face that catches at least one caster's shadow. Skips
 * back-facing faces. Caller mounts SVGs per spec.
 */
export function computeReceiverShadowFaces<T = unknown>(
  input: ComputeReceiverShadowFacesInput<T>,
): ReceiverShadowFaceSpec<T>[] {
  const {
    receiverPlanes, receiverPolygons, receiverHasTexture, casters,
    lightDir, lightPos, allPointLights, thisPointIndex,
    cameraRot, ambientLight, directionalLight, shadow, creaseBleed,
  } = input;

  const llen = Math.hypot(lightDir[0], lightDir[1], lightDir[2]) || 1;
  const Lx = lightDir[0] / llen;
  const Ly = lightDir[1] / llen;
  const Lz = lightDir[2] / llen;
  // Per-point to-source direction. Directional lights ignore the argument
  // and return the constant `[Lx, Ly, Lz]` so the directional code path is
  // byte-identical; point lights return the normalized vector from the
  // shading point toward the light position.
  const isPoint = !!lightPos;
  const dirAt = isPoint
    ? (p: Vec3): Vec3 => {
        const dx = lightPos![0] - p[0];
        const dy = lightPos![1] - p[1];
        const dz = lightPos![2] - p[2];
        const len = Math.hypot(dx, dy, dz) || 1;
        return [dx / len, dy / len, dz / len];
      }
    : (_p: Vec3): Vec3 => [Lx, Ly, Lz];
  const ambColor = ambientLight?.color ?? "#ffffff";
  const ambIntensity = ambientLight?.intensity ?? 0.4;
  const dirIntensity = directionalLight?.intensity ?? 1;
  const dirColor = directionalLight?.color ?? "#ffffff";
  const userShadowColor = shadow?.color ?? "#000000";
  const opacity = shadow?.opacity ?? 0.25;
  // This pass excludes one light from the receiver's lit color: the directional
  // light when it's the directional pass (no lightPos), else the point light at
  // `thisPointIndex`. The shadow then paints the "remaining light" color so a
  // region blocked from one colored light still shows the others (Three.js
  // colored shadows). A lone directional light → remaining = ambient only,
  // identical to the previous flat fill (no regression).
  const isDirPass = !isPoint;
  // `maxExtend` ("shadow reach") caps how far a shadow can stretch beyond
  // the caster's perpendicular footprint on the receiver plane — matches
  // the semantic already applied in groundShadow.ts to the infinite-ground
  // path. Without it, low-angle lights on a large receiver mesh project
  // shadows across the receiver's full outline (apple-on-floor was ~6k px).
  const maxExtend = shadow?.maxExtend ?? 2000;

  const out: ReceiverShadowFaceSpec<T>[] = [];

  // Per-caster silhouette precompute. For caster meshes that pass the
  // gate (have a cached edgeOwners map, aren't the receiver, have enough
  // polygons, have plane normals on most items), extract the closed
  // silhouette loops in world frame ONCE per frame. The per-receiver-face
  // loop below projects these loops onto each face's (u,v) basis instead
  // of fan-triangulating every front-facing caster polygon. See H9 in
  // `bench/notes/SHADOW_PERF_LOG.md`.
  //
  // `silhouetteByCaster[i]` is `null` when the caster doesn't qualify
  // (fall through to per-poly path) or `Vec3[][]` when it does (use
  // silhouette path; may be `[]` meaning "light fully behind mesh →
  // emit no shadow at all").
  // Per-caster flag: cast DOUBLE-SIDED (skip the light-back-face cull in the
  // per-poly path). Set only for cross-mesh casters that QUALIFIED for the
  // silhouette fast path but were rejected as unreliable — i.e. messy /
  // imported geometry (inconsistent winding, single-sided interior walls).
  // There, single-sided casting drops light-back-facing occluder faces and
  // leaves holes in the receiver's shadow (matches three.js DoubleSide).
  // Clean closed meshes keep single-sided casting (correct + cheaper).
  const doubleSidedByCaster: boolean[] = new Array(casters.length).fill(false);
  const silhouetteByCaster: Array<Vec3[][] | null> = casters.map((casterEntry, casterIdx) => {
    // Parametric-shadow override: low-res silhouette loops the projector casts
    // onto each receiver face. A point pass uses the per-light RADIAL loops
    // (`overridePointSilhouettes[thisPointIndex]`) — the directional loops are
    // the wrong outline for a finite-distance light. An undefined per-point
    // entry means this caster skipped parametric (flat/convex) → fall through
    // to the exact point path.
    if (isPoint) {
      if (casterEntry.overridePointSilhouettes) {
        const o = casterEntry.overridePointSilhouettes[thisPointIndex ?? -1];
        if (o) return o;
      } else if (casterEntry.overrideSilhouette) {
        return casterEntry.overrideSilhouette;
      }
    } else if (casterEntry.overrideSilhouette) {
      return casterEntry.overrideSilhouette;
    }
    // Point lights: project the caster SILHOUETTE (its outline as seen from
    // the light), not individual back-faces. An object resting on the
    // receiver casts a FILLED contact shadow; the per-poly back-face union
    // only produces a thin frame (side faces are edge-on to an overhead
    // light, the contact face is coplanar and culled), leaving the interior
    // unshadowed. Facing is per-polygon here (each face's normal vs the
    // direction to the light position), unlike the directional constant.
    if (isPoint) {
      if (casterEntry.selfShadowEdgeMap) { doubleSidedByCaster[casterIdx] = true; return null; }
      const edgeOwners = casterEntry.edgeOwners;
      if (!edgeOwners) return null;
      const N = casterEntry.casterPolygonCount ?? 0;
      if (N === 0) return null;
      const facing: boolean[] = new Array(N).fill(true);
      for (const item of casterEntry.items) {
        if (item.polygonIndex >= N) continue;
        const nrm = item.planeN;
        if (!nrm) { facing[item.polygonIndex] = true; continue; }
        let cx = 0, cy = 0, cz = 0;
        for (const w of item.wv) { cx += w[0]; cy += w[1]; cz += w[2]; }
        const inv = item.wv.length > 0 ? 1 / item.wv.length : 0;
        const d = dirAt([cx * inv, cy * inv, cz * inv]);
        // Caster (inside silhouette) when the normal points away from the
        // light, matching classifyFacing's directional convention.
        facing[item.polygonIndex] = nrm[0] * d[0] + nrm[1] * d[1] + nrm[2] * d[2] < -1e-6;
      }
      if (!silhouetteReliable(edgeOwners, facing)) { doubleSidedByCaster[casterIdx] = true; return null; }
      return extractSilhouetteLoops(edgeOwners, facing);
    }
    const edgeOwners = casterEntry.edgeOwners;
    // Self-shadow (caster IS the receiver mesh): use the per-poly path AND
    // cast double-sided. Imported meshes have occluder faces that point away
    // from the light yet sit between the light and a LIT receiver face;
    // single-sided casting drops them and leaves holes (e.g. flight poly 46
    // lost 353 occluders). Closed meshes are unaffected — their far back-faces
    // sit below each lit receiver's plane and get above-plane-culled, so this
    // adds no spurious self-shadow (verified: apple unchanged).
    if (casterEntry.selfShadowEdgeMap) { doubleSidedByCaster[casterIdx] = true; return null; }
    if (!edgeOwners) return null;
    const N = casterEntry.casterPolygonCount ?? 0;
    if (N < SILHOUETTE_MIN_POLYS) return null;
    if (casterEntry.items.length < SILHOUETTE_MIN_POLYS) return null;
    // At least 50% of items must have a planeN — otherwise the mesh is
    // degenerate (scribble / zero-area polys) and the silhouette would be
    // unreliable. Fall back to per-poly.
    let withNormals = 0;
    for (const item of casterEntry.items) if (item.planeN) withNormals++;
    if (withNormals * 2 < casterEntry.items.length) return null;

    // Build facing[polygonIndex] from items. Polygons NOT in items (atlas-
    // filtered out) get treated as not-facing — their edges contribute as
    // boundary against included neighbours, which is the conservative
    // choice (slightly larger silhouette but never smaller than real).
    const normals: Array<Vec3 | null> = new Array(N).fill(null);
    for (const item of casterEntry.items) {
      if (item.planeN && item.polygonIndex < N) {
        normals[item.polygonIndex] = item.planeN;
      }
    }
    const facing = classifyFacing(normals, lightDir);
    // Only take the silhouette fast path when the silhouette is a clean
    // union of simple closed loops. For meshes whose silhouette has
    // non-manifold / T-junction / open-boundary vertices (imported
    // architecture like the castle), the loop walk mis-chains and the
    // projection leaves visible gaps in the cast shadow — fall back to the
    // per-poly union (returned null), which is gap-free for any topology.
    // Such meshes also cast double-sided (see doubleSidedByCaster) so the
    // per-poly fallback doesn't drop light-back-facing occluder faces.
    if (!silhouetteReliable(edgeOwners, facing)) {
      doubleSidedByCaster[casterIdx] = true;
      return null;
    }
    return extractSilhouetteLoops(edgeOwners, facing);
  });

  // The face-plane normals `group.n` are already in world frame (the
  // worldCss wrap in prepareReceiverFacePlanes applies the mesh rotation
  // before the plane is built). Pass a camera-only rotation to
  // normalFacesCamera so it doesn't re-apply mesh rotation a second time
  // — otherwise certain mesh orientations spuriously back-face-cull
  // visible receiver faces (the abrupt cliff at e.g. orz=-61 on the
  // flight model where ~10 face planes vanished together).
  const cameraOnlyRot: CameraCullRotation = { rotX: cameraRot.rotX, rotY: cameraRot.rotY };

  // ── Per-plane shading facts ─────────────────────────────────────────────
  // Resolved for EVERY plane up front, not lazily inside the projection loop,
  // because a crease bleed on plane A is a statement about plane B: it may only
  // expand into a neighbour that is itself lit, camera-facing, and painting the
  // very same resolved colour (see `qualifiesCrease`). That question has to be
  // answerable for B before A's clips are built. Everything here is O(members)
  // arithmetic — no projection, no clipping — so computing it for planes that
  // later emit nothing is cheap.
  const shadingCtx: PlaneShadingContext = {
    dirAt, cameraOnlyRot, Lx, Ly, Lz, isDirPass, isPoint,
    allPointLights, thisPointIndex, dirIntensity, dirColor,
    ambColor, ambIntensity, opacity, receiverHasTexture,
    receiverPolygons, userShadowColor,
  };
  const shadingByPlane: PlaneShading[] = receiverPlanes.map((group) =>
    computePlaneShading(group, shadingCtx),
  );

  const projectionCtx: PlaneProjectionContext<T> = {
    casters, silhouetteByCaster, doubleSidedByCaster,
    isPoint, Lx, Ly, Lz, dirAt, maxExtend,
  };

  // ── Two-phase crease resolution ─────────────────────────────────────────
  // Phase 1 computes every face WITHOUT crease bleed. That answers, for each
  // plane, the question phase 2 needs: does this face emit a layer in this
  // pass at all? Emission is crease-independent in the direction that matters
  // — a bleed only ever GROWS a member clip, so a face that paints nothing
  // unexpanded paints nothing expanded either.
  //
  // Phase 2 re-runs only the planes that have at least one qualifying crease
  // neighbour. On a receiver where nothing qualifies (the common case: crease
  // neighbours are non-coplanar, so their Lambert terms and therefore their
  // resolved colours differ) phase 2 does no work at all.
  const specs: Array<ReceiverShadowFaceSpec<T> | null> =
    receiverPlanes.map((group, i) =>
      computePlaneShadowSpec(group, shadingByPlane[i]!, null, projectionCtx),
    );

  if (creaseBleed === true) {
    /**
     * May plane `a` bleed a member clip across a crease into plane `b`?
     *
     * 1. `b` must FACE THE CAMERA. The expansion runs outward in a's own
     *    plane, so it lands on b only while b is drawn on the far side of the
     *    crease; at a crease on the camera silhouette the same expansion hangs
     *    in free space past the model's outline (measured as a 0.5 CSS px dark
     *    fringe outside a cube's outline). On a closed mesh EVERY edge has a
     *    neighbour, so "has a neighbour" alone never implies "not a silhouette
     *    edge".
     * 2. `b` must EMIT a layer in this pass. A camera-facing neighbour is not
     *    necessarily a shadowed one: under a vertical light a side face fails
     *    the L·n test and emits no SVG at all, and the top face bleeding its
     *    crease then paints shadow into empty space with nothing to fuse with.
     * 3. Both must paint the SAME resolved opaque colour. The bleed's whole
     *    licence is that overlapping opaque paints of ONE colour are
     *    idempotent. Each face's pre-blend derives from its own lit colour, and
     *    crease neighbours are by construction non-coplanar — so their colours
     *    usually differ, and overlapping two different opaque fills is not
     *    idempotent, it just paints one over the other: a seam of the wrong
     *    colour. Requiring equality is what makes the overlap sound.
     * 4. `b` must bleed BACK toward `a`. A one-sided bleed puts a's opaque
     *    pre-blend over a neighbour still painting at alpha, and the composite
     *    then depends on SVG paint order (b-over-a double-darkens).
     */
    const qualifiesCrease = (a: number, b: number): boolean => {
      const sa = shadingByPlane[a];
      const sb = shadingByPlane[b];
      if (!sa || !sb) return false;
      if (!sb.lit || !sb.camFacing) return false;
      if (sa.preblendPaint === null || sb.preblendPaint === null) return false;
      if (sa.preblendPaint !== sb.preblendPaint) return false;
      return receiverPlanes[b]?.creaseNeighbourPlanes?.has(a) === true;
    };

    for (let a = 0; a < receiverPlanes.length; a++) {
      if (specs[a] === null) continue;
      const group = receiverPlanes[a]!;
      const candidates = group.creaseNeighbourPlanes;
      if (!candidates || candidates.size === 0) continue;
      const allowed = new Set<number>();
      for (const b of candidates) {
        if (specs[b] === null || specs[b] === undefined) continue;
        if (qualifiesCrease(a, b)) allowed.add(b);
      }
      if (allowed.size === 0) continue;
      const bled = computePlaneShadowSpec(group, shadingByPlane[a]!, allowed, projectionCtx);
      if (bled) specs[a] = bled;
    }
  }

  for (const spec of specs) if (spec) out.push(spec);
  return out;
}

/**
 * Run every light pass for one receiver and merge each face's passes into a
 * single SVG descriptor. Shared by all three renderers so multi-light shadow
 * overlap is identical everywhere.
 */
export function computeMergedReceiverShadows<T = unknown>(
  input: MergedReceiverShadowInput<T>,
): MergedShadowFace[] {
  return mergeReceiverShadowPasses(input, computeReceiverShadowFaces);
}

/** Re-export caster scale helper for caller convenience. */
export { meshScaleVec3 };
