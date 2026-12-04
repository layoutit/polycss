/**
 * Per-plane shadow shading, pre-blend eligibility, and sRGB color blending
 * helpers shared by the single-pass shadow projector and the multi-light
 * merger.
 */
import { shadePolygon } from "../../atlas/paintDefaults";
import { parseHexColor } from "../../color/color";
import { normalFacesCamera, type CameraCullRotation } from "../../cull/cameraBackfaceCulling";
import type { Polygon, Vec3 } from "../../types";
import type { PlaneShading, ReceiverFacePlane } from "./types";

export const UNLIT_SHADING: PlaneShading = {
  lit: false, camFacing: false, effOp: 0, fillColor: "",
  fullLitFill: "", preblendEligible: false, preblendPaint: null,
};

/** Per-channel multiply factor `remaining / full` (both sRGB hex) as `rgb(...)`.
 *  Painting the base = `full` then this with `mix-blend-mode: multiply`
 *  reproduces `remaining`; overlapping factors multiply to the both-removed
 *  color. */
export function shadowMultiplyFactor(remaining: string, full: string): string {
  const a = parseHexColor(remaining)?.rgb ?? [0, 0, 0];
  const b = parseHexColor(full)?.rgb ?? [255, 255, 255];
  const f = (i: number): number => {
    const c = b[i] ?? 0;
    if (c <= 0) return 255;
    return Math.max(0, Math.min(255, Math.round((a[i]! / c) * 255)));
  };
  return `rgb(${f(0)},${f(1)},${f(2)})`;
}

/**
 * `blend(litFaceColor, shadowedColor, opacity)` in sRGB — the exact pixel an
 * SVG path of `fill` at `opacity` produces over a receiver painted `base`.
 *
 * Emitting THIS opaque is pixel-identical to the alpha version, edges
 * included: at antialiased coverage `c` the alpha version gives
 * `base·(1 − o·c) + fill·o·c`, and painting the pre-blend at coverage `c`
 * gives `base·(1 − c) + (base·(1 − o) + fill·o)·c` — the same expression.
 * What changes is OVERLAP: two overlapping opaque paints of one color are that
 * color, where two overlapping alpha paints darken twice. That idempotence is
 * what lets a face's clip bleed across a crease into its neighbour's SVG.
 *
 * Returns `null` when either color is not a plain hex (a translucent receiver
 * makes `shadePolygon` return `rgba(...)`, whose alpha the blend cannot
 * represent) — the caller then keeps the alpha form.
 */
export function blendShadowOverLitBase(base: string, fill: string, opacity: number): string | null {
  const b = parseHexColor(base);
  const f = parseHexColor(fill);
  if (!b || !f || b.alpha !== 1 || f.alpha !== 1) return null;
  const o = Math.max(0, Math.min(1, opacity));
  const mix = (i: number): number => {
    const bc = b.rgb[i] ?? 0;
    const fc = f.rgb[i] ?? 0;
    return Math.max(0, Math.min(255, Math.round(bc + (fc - bc) * o)));
  };
  return `rgb(${mix(0)},${mix(1)},${mix(2)})`;
}

/** A stored member polygon's own surface normal, in the same world-CSS frame
 *  and with the same fan accumulation the face plane was built with. The
 *  stored world list may have been reversed to make the (u, v) copy CCW, so
 *  the result is oriented onto the group normal's hemisphere — grouping
 *  already guarantees every member sits within `RECEIVER_NORMAL_TOL` of it,
 *  which makes that orientation unambiguous. Null for a degenerate member. */
function memberWorldNormal(ws: readonly Vec3[], groupN: Vec3): Vec3 | null {
  if (ws.length < 3) return null;
  const O = ws[0]!;
  let nx = 0, ny = 0, nz = 0;
  for (let k = 1; k + 1 < ws.length; k++) {
    const a = ws[k]!, b = ws[k + 1]!;
    const e1x = a[0] - O[0], e1y = a[1] - O[1], e1z = a[2] - O[2];
    const e2x = b[0] - O[0], e2y = b[1] - O[1], e2z = b[2] - O[2];
    nx += e2y * e1z - e2z * e1y;
    ny += e2z * e1x - e2x * e1z;
    nz += e2x * e1y - e2y * e1x;
  }
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-9) return null;
  const s = (nx * groupN[0] + ny * groupN[1] + nz * groupN[2]) >= 0 ? 1 / len : -1 / len;
  return [nx * s, ny * s, nz * s];
}

/**
 * True when EVERY member of a face group paints exactly `fullLitFill`.
 *
 * `fullLitFill` is one color per GROUP: member[0]'s base color shaded with the
 * group plane's normal (and, for point lights, the group hull centroid). The
 * renderer bakes each leaf from its OWN normal and centroid, and a group is
 * formed by plane + adjacency — not by material, and not by exact normal
 * (`RECEIVER_NORMAL_TOL` admits ~2.5°). So this reproduces the renderer's
 * per-leaf shading and compares, instead of assuming.
 *
 * The pre-blend replaces `leaf·(1−o) + fill·o` with `fullLit·(1−o) + fill·o`
 * painted opaque; the residual is `(leaf − fullLit)·(1−o)`. Requiring exact
 * equality makes it zero for every member, at every opacity — which is what
 * "pixel-identical" has to mean before a face's clip may bleed into a
 * neighbouring SVG.
 */
