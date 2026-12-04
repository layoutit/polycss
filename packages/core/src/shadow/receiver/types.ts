/**
 * Shared types and constants for the receiver-shadow pipeline.
 */
import type { CameraCullRotation } from "../../cull/cameraBackfaceCulling";
import type { EdgeOwners } from "../silhouette";
import type {
  PolyAmbientLight,
  PolyDirectionalLight,
  Polygon,
  Vec3,
} from "../../types";

/**
 * Outward overscan (CSS px on the receiver plane — UV units) applied to a
 * member polygon's clip outline along its SHARED and CREASE edges only, before
 * shadow geometry is clipped against it. Exactly-abutting clipped subpaths
 * don't sum to full coverage under SVG antialiasing, so member seams and
 * creases showed a hairline light strip — the same artifact class the atlas
 * seam bleed solves for solid leaves. Edges with no neighbouring surface get
 * zero expansion so the shadow never leaks past the face-group boundary.
 *
 * Fixed constant: the scene `seamBleed` option does not flow into the
 * shadow pipeline (`shadow` options carry only color/opacity/maxExtend),
 * and threading it through all three renderers is out of scope here.
 */
export const SHADOW_CLIP_SEAM_BLEED = 0.75;

/**
 * Default clearance between a receiver face and the shadow painted on it, in
 * world units.
 *
 * Single source of truth on purpose: this default was previously written out at
 * seven call sites across the three renderers, and two of them drifted to
 * `0.001` — small enough that the receiver painted over its own shadow, so
 * `castShadow` + `receiveShadow` emitted paths that darkened nothing.
 *
 * Note this is a WORLD-unit value while the depth conflict it must win is
 * resolved in device pixels, so it still fails below roughly `zoom: 1`. That
 * limitation is documented for callers; fixing it needs projection-aware
 * clearance.
 */
export const POLY_DEFAULT_SHADOW_LIFT = 0.05;

/**
 * Per-receiver cached face geometry. One record per coplanar face group:
 * plane (O, n, u, v), outline polygon (Sutherland-Hodgman clip), bbox in
 * (u, v) for SVG sizing, and the pre-stringified matrix3d transform that
 * places an SVG on that face plane.
 *
 * All of this is invariant under light/caster changes. Per light tick the
 * caller just re-runs the per-tri SH and builds the path `d` — never
 * recompute groups or basis. Cache invalidated when the receiver's polygon
 * count or position changes.
 */
export interface ReceiverFacePlane {
  O: Vec3;
  n: Vec3;
  u: Vec3;
  v: Vec3;
  outlineUv: Array<[number, number]>;
  memberPolysUv: Array<Array<[number, number]>>;
  /** Parallel to `memberPolysUv`: each member's unsnapped world-space vertices
   *  (see `ReceiverPlaneGroup.memberPolysWorld`). Crease matching reads these
   *  rather than lifting (u, v) back to 3D, which would snap non-planar
   *  members onto their group plane and hide real creases.
   *
   *  Optional so a hand-built plane still type-checks: without it a face gets
   *  no crease detection and no pre-blend (its members' shading cannot be
   *  verified), which is the safe degradation, not a silent approximation. */
  memberPolysWorld?: Vec3[][];
  memberPolyIndices: number[];
  /** Parallel to `memberPolysUv`: CCW edge indices shared with another member
   *  of the same group (see `ReceiverPlaneGroup.memberSharedEdges`). Drives
   *  the member-clip seam bleed. Optional — absent means no seam bleed. */
  memberSharedEdges?: Array<ReadonlySet<number> | undefined>;
  /** Parallel to `memberPolysUv`: CCW edge index → the INDICES (into the same
   *  `ReceiverFacePlane[]`) of the neighbouring face planes across a CREASE —
   *  a neighbouring surface belonging to a DIFFERENT, non-coplanar face group.
   *  Those two groups emit separate SVGs, so their antialiased clip edges abut
   *  at the crease without summing to full coverage. Unioned with
   *  `memberSharedEdges` at clip-expansion time so one pass bleeds both
   *  classes. Filled by `prepareReceiverFacePlanes` after the occlusion cull;
   *  edges already in `memberSharedEdges` are skipped (already bled).
   *
   *  Plane INDICES are kept — not just the edge index, and not just the
   *  neighbour's normal — because bleeding across a crease is only safe when
   *  the neighbour on the far side actually paints an abutting, compatible
   *  shadow layer in this same pass. Answering that needs the neighbour's
   *  identity (its facing, its emission, its resolved fill), which a bare
   *  normal cannot supply. Indices are valid only for the array the planes
   *  were prepared as: callers pass `prepareReceiverFacePlanes`' result
   *  through unfiltered and unreordered.
   *
   *  Optional, and filled in place by `prepareReceiverFacePlanes`; absent
   *  means no crease bleed. */
  memberCreaseEdges?: Array<ReadonlyMap<number, number[]> | undefined>;
  /** Every plane index this plane marks a crease edge toward, unioned across
   *  members. Lets the bleed test ask "does the neighbour bleed BACK at me?"
   *  in O(1) — a one-sided bleed would paint an opaque pre-blend over a
   *  neighbour still painting at alpha, which double-darkens the overlap
   *  depending on SVG paint order. Filled alongside `memberCreaseEdges`. */
  creaseNeighbourPlanes?: ReadonlySet<number>;
  minU: number;
  minV: number;
  width: number;
  height: number;
  matrixCss: string;
  faceIndex: number;
  /** World-frame lift (already × BASE_TILE) along +n. Re-applied per-frame
   *  when building a tight shadow SVG matrix so the SVG hovers over the face. */
  lift: number;
}

