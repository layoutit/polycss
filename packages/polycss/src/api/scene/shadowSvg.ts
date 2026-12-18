/**
 * Shadow SVG primitives — small helpers + a mutable state container for the
 * global ground-shadow SVG. Extracted from createPolyScene.ts so the bulk
 * shadow emit logic can be lifted out next.
 *
 * Why a class for ground state: the original code used three `let` bindings
 * (`groundShadowSvg`, `groundShadowVisible`, `currentGroundCssZ`) inside the
 * createPolyScene closure. Wrapping them in a class instance lets us pass a
 * single reference to extracted helpers that need to read AND write them.
 */
const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Anchor snapshot recorded when `emitGroundShadowFallback` emits a compound
 * path for a single caster with no receivers. Position-only `setTransform`
 * updates on that caster can compose the CSS delta via `svg.style.translate`
 * instead of reprojecting and rewriting the SVG `d` string.
 */
export interface GroundShadowTranslateAnchor {
  /** Sole active shadow caster for which the current ground SVG was emitted. */
  caster: unknown;
  /** World-space position `[x, y, z]` of `caster` at emit time. */
  position: [number, number, number];
  /** Polygon array reference at emit time. */
  polygons: readonly unknown[];
  /** `currentGroundCssZ` baked into `groundSvg.style.transform` at emit time. */
  groundCssZ: number;
}

/**
 * Mutable bag of ground-shadow SVG state. Created once per `createPolyScene`
 * call and passed into any helper that needs to read or mutate it. Equivalent
 * to the original `let` bindings, just hoisted into a referenceable object.
 */
export class ShadowSvgState {
  /** The shared ground-shadow SVG element. `null` until `ensureGroundShadow`
   *  creates it lazily on first emit. */
  groundSvg: SVGSVGElement | null = null;
  /** Tracks whether `groundSvg.style.display` is currently `block`. We toggle
   *  to `none` instead of removing+reinserting between frames so the
   *  compositor layer stays warm. */
  groundVisible = false;
  /** CSS-Z of the shadow ground plane. Set by recomputeShadowGround. In
   *  dynamic mode flows into `--shadow-ground-cssz` (drives `--shadow-proj`);
   *  in baked mode is read by `emitShadowLeaves` for the per-leaf inline
   *  projection matrix. `null` = no casting mesh yet, suppress emission. */
  currentGroundCssZ: number | null = null;
  /** Anchor for the single-caster ground-shadow CSS `translate` fast path. */
  groundTranslateAnchor: GroundShadowTranslateAnchor | null = null;
  /** Set when caster geometry mutates without a subsequent `recomputeShadowGround`
   *  so `emitGroundShadowFallback` does not anchor on a stale `currentGroundCssZ`. */
  groundCssZStale = false;
  /** Tracks whether an inline CSS `translate` property is currently set on
   *  `groundSvg` so static mounts never mutate `style.translate`. */
  groundHasTranslate = false;
  /** Single wrapper div that owns all shadow SVGs (ground + receiver-face).
   *  Lazily created on first emit. Mounted as the scene's first child so it
   *  composites under meshes; itself 0×0 so it takes no layout but its
   *  transform-style:preserve-3d lets the child SVGs still participate in
   *  the scene's 3D context via their own matrix3d. The point is purely DOM
   *  organization: groups every shadow SVG into one subtree (cleaner
   *  DevTools, single attach/detach for "hide all shadows", no scattered
   *  SVGs at scene root). */
  shadowRoot: HTMLDivElement | null = null;
}

/** Clear the single-caster ground-shadow translate anchor and remove any
 *  inline CSS `translate` property previously applied to `groundSvg`. */
export function clearGroundShadowTranslate(state: ShadowSvgState): void {
  state.groundTranslateAnchor = null;
  if (state.groundSvg && state.groundHasTranslate) {
    state.groundSvg.style.removeProperty("translate");
    state.groundHasTranslate = false;
  }
}

/** Apply (or clear when zero) the independent CSS `translate` offset on
 *  `groundSvg` without touching `svg.style.transform`. */
export function setGroundShadowTranslate(
  state: ShadowSvgState,
  dx: number,
  dy: number,
  dz: number,
): void {
  if (!state.groundSvg) return;
  if (dx === 0 && dy === 0 && dz === 0) {
    if (state.groundHasTranslate) {
      state.groundSvg.style.removeProperty("translate");
      state.groundHasTranslate = false;
    }
    return;
  }
  state.groundSvg.style.setProperty("translate", `${dx}px ${dy}px ${dz}px`);
  state.groundHasTranslate = true;
}

/** Lazily create + return the shared shadow-root wrapper inside `sceneEl`.
 *  Idempotent: same element returned across emits; reattaches if removed
 *  externally. */
