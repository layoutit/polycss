/**
 * Multi-light per-face shadow merge: aggregates every light pass for one
 * receiver into one SVG descriptor per face (single-pass remaining-light or
 * opaque crease-bled pre-blend, or multi-light solid base + multiply layers).
 */
import type { Vec3 } from "../../types";
import { blendShadowOverLitBase, shadowMultiplyFactor } from "./shading";
import type {
  ComputeReceiverShadowFacesInput,
  MergedReceiverShadowInput,
  MergedShadowFace,
  MergedShadowLayer,
  ReceiverFacePlane,
  ReceiverShadowFaceSpec,
} from "./types";

/** Build an `M…L…Z` path from face-(u,v) polygons offset to (minU, minV). */
function polysToPathD(
  polys: ReadonlyArray<ReadonlyArray<readonly [number, number]>>,
  minU: number,
  minV: number,
): string {
  let d = "";
  for (const poly of polys) {
    if (poly.length < 3) continue;
    d += `M${(poly[0]![0] - minU).toFixed(1)},${(poly[0]![1] - minV).toFixed(1)}`;
    for (let j = 1; j < poly.length; j++) {
      d += `L${(poly[j]![0] - minU).toFixed(1)},${(poly[j]![1] - minV).toFixed(1)}`;
    }
    d += "Z";
  }
  return d;
}

/**
 * Run every light pass for one receiver via `computeFaces` and merge each
 * face's passes into a single SVG descriptor.
 */