/**
 * Per-caster cached per-polygon data: world-space vertices + 3D AABB
 * corners + caster-polygon plane normal/offset. Invariant under light
 * direction; depends only on the caster mesh's geometry and position.
 */
export interface CasterPolyItem {
  wv: Vec3[];
  bboxCorners: Vec3[];
  planeN: Vec3 | null;
  planeOffset: number;
  polygonIndex: number;
}

/** A caster mesh's prepared items paired with a stable identifier the caller
 *  can use for per-path attribution. */
export interface ReceiverCasterInput<T = unknown> {
  /** Caller-defined identifier (e.g. mesh ref, mesh shadow id). Echoed back
   *  on each emitted path so the renderer can map a subpath to its source
   *  caster mesh. */
  id: T;
  items: CasterPolyItem[];
  /** Self-shadow edge adjacency. When this caster is the same mesh as the
   *  receiver, the renderer pre-computes a map polygonIndex →
   *  set-of-other-polygonIndex that share at least one edge (within
   *  EDGE_MATCH_EPS). The shadow algorithm skips projecting `polygonIndex`
   *  onto any receiver face whose member set intersects the shared-edge
   *  set — those projections are sliver shadows along seams (smooth-shaded
   *  GLB meshes, subdivided spheres) that the user never wants to see. */
  selfShadowEdgeMap?: ReadonlyMap<number, ReadonlySet<number>>;
  /** Per-mesh edge ownership map for silhouette extraction. Cached by the
   *  caller (WeakMap<Mesh, …>) and shared across receivers within a frame.
   *  When present AND the caster is NOT the receiver AND items.length ≥
   *  SILHOUETTE_MIN_POLYS, the shadow algorithm projects per-mesh
   *  silhouette loops instead of every front-facing triangle — collapses
   *  the N-triangle path to 1 outline per caster per receiver. See H9 in
   *  `bench/notes/SHADOW_PERF_LOG.md`. */
  edgeOwners?: ReadonlyMap<string, EdgeOwners>;
  /** Total polygon count on the source caster mesh (NOT the filtered
   *  `items` count). Needed by silhouette extraction so the `facing`
   *  array is sized correctly even when atlas-plan / dedup filters drop
   *  some polygons from `items`. */
  casterPolygonCount?: number;
  /** Parametric-shadow override: a precomputed world-frame silhouette loop set
   *  (see `computeParametricShadowSilhouette`). When present it is projected
   *  directly — skipping per-poly and silhouette extraction — so a cheap,
   *  low-resolution outline casts onto every receiver via the normal pipeline. */
  overrideSilhouette?: Vec3[][];
  /** Per-point-light parametric override (indexed by the point light's index in
   *  `allPointLights`). A point pass uses this RADIAL silhouette instead of the
   *  directional `overrideSilhouette`; an undefined entry → exact point path. */
  overridePointSilhouettes?: Array<Vec3[][] | undefined>;
}

/** One contributing caster's shadow subpath on a single receiver face. */
export interface ReceiverShadowPath<T = unknown> {
  /** Caster id echoed from the input. */
  casterId: T;
  /** Path data string: `M…L…Z` subpaths in face-local (u, v) coordinates
   *  pre-translated so the SVG's `viewBox` is `0 0 width height`. */
  d: string;
  /** Source polygon indices on the caster mesh in subpath order (one per
   *  M…L…Z block). Used for DevTools attribution. */
  casterPolygonIndices: number[];
}