function groupMembersShareLitColor(
  group: ReceiverFacePlane,
  receiverPolygons: readonly Polygon[],
  fullLitFill: string,
  L: Vec3,
  dirIntensity: number,
  dirColor: string,
  ambColor: string,
  ambIntensity: number,
  allPointLights: ReadonlyArray<{ position: Vec3; color?: string; intensity?: number }> | undefined,
): boolean {
  if (fullLitFill === "") return false;
  const members = group.memberPolysWorld;
  if (!members || members.length === 0) return false;
  const hasPoints = !!allPointLights && allPointLights.length > 0;
  const litCache = new Map<string, string>();
  for (let mi = 0; mi < members.length; mi++) {
    const ws = members[mi]!;
    const color = receiverPolygons[group.memberPolyIndices[mi] ?? -1]?.color ?? "#cccccc";
    const nm = memberWorldNormal(ws, group.n);
    if (!nm) return false;
    const dot = Math.max(0, L[0] * nm[0] + L[1] * nm[1] + L[2] * nm[2]);
    const contribs: { color: string; scale: number }[] = [];
    if (hasPoints) {
      let cx = 0, cy = 0, cz = 0;
      for (const w of ws) { cx += w[0]; cy += w[1]; cz += w[2]; }
      const inv = 1 / ws.length;
      cx *= inv; cy *= inv; cz *= inv;
      for (const pl of allPointLights!) {
        const dx = pl.position[0] - cx, dy = pl.position[1] - cy, dz = pl.position[2] - cz;
        const len = Math.hypot(dx, dy, dz) || 1;
        const d = Math.max(0, (dx / len) * nm[0] + (dy / len) * nm[1] + (dz / len) * nm[2]);
        if (d <= 0) continue;
        contribs.push({ color: pl.color ?? "#ffffff", scale: (pl.intensity ?? 1) * d });
      }
    }
    const key = `${color}|${dot.toFixed(6)}|${contribs.map((c) => `${c.color}:${c.scale.toFixed(6)}`).join(",")}`;
    let lit = litCache.get(key);
    if (lit === undefined) {
      lit = shadePolygon(color, dirIntensity * dot, dirColor, ambColor, ambIntensity, contribs);
      litCache.set(key, lit);
    }
    if (lit !== fullLitFill) return false;
  }
  return true;
}

export interface PlaneShadingContext {
  dirAt: (p: Vec3) => Vec3;
  cameraOnlyRot: CameraCullRotation;
  Lx: number;
  Ly: number;
  Lz: number;
  isDirPass: boolean;
  isPoint: boolean;
  allPointLights: ReadonlyArray<{ position: Vec3; color?: string; intensity?: number }> | undefined;
  thisPointIndex: number | undefined;
  dirIntensity: number;
  dirColor: string;
  ambColor: string;
  ambIntensity: number;
  opacity: number;
  receiverHasTexture: boolean;
  receiverPolygons: readonly Polygon[];
  userShadowColor: string;
}

/**
 * Resolve per-plane shading facts up front (facing, opacity, shadow fill,
 * full-lit fill, and pre-blend eligibility) so crease-bleed decisions can
 * inspect neighbouring planes before clips are built.
 */