export function mergeReceiverShadowPasses<T = unknown>(
  input: MergedReceiverShadowInput<T>,
  computeFaces: (passInput: ComputeReceiverShadowFacesInput<T>) => ReceiverShadowFaceSpec<T>[],
): MergedShadowFace[] {
  const {
    receiverPlanes, receiverPolygons, receiverHasTexture, casters,
    lightDir, runDirectional, pointPasses, allPointLights,
    cameraRot, ambientLight, directionalLight, shadow,
  } = input;
  const shadowOpacity = shadow?.opacity ?? 0.25;

  const planeByFace = new Map<number, ReceiverFacePlane>();
  for (const pl of receiverPlanes) planeByFace.set(pl.faceIndex, pl);

  type Layer = { polys: Array<Array<[number, number]>>; fill: string; opacity: number };
  type FaceAgg = {
    memberPolyIndices: number[];
    base: string;
    solid: boolean;
    preblendEligible: boolean;
    creaseBled: boolean;
    layers: Layer[];
  };
  const perFace = new Map<number, FaceAgg>();

  // Crease bleed is only safe where the opaque pre-blend applies, and the
  // pre-blend only applies to a SINGLE-pass solid face. With more than one
  // light pass a face may aggregate two layers and take the base + multiply
  // path, whose layers do NOT compose across separate SVGs and are not
  // idempotent — so multi-light receivers keep today's geometry and behavior
  // exactly. Gating on the pass count (rather than per-face layer count) is
  // required because the clips are built during the passes, before the
  // per-face layer count is known.
  const creaseBleed = !receiverHasTexture && (runDirectional ? 1 : 0) + pointPasses.length === 1;

  const runPass = (lightPos: Vec3 | undefined, thisPointIndex: number | undefined): void => {
    const specs = computeFaces({
      receiverPlanes, receiverPolygons, receiverHasTexture, casters,
      lightDir, lightPos, allPointLights, thisPointIndex,
      cameraRot, ambientLight, directionalLight, shadow, creaseBleed,
    });
    for (const spec of specs) {
      if (spec.facePolysUv.length === 0) continue;
      const solid = spec.fullLitFill !== "";
      let agg = perFace.get(spec.faceIndex);
      if (!agg) {
        agg = {
          memberPolyIndices: spec.memberPolyIndices,
          base: spec.fullLitFill,
          solid,
          preblendEligible: spec.preblendEligible,
          creaseBled: false,
          layers: [],
        };
        perFace.set(spec.faceIndex, agg);
      }
      if (spec.creaseBled) agg.creaseBled = true;
      agg.layers.push({ polys: spec.facePolysUv, fill: spec.fill, opacity: spec.opacity });
    }
  };
  if (runDirectional) runPass(undefined, undefined);
  for (const p of pointPasses) runPass(p.lightPos, p.index);

  const out: MergedShadowFace[] = [];
  for (const [faceIndex, agg] of perFace) {
    const plane = planeByFace.get(faceIndex);
    if (!plane || agg.layers.length === 0) continue;
    let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
    for (const layer of agg.layers) for (const poly of layer.polys) for (const pt of poly) {
      if (pt[0] < minU) minU = pt[0];
      if (pt[0] > maxU) maxU = pt[0];
      if (pt[1] < minV) minV = pt[1];
      if (pt[1] > maxV) maxV = pt[1];
    }
    if (!Number.isFinite(minU)) continue;
    minU = Math.floor(minU - 1); minV = Math.floor(minV - 1);
    maxU = Math.ceil(maxU + 1); maxV = Math.ceil(maxV + 1);
    const width = maxU - minU, height = maxV - minV;
    if (!(width > 0) || !(height > 0)) continue;

    const { O, u, v, n, lift } = plane;
    const tx = O[0] + minU * u[0] + minV * v[0] + lift * n[0];
    const ty = O[1] + minU * u[1] + minV * v[1] + lift * n[1];
    const tz = O[2] + minU * u[2] + minV * v[2] + lift * n[2];
    const m = [u[0], u[1], u[2], 0, v[0], v[1], v[2], 0, n[0], n[1], n[2], 0, tx, ty, tz, 1];
    const matrixCss = `matrix3d(${m.map((x) => x.toFixed(4)).join(",")})`;

    // Merge (base + multiply) only when a SOLID face has ≥2 lights; otherwise
    // one path per pass at its own alpha (single light, or textured).
    const merged = agg.solid && agg.layers.length > 1;
    let baseFill: string | null = null;
    let baseD: string | null = null;
    const layers: MergedShadowLayer[] = [];
    if (merged) {
      baseFill = agg.base;
      baseD = "";
      for (const layer of agg.layers) baseD += polysToPathD(layer.polys, minU, minV);
      for (const layer of agg.layers) {
        layers.push({
          d: polysToPathD(layer.polys, minU, minV),
          fill: shadowMultiplyFactor(layer.fill, agg.base),
          multiply: true,
          opacity: 1,
        });
      }
    } else {
      // Single-pass SOLID face whose clip actually bled across a crease: emit
      // the pre-blended color opaque so the overlap with the neighbouring
      // face's SVG is idempotent (see blendShadowOverLitBase). Every other
      // face keeps the shadow color at its own alpha — the opaque form is
      // pixel-identical ON the surface but far more visible OFF it, where
      // `shadow.lift` parallax hangs the card past the silhouette at grazing
      // angles (measured ~4× the deviation from backdrop at opacity 0.25), so
      // it is paid only where it buys the seam fix. Textured receivers have a
      // per-pixel base — no lit color to blend against — and never pre-blend.
      for (const layer of agg.layers) {
        const preblend = agg.solid && agg.preblendEligible && agg.creaseBled && agg.layers.length === 1
          ? blendShadowOverLitBase(agg.base, layer.fill, layer.opacity)
          : null;
        layers.push({
          d: polysToPathD(layer.polys, minU, minV),
          fill: preblend ?? layer.fill,
          multiply: false,
          opacity: preblend ? 1 : layer.opacity,
        });
      }
    }
    out.push({
      faceIndex,
      memberPolyIndices: agg.memberPolyIndices,
      matrixCss,
      width,
      height,
      svgOpacity: merged ? shadowOpacity : 1,
      baseFill,
      baseD,
      layers,
    });
  }
  return out;
}