/** Per-receiver-face shadow spec. Renderer mounts one SVG per spec. */
export interface ReceiverShadowFaceSpec<T = unknown> {
  /** Index into the prepared `ReceiverFacePlane[]` list. Stable across
   *  frames; used as the `data-poly-shadow-receiver-face` attr. */
  faceIndex: number;
  /** Receiver polygon indices that make up this coplanar group. */
  memberPolyIndices: number[];
  /** matrix3d(...) transform that places the SVG on the face plane. */
  matrixCss: string;
  width: number;
  height: number;
  /** Fill (and stroke) color resolved per-face: textured receivers get the
   *  user's `shadow.color`; solid receivers get their own ambient-only
   *  shadePolygon for byte-exact Three.js parity. */
  fill: string;
  /** Per-face opacity (already accounts for textured-darken Lambert ratio
   *  if applicable). */
  opacity: number;
  paths: Array<ReceiverShadowPath<T>>;
  /** Full-lit face color C (all lights), for the multi-light merge: callers
   *  multiply C by each pass's `fill/C` factor so overlaps composite to the
   *  both-blocked color. Empty string for textured receivers (per-pixel base,
   *  multiply can't be uniform — those fall back to cumulative-alpha). */
  fullLitFill: string;
  /** Every clipped caster polygon for this pass in absolute face-(u,v) space
   *  (NOT offset by the tight bbox). The multi-light merge re-bases these to a
   *  shared per-face bbox so all lights' shadows live in one SVG. */
  facePolysUv: Array<Array<[number, number]>>;
  /** True when EVERY member polygon of this group paints exactly
   *  `fullLitFill`, AND the pre-blend of `fill` at `opacity` over it is
   *  representable — so a single-pass shadow may be emitted as that
   *  PRE-BLENDED color at alpha 1 instead of the shadowed color at `opacity`
   *  (identical pixel, but idempotent under overlap).
   *
   *  All three conditions are required:
   *  - solid receiver (a textured one has no uniform lit base);
   *  - every member paints `fullLitFill` — a group is formed by plane +
   *    adjacency, not material, and admits member normals up to
   *    `RECEIVER_NORMAL_TOL` apart, so neither one base color nor one Lambert
   *    term can be assumed. Checked per member against its OWN normal and
   *    centroid, i.e. exactly what the renderer bakes into the leaf;
   *  - `blendShadowOverLitBase` can actually represent the result. A
   *    translucent receiver shades to `rgba(...)`, which it cannot — and
   *    emitting the alpha form under expanded clips would double-darken. */
  preblendEligible: boolean;
  /** True when at least one member clip of this face was expanded across a
   *  CREASE edge into a neighbouring face group's SVG. Only these faces need
   *  the opaque pre-blend (that overlap is what alpha paint would
   *  double-darken); every other face keeps the alpha form, whose off-surface
   *  `shadow.lift` parallax at grazing angles is far less visible. */
  creaseBled: boolean;
}

/** The pass lights a camera signature is computed against. Omitting it makes
 *  the signature conservative (every plane contributes a bit). */
export interface ReceiverShadowSignatureLights {
  /** Directional to-source vector in CSS frame; omitted/null when the
   *  directional pass does not run. */
  lightDir?: Vec3 | null;
  /** CSS-frame positions of the shadow-casting point lights. */
  pointLightPositions?: ReadonlyArray<Vec3>;
}