export function computePlaneShading(
  group: ReceiverFacePlane,
  ctx: PlaneShadingContext,
): PlaneShading {
  const {
    dirAt, cameraOnlyRot, Lx, Ly, Lz, isDirPass, isPoint,
    allPointLights, thisPointIndex, dirIntensity, dirColor,
    ambColor, ambIntensity, opacity, receiverHasTexture,
    receiverPolygons, userShadowColor,
  } = ctx;
  const { O, n, u, v, outlineUv } = group;
  // Back-facing receiver face → can't receive light → no shadow. For point
  // lights the representative direction is the to-source vector at the
  // face origin.
  const faceDir = dirAt(O);
  const Ldotn = faceDir[0] * n[0] + faceDir[1] * n[1] + faceDir[2] * n[2];
  if (Ldotn <= 1e-6) return UNLIT_SHADING;
  if (!normalFacesCamera(n, cameraOnlyRot)) return UNLIT_SHADING;

  // Per-face light scalars for the SHADED shadow color. `dirDot` is the
  // directional Lambert term (always vs the directional vector, not the
  // pass's faceDir). Point dots use the to-source direction from the face
  // CENTROID — matching the baked surface shading (per-polygon centroid), so
  // the shadow's full-lit base color equals the painted receiver and the SVG
  // leaves no visible base-color box. (Projection still uses per-vertex
  // radial directions; only the flat per-face color uses the centroid.)
  const dirDot = Math.max(0, Lx * n[0] + Ly * n[1] + Lz * n[2]);
  let cMeanU = 0, cMeanV = 0;
  for (const pt of outlineUv) { cMeanU += pt[0]; cMeanV += pt[1]; }
  const cInv = outlineUv.length > 0 ? 1 / outlineUv.length : 0;
  cMeanU *= cInv; cMeanV *= cInv;
  const cen: Vec3 = [
    O[0] + cMeanU * u[0] + cMeanV * v[0],
    O[1] + cMeanU * u[1] + cMeanV * v[1],
    O[2] + cMeanU * u[2] + cMeanV * v[2],
  ];
  const pointDots: number[] = [];
  let pointTotalScale = 0;
  if (allPointLights) {
    for (let k = 0; k < allPointLights.length; k++) {
      const pl = allPointLights[k]!;
      const dx = pl.position[0] - cen[0];
      const dy = pl.position[1] - cen[1];
      const dz = pl.position[2] - cen[2];
      const len = Math.hypot(dx, dy, dz) || 1;
      const dot = Math.max(0, (dx / len) * n[0] + (dy / len) * n[1] + (dz / len) * n[2]);
      pointDots[k] = dot;
      pointTotalScale += (pl.intensity ?? 1) * dot;
    }
  }

  // Intensity removed by THIS pass (the blocked light) and the scene total.
  const thisScale = isDirPass
    ? dirIntensity * dirDot
    : (allPointLights?.[thisPointIndex ?? -1]?.intensity ?? 1) * (pointDots[thisPointIndex ?? -1] ?? 0);
  const totalScale = dirIntensity * dirDot + pointTotalScale + Math.max(0, ambIntensity);

  // Per-group opacity for textured receivers. The shadow leaves the receiver
  // lit by everything EXCEPT this pass's light: shadow_linear =
  // lit_linear × remaining/total. A black overlay at sRGB opacity o gives
  // lit_srgb × (1 − o), so o = 1 − (remaining/total)^(1/2.4). For a lone
  // directional light remaining = ambient, matching the previous formula.
  let effOp = opacity;
  if (receiverHasTexture) {
    if (totalScale > 0) {
      const remainingRatio = Math.max(0, (totalScale - thisScale) / totalScale);
      effOp = opacity * (1 - Math.pow(remainingRatio, 1 / 2.4));
    } else {
      effOp = 0;
    }
  }

  // Per-face shadow tint. Each receiver face uses ITS OWN polygon color
  // (one material per coplanar group). The fill is the receiver lit by
  // every light EXCEPT this pass's blocked light — so a region shadowed
  // from one colored light still shows the others' color. A lone
  // directional light → remaining = ambient only (unchanged from before).
  const groupPolyIdx = group.memberPolyIndices[0] ?? 0;
  const groupColor = receiverPolygons[groupPolyIdx]?.color ?? "#cccccc";
  const remDirScale = isDirPass ? 0 : dirIntensity * dirDot;
  const remPointContribs: { color: string; scale: number }[] = [];
  if (allPointLights) {
    for (let k = 0; k < allPointLights.length; k++) {
      if (isPoint && k === thisPointIndex) continue;
      const dot = pointDots[k] ?? 0;
      if (dot <= 0) continue;
      const pl = allPointLights[k]!;
      remPointContribs.push({ color: pl.color ?? "#ffffff", scale: (pl.intensity ?? 1) * dot });
    }
  }
  const fillColor = receiverHasTexture
    ? userShadowColor
    : shadePolygon(groupColor, remDirScale, dirColor, ambColor, ambIntensity, remPointContribs);

  // Full-lit face color C (every light) for the multi-light merge — callers
  // multiply C by each pass's `fill/C` so overlapping shadows composite to
  // the both-blocked color. Empty for textured (per-pixel base).
  const fullPointContribs: { color: string; scale: number }[] = [];
  if (allPointLights) {
    for (let k = 0; k < allPointLights.length; k++) {
      const dot = pointDots[k] ?? 0;
      if (dot <= 0) continue;
      const pl = allPointLights[k]!;
      fullPointContribs.push({ color: pl.color ?? "#ffffff", scale: (pl.intensity ?? 1) * dot });
    }
  }
  const fullLitFill = receiverHasTexture
    ? ""
    : shadePolygon(groupColor, dirIntensity * dirDot, dirColor, ambColor, ambIntensity, fullPointContribs);

  // A face group is formed by plane + adjacency, never by material and never
  // by exact normal: `fullLitFill` uses member[0]'s color and the GROUP
  // plane's Lambert term, while each leaf is baked from its OWN normal (and,
  // under point lights, its own centroid). The opaque pre-blend is a pixel
  // identity only where those agree for every member, so that is checked
  // directly rather than assumed — and the pre-blend must additionally be
  // representable at all.
  const preblend = receiverHasTexture ? null : blendShadowOverLitBase(fullLitFill, fillColor, effOp);
  const preblendEligible = !receiverHasTexture
    && groupMembersShareLitColor(
      group, receiverPolygons, fullLitFill,
      [Lx, Ly, Lz], dirIntensity, dirColor, ambColor, ambIntensity, allPointLights,
    )
    && preblend !== null;
  return {
    lit: true,
    camFacing: true,
    effOp,
    fillColor,
    fullLitFill,
    preblendEligible,
    preblendPaint: preblendEligible ? preblend : null,
  };
}