export function ensureShadowRoot(
  state: ShadowSvgState,
  doc: Document,
  sceneEl: HTMLElement,
): HTMLDivElement {
  let root = state.shadowRoot;
  if (!root) {
    root = doc.createElement("div");
    root.setAttribute("class", "polycss-shadows");
    root.style.position = "absolute";
    root.style.top = "0";
    root.style.left = "0";
    root.style.width = "0";
    root.style.height = "0";
    root.style.transformStyle = "preserve-3d";
    root.style.pointerEvents = "none";
    state.shadowRoot = root;
  }
  if (root.parentNode !== sceneEl) {
    const first = sceneEl.firstChild;
    if (first) sceneEl.insertBefore(root, first);
    else sceneEl.appendChild(root);
  }
  return root;
}

/** Remove the ground-shadow SVG from the DOM and reset the state bag.
 *  Idempotent. */
export function disposeGroundShadow(state: ShadowSvgState): void {
  if (state.groundSvg?.parentNode) state.groundSvg.parentNode.removeChild(state.groundSvg);
  state.groundSvg = null;
  state.groundVisible = false;
  state.groundTranslateAnchor = null;
  state.groundHasTranslate = false;
}

/** Remove the shared `.polycss-shadows` wrapper from the DOM. Idempotent. */
export function disposeShadowRoot(state: ShadowSvgState): void {
  if (state.shadowRoot?.parentNode) state.shadowRoot.parentNode.removeChild(state.shadowRoot);
  state.shadowRoot = null;
}

/** Hide the ground-shadow SVG by toggling `display: none` (keeps it in the
 *  DOM so the layer stays warm). Idempotent. */
export function hideGroundShadow(state: ShadowSvgState): void {
  clearGroundShadowTranslate(state);
  if (state.groundSvg && state.groundVisible) {
    state.groundSvg.style.display = "none";
    state.groundVisible = false;
  }
}

/**
 * Lazily create the ground-shadow SVG inside `sceneEl` (insert as first child
 * so it composites under everything else) and toggle it visible. Reuses the
 * existing element across emits.
 */
export function ensureGroundShadow(
  state: ShadowSvgState,
  doc: Document,
  sceneEl: HTMLElement,
  debugAttrs = false,
): { svg: SVGSVGElement } {
  const root = ensureShadowRoot(state, doc, sceneEl);
  let svg = state.groundSvg;
  if (!svg) {
    svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "polycss-shadow polycss-shadow-svg");
    if (debugAttrs) {
      svg.setAttribute("data-poly-shadow-type", "ground");
      svg.setAttribute("data-poly-shadow-receiver", "ground");
    }
    svg.style.position = "absolute";
    svg.style.top = "0";
    svg.style.left = "0";
    svg.style.display = "block";
    svg.style.overflow = "hidden";
    svg.style.transformOrigin = "0 0";
    svg.style.pointerEvents = "none";
    svg.style.willChange = "transform";
    state.groundSvg = svg;
    root.appendChild(svg);
  } else if (svg.parentNode !== root) {
    root.appendChild(svg);
  }
  if (!state.groundVisible) {
    svg.style.display = "block";
    state.groundVisible = true;
  }
  return { svg };
}

/**
 * Ensure an SVG has exactly `count` child `<path>` elements (creates or
 * removes as needed). Returns the current ordered list. Used by both ground
 * and receiver-face shadow emitters to keep one path per contributing caster
 * — letting each path carry a `data-poly-shadow-caster` attribute that
 * mirrors the caster mesh's `data-poly-mesh-id` / `data-poly-mesh-index` for
 * DevTools cross-ref.
 *
 * `withStroke` enables the same-color stroke the ground emitter uses to
 * anti-alias the silhouette edge — receiver-face emitters MUST omit it,
 * otherwise per-polygon clip remnants (degenerate slivers, hairline
 * triangles) render as visible outlines.
 */
export function syncShadowPaths(
  svg: SVGSVGElement,
  doc: Document,
  count: number,
  withStroke: boolean,
): SVGPathElement[] {
  const out: SVGPathElement[] = [];
  let existing = svg.firstChild as SVGPathElement | null;
  for (let i = 0; i < count; i++) {
    let path = existing as SVGPathElement | null;
    if (path && path.tagName === "path") {
      existing = path.nextSibling as SVGPathElement | null;
    } else {
      path = doc.createElementNS(SVG_NS, "path");
      path.setAttribute("fill-rule", "nonzero");
      if (withStroke) {
        // 3 px stroke (= 1.5 px outside the path) to cover:
        //  - float-precision sub-pixel gaps from SH-clipping
        //  - configurable seam-bleed leaves overscanning into shadow zone
        //  - residual CSS-compositor sub-pixel overlap that survives even
        //    seamBleed:0 (each leaf is a separate matrix3d layer, browser
        //    rasterises each independently with its own rounding direction
        //    → adjacent edges can round different ways producing 1 px of
        //    lit-color leak into a neighbour's shadow surface; no per-
        //    polygon seamBleed setting can fully prevent this)
        // Reads as soft penumbra at shadow boundaries, similar to
        // Three.js's PCF shadow falloff.
        path.setAttribute("stroke-width", "0.5");
        path.setAttribute("stroke-linejoin", "round");
      }
      svg.insertBefore(path, existing);
    }
    out.push(path);
  }
  while (existing) {
    const next = existing.nextSibling as SVGPathElement | null;
    svg.removeChild(existing);
    existing = next;
  }
  return out;
}