/** Input for `computeReceiverShadowFaces`. */
export interface ComputeReceiverShadowFacesInput<T = unknown> {
  /** Precomputed face planes from `prepareReceiverFacePlanes`. */
  receiverPlanes: ReceiverFacePlane[];
  /** Receiver's polygon list, used to look up per-face fill color. */
  receiverPolygons: readonly Polygon[];
  /** Whether the receiver mesh has any textured polygons. Drives the
   *  textured-darken opacity calc vs solid-replace fill color. */
  receiverHasTexture: boolean;
  /** Per-caster items + caller id, in caller-defined order. */
  casters: ReceiverCasterInput<T>[];
  /** Light direction in CSS frame, pointing TOWARD the light (to-source).
   *  For a point light this is a representative direction (used only for the
   *  textured-receiver opacity ratio); per-vertex directions come from
   *  `lightPos`. */
  lightDir: Vec3;
  /** When set, the light is a point light at this CSS-frame position. The
   *  shadow projection becomes radial (per-vertex direction from the light)
   *  and the silhouette fast path is disabled (facing is per-polygon). */
  lightPos?: Vec3;
  /** Every point light in the scene (CSS-frame absolute positions), used to
   *  compute the SHADED shadow color — a shadow shows the receiver lit by all
   *  lights EXCEPT the blocked one, so a spot shadowed from one colored light
   *  still shows the others' color (Three.js parity). Includes non-shadow-
   *  casting lights, since they still illuminate the shadowed region. */
  allPointLights?: ReadonlyArray<{ position: Vec3; color?: string; intensity?: number }>;
  /** For a point-light pass, the index into `allPointLights` of the light
   *  being shadowed (excluded from the remaining-light fill). Undefined for
   *  the directional pass (which instead excludes the directional light). */
  thisPointIndex?: number;
  /** Camera cull rotation (rotX/rotY + receiver mesh rotation) so back-
   *  facing receiver faces can be skipped. */
  cameraRot: CameraCullRotation;
  /** Ambient light (used for solid-receiver shadow tint via shadePolygon). */
  ambientLight?: PolyAmbientLight;
  /** Directional light (used for textured-darken opacity calc). */
  directionalLight?: PolyDirectionalLight;
  /** Scene shadow options. */
  shadow?: { color?: string; opacity?: number; maxExtend?: number };
  /** Also bleed member clip outlines along CREASE edges (neighbour in a
   *  different, non-coplanar face group). Cross-group bleed makes shadow
   *  regions OVERLAP between two SVGs, which only composites correctly when
   *  the caller paints the pre-blended color opaque (see
   *  `computeMergedReceiverShadows`) — so it is opt-in and additionally gated
   *  per face on `preblendEligible`. */
  creaseBleed?: boolean;
}

/** One path inside a merged face SVG. */
export interface MergedShadowLayer {
  /** Path data (`M…L…Z`, already offset to the SVG's tight bbox). */
  d: string;
  /** Fill color (remaining-light color for a single layer, multiply factor for
   *  a merged solid layer, dark shadow color for textured). */
  fill: string;
  /** Apply `mix-blend-mode: multiply` (merged solid layers only). */
  multiply: boolean;
  /** Per-path opacity (1 for merged solid layers, which carry strength on the
   *  SVG; the pass's own opacity otherwise). */
  opacity: number;
}

/** One receiver FACE's merged shadow, ready to mount as a single SVG. */
export interface MergedShadowFace {
  faceIndex: number;
  memberPolyIndices: number[];
  matrixCss: string;
  width: number;
  height: number;
  /** SVG-level opacity (shadow strength for merged solid faces, else 1). */
  svgOpacity: number;
  /** Full-lit base path (merged solid faces only); null otherwise. */
  baseFill: string | null;
  baseD: string | null;
  layers: MergedShadowLayer[];
}

/** Inputs for `computeMergedReceiverShadows` — the full light set for one
 *  receiver, plus its prepared face planes and casters. */
export interface MergedReceiverShadowInput<T = unknown> {
  receiverPlanes: ReceiverFacePlane[];
  receiverPolygons: readonly Polygon[];
  receiverHasTexture: boolean;
  casters: ReceiverCasterInput<T>[];
  /** Directional light vector in CSS frame (to-source). */
  lightDir: Vec3;
  /** Run the directional pass (caller gates on a real, nonzero-intensity
   *  directional light). */
  runDirectional: boolean;
  /** One pass per shadow-casting point light: CSS position + index into
   *  `allPointLights`. Empty in dynamic mode (point lights are baked-only). */
  pointPasses: ReadonlyArray<{ lightPos: Vec3; index: number }>;
  /** All point lights (CSS positions) for the shaded shadow color; empty in
   *  dynamic mode. */
  allPointLights?: ReadonlyArray<{ position: Vec3; color?: string; intensity?: number }>;
  cameraRot: CameraCullRotation;
  ambientLight?: PolyAmbientLight;
  directionalLight?: PolyDirectionalLight;
  shadow?: { color?: string; opacity?: number; maxExtend?: number };
}

/** Internal per-plane shading facts resolved before projection. */
export interface PlaneShading {
  /** Face is turned toward this pass's light (can receive it at all). */
  lit: boolean;
  /** Face is turned toward the camera. SVGs don't honor CSS
   *  backface-visibility reliably, so a back-of-camera face must not paint. */
  camFacing: boolean;
  effOp: number;
  fillColor: string;
  fullLitFill: string;
  preblendEligible: boolean;
  /** The opaque colour this face paints when it bleeds a crease, or null when
   *  the pre-blend is ineligible or unrepresentable. Two faces may only bleed
   *  into each other when these are equal — overlap of two DIFFERENT opaque
   *  colours is not idempotent, it just paints one over the other. */
  preblendPaint: string | null;
}
