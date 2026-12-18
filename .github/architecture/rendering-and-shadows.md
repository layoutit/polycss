# PolyCSS Rendering, Shadows, Lighting & Meshing Reference

> Linked from [AGENTS.md](../../AGENTS.md). Read before changing — or proposing deletions/simplifications to — render strategies, cast/receiver shadows, lighting modes, meshing, or animation paths.

## Rendering model — the mental model

**One visible `Polygon` → one leaf DOM element.** Leaves use canonical CSS primitives where possible and move scale into `matrix3d`; clipped solids use fixed primitives because their paint geometry becomes unstable when collapsed to 1px. Atlas-backed textured polygons pack their local-2D bounding rect (`canvasW × canvasH`) into atlas pages; source-exact textured polygons may instead carry `textureImageSource` + `texturePresentation.backend="image"` and render as direct image leaves without atlas rasterisation. The HTML tag *is* the render strategy — the renderer picks one tag per polygon based on its shape and material.

### Voxel fast path & camera-facing culling

- **Raw MagicaVoxel `.vox` baked fast path:** `parseVox` still returns the polygon mesh for bounds, fallback rendering, and public handles, while preserving a `PolyVoxelSource` marker. Eligible vanilla, React, and Vue meshes render visible voxel quads as `<b>` leaves inside persistent signed-face wrappers (`t`, `b`, `fl`, `br`, `fr`, `bl`), with canonical `matrix3d(...)` transforms and projected tile4 scanline order inside each mounted face.
  - Camera-facing culling mounts/removes those ≤ 6 face wrappers instead of mutating thousands of brush children.
  - `.vox` normalization snaps to the nearest integer CSS cell size so direct voxel matrices use integer pixel coordinates without any scale wrapper; same-color shared voxel edges get a tiny matrix-space overscan to hide compositor seams without fattening exterior silhouettes.
  - Desktop-class documents use a canonical `1px` primitive; mobile-class documents (`pointer: coarse` or `hover: none`) use an `8px` primitive and divide the in-plane matrix scale by 8 to preserve identical CSS-space geometry while avoiding large GPU filtering gaps.
  - Brush colors receive baked Lambert shading from the scene lights. Callers may opt into lossy `.vox` palette merging and small local face-region cleanup before greedy meshing (Gallery and Builder route this through Mesh resolution: `Lossy` simplifies palettes while `Lossless` keeps colors exact).
  - Dynamic lighting, shadows, stable DOM animation, non-exact voxel geometry, and geometry replaced via `setPolygons` fall back to the polygon renderer.
- **General voxel-shaped culling exception:** Meshes with at most the six axis-aligned face normals (excluding helpers/auto-center-exempt meshes) automatically mount only camera-facing leaves and patch the mounted set when camera or mesh rotation crosses a visible-normal boundary. Non-voxel meshes keep the full leaf DOM mounted; broad camera-dependent DOM culling is not worth the mutation cost.

### Tag-as-strategy table

| Tag | Strategy | When chosen | Paint mechanism | Atlas memory |
|---|---|---|---|---|
| `<b>` | **Quads** | Axis-aligned rectangle, or untextured convex quad when the homography passes stability guards (Chromium, Firefox, Safari 26.4+, and WebKit with `corner-shape`) | `background: currentColor` on a fixed `64px` rectangle; affine and projective quads normalize their `matrix3d` to that primitive, with tiny solid bleed on projective quads to overlap antialias seams. Legacy pre-26.4 Safari without `corner-shape` skips projective quads as a safety fallback. | None |
| `<u>` | **Solid triangle / corner-shape solid** | Triangles (`corner-shape: bevel` primary everywhere; CSS border-trick fallback on non-WebKit); or untextured non-triangle polygons whose normalized outline is an exact rectangle with 1–4 beveled corners on browsers with CSS `corner-shape` | Both triangle paint modes size from `--polycss-tri-size` (default `32px`) so standalone snapshots and wrapped `<Poly>` elements stay portable across engines: `corner-shape: bevel` uses `32px` on Chromium and 3× WebKit (`devicePixelRatio >= 3`), `64px` on >1.25× Retina/mobile, and `128px` on 1× desktop WebKit/Safari (WebKit rasterizes `corner-shape` at `cssSize × DPR` before GPU scaling), falling back to the CSS border-color triangle trick (`32px`; Firefox uses `96px` to avoid large-perspective compositor banding). Exact corner-shape solids (`u.polycss-corner-shape-solid`) use `16px` on Chromium and `32px`/`64px`/`128px` across WebKit DPR tiers with inline per-corner radii + `corner-*-shape: bevel` and `background: currentColor`. Tiny solid bleed is folded into `matrix3d`. Pre-`corner-shape` WebKit/Safari falls through to `<s>` for border triangles because transformed CSS border triangles composite inconsistently on older builds. | None |
| `<i>` | **Border-shape clipped solid** | Untextured non-rect not caught by the exact corner-shape solid path, on browsers with CSS `border-shape` (Chromium + `pointer:fine` + `hover:hover`) | `border-color: currentColor` on a fixed `16px` border-shape primitive, clipped by `border-shape: polygon(...)`; polygon bbox scale and tiny solid bleed are folded into `matrix3d`. | None |
| `<s>` | **Texture slice / atlas fallback** | Atlas-backed textured polygons, direct `textureImageSource` polygons, or untextured non-rect on browsers without `border-shape` | Atlas leaves use a packed bitmap slice on an auto-budgeted primitive (`128px` for desktop-class `textureQuality="auto"`, `64px` for mobile-class `auto` and explicit numeric quality by default; `textureLeafSizing` can switch to `local` or `raster`). Direct image leaves use the caller's source URL and source rect directly, keep source lighting, and may use guarded affine or projective matrices for exact quad mapping. Atlas position/size, image position/size, filtering (`textureImageRendering`), readiness, projection, and source rect are emitted as PolyCSS-owned metadata. | Atlas: bounding-rect area; direct image: none |

Strategies are ordered cheapest → most expensive (`<b>` → `<u>` → `<i>` → `<s>`). The mesher's job is to maximise `<b>` / `<u>` / `<i>` and minimise `<s>` (see "Meshing implications" below).

### Strategy opt-out & unified seam bleed

- **Strategy disabling:** Callers opt out via `strategies: { disable: ["b" | "i" | "u"] }` on `RenderTextureAtlasOptions`. Disabled or unsupported strategies fall through (`b → i → s`, `u → i → s`, `i → s`). Disabling `"i"` also disables the exact corner-shape solid branch even though it emits `<u>`, because it belongs to the non-triangle clipped-solid family. `<s>` is the universal fallback and cannot be disabled.
- **Unified `seamBleed` option:** Solid seam bleed gives detected shared solid edges a per-edge overscan fitted to the polygon plan rather than inflating every side. Exposed as a scene option in all three renderers plus a React/Vue per-mesh prop (not a custom-element attribute). Semantics are owned by core (`resolveSeamBleedPx` / `seamBleedPrimitiveRatio` in `packages/core/src/atlas/constants.ts`):
  - `undefined` / `"auto"` / negative / non-finite → `1.5` px default (`DEFAULT_SEAM_BLEED`).
  - Finite number ≥ 0 → requested overscan in CSS px with no upper clamp (the per-edge geometric fit still bounds each edge).
  - Scales per-strategy primitive bleeds (`SOLID_TRIANGLE_BLEED`, `BORDER_SHAPE_BLEED`, `TEXTURE_TRIANGLE_BLEED`, and projective-quad guard bleed) by `clamp(px / 1.5, 0, 1)` — so `0` disables every bleed, sub-`1.5` values shrink primitives proportionally, and larger values keep primitives at full strength while seam overscan uses raw px.
- **Projective quad debug override:** All three renderers honor `window.__polycssProjectiveQuadGuards`, merged over the seam-scaled default.

---

## Cast & receiver shadows

Cast shadows are CPU-projected SVG overlays under `.polycss-shadows`, not render-strategy leaf tags. All three renderers share the single shadow orchestrator in `@layoutit/polycss/runtime` (`shadowOrchestrator.ts` / `receiverShadow.ts`) and core `computeMergedReceiverShadows`.

### Core shadow rules

- **No-receiver ground fallback:** Vanilla defaults to `groundShadowFallback: false` (Three.js parity — a caster with no receiver draws nothing). React/Vue pass `groundShadowFallback: true` to emit a compound ground-plane shadow SVG when a nonzero directional light exists and drop it as soon as any receiver mounts.
- **Every polygon casts:** Shadow casters are NOT filtered to the camera-rendered set (atlas plan); filtering left camera-dependent holes in imported-mesh shadows. Coincident/back-to-back duplicate faces are pre-dropped via `findOverlappingPolygonDuplicates` (`dedupByCaster`) for ground fallback; remaining overlapping projections merge into one compound path per caster under `fill-rule: nonzero` so they never alpha-stack.
- **Directional + point lights:** Directional lights project in parallel; each `pointLights` entry with `castShadow: true` casts an additional **radial** shadow (always projecting the caster silhouette, because individual back-faces leave the contact footprint unshadowed under radial divergence).
- **Shaded, per-face merged SVGs:** Shadows are shaded, not flat black — each light's shadow is filled with the receiver lit by every *other* light (the blocked light removed). All lights affecting a receiver face merge into **one SVG per face** (`computeMergedReceiverShadows`) because `preserve-3d` isolates separate SVGs and breaks `mix-blend-mode` across SVGs:
  - **Multi-light solid face:** paints base = full-lit color `C`, then each light as a `mix-blend-mode: multiply` layer with factor `remaining / C` so both-blocked overlaps evaluate to `C · ∏ factor` (ambient only). Face color uses the face centroid direction (matching baked shading).
  - **Single-light solid face:** normally paints one path filled with `remaining` at `shadow.opacity`; switches to the **opaque pre-blend** `blend(fullLitFill, remaining, shadow.opacity)` at alpha `1` *only* when that face actually bleeds a crease (see below). Paying the opaque form everywhere is not free: `shadow.lift` floats the SVG above its face, and at grazing angles that parallax hangs part of the card past the receiver silhouette where opaque paint deviates ~4× more from the backdrop than 25% alpha (measured: mean Δ 54 → 209 of 255 over ~580 off-surface px on a lit cube; `lift=0` removes 99%). Callers must read `MergedShadowFace.layers[].opacity` and never assume either value.
  - **Textured receivers:** no uniform multiply base; fall back to per-pass alpha layers that cumulatively darken.
- **No atlas redraw:** Moving a light or changing caster/receiver geometry re-emits shadow SVGs only (DOM/SVG work, never redraws texture atlases).

### Receiver-clip seam bleed (closing pale hairlines)

Two abutting antialiased SVG clip edges do not sum to 100% coverage, leaving pale hairlines where a shadow crosses a receiver edge. `prepareReceiverFacePlanes` records two edge sets per member, unioned by `computeReceiverShadowFaces` into one outward clip expansion of `SHADOW_CLIP_SEAM_BLEED` (`0.75` px):

- **`memberSharedEdges`:** neighbour is another member of the *same* coplanar group (subpaths live in one `nonzero` compound path, so always enabled).
- **`memberCreaseEdges`:** neighbour is a member of a *different*, non-coplanar group (dominant class on imported architecture).
  - Matched in **world space** on unsnapped `memberPolysWorld` (exact quantized endpoint hash, then `spatialEdgesShareLine` over a 3D spatial hash for unmatched edges). Lifting `(u, v)` back to 3D snaps ~0.3px non-planar quads to different points and pushed 272 castle creases past `RECEIVER_EDGE_PERP_EPS` (`0.25`).
  - Edges already in `memberSharedEdges` still record their crease neighbours so floor-meets-wall partitions satisfy reciprocity on both sides.
  - True mesh-boundary edges have no neighbour in either set and are never bled (shadows never push past silhouettes).
- **Eligibility & two-phase reciprocity:** Because overlapping fractional-alpha SVGs double-darken, crease bleed is gated on the **opaque pre-blend** being both available and exact:
  1. Solid receiver, exactly 1 light pass.
  2. Every group member paints exact `fullLitFill` when re-shaded from its own normal and centroid (`groupMembersShareLitColor` — groups admit ~2.5° spread via `RECEIVER_NORMAL_TOL`, where residual `(leaf − fullLitFill)·(1 − opacity)` reached 11/255; on castle this check costs 7 of 2,286 groups and 0 mounted faces).
  3. `blendShadowOverLitBase` returns opaque hex (`null` for translucent `rgba(...)` receivers).
  4. `qualifiesCrease` checks 4 neighbour conditions: neighbour faces the camera, emits a layer in this pass, has the exact same opaque pre-blend color, and bleeds back toward this face.
  - **Phase 1** computes all faces with crease bleed off (emission is crease-independent); **Phase 2** re-runs only planes with a qualifying neighbour, widening a local *copy* of the convex hull clip by `CLIP_OUTLINE_EXTRA` (`0.25` px, keeping stored `RECEIVER_OUTLINE_EXPAND = 0.5` untouched so multi-light/textured SVG geometry never shifts).
  - `memberPolysWorld`, `memberSharedEdges`, and `memberCreaseEdges` are optional on `ReceiverFacePlane` so hand-built planes degrade safely to no bleed / no pre-blend.

### Camera visibility boundary gate & memoization

- Receiver shadows depend on camera angle in two places (back-face culling and camera-facing crease bleed), so orbits re-emit only when crossing a receiver-face visibility boundary — gated by `receiverShadowCameraSignature` (one `normalFacesCamera` bit per light-reachable plane, packed 5 bits per base-32 digit prefixed with contributing plane count).
- Unlit planes are omitted via `ReceiverShadowSignatureLights` so horizon crossings of unlit walls never trigger re-emits. Mesh rotation is omitted because `plane.n` is already world-frame (transform changes rebuild planes before comparing keys).
- Measured on bench castle (self-shadow + floor, parametric def 48): 360° orbit in 1° steps re-emits 71 times (~once per 5° azimuth, median 0 ms, mean 2.2 ms; projection/merge is ~98% of each re-emit).
- All three renderers share per-caster memoization: cached world-space caster items, per-caster parametric overrides (at most `self`/`cross`), and a shared overlap-dedup cache.

### Exact caster paths (silhouette vs per-polygon)

- **Silhouette fast path (default for cross-mesh casters ≥ 40 polys):** projects clean closed silhouette loops when `silhouetteReliable` holds (every silhouette vertex has degree exactly 2).
- **Per-polygon union fallback:** used for non-manifold / T-junction / open-boundary casters (imported architecture) and **all** self-shadow passes. Casts double-sided (skips light backface cull) so single-sided interior walls don't leave holes; closed-mesh far backfaces sit below each lit receiver plane and get half-space clipped away.

### Parametric & pixel shadows (`shadow.parametric`, `shadow.style`, `shadow.definition`)

Opt-in lightweight proxy replacing per-poly/silhouette projection with rasterized coverage-contour loops:

- **Invariants:** flat casters (`isFlatCaster`) route to the exact path; convex casters (`isConvexCaster`) skip self-shadow; cross-mesh uses 1 flat proxy slid toward the light; self-shadow uses depth-stratified bands biased to their far-from-light edge.
- **Styles (`shadow.style`):**
  - `"vector"` (default): marching squares + Douglas–Peucker; nested holes (courtyards, arenas) emit opposite winding by depth so they subtract under `fill-rule: nonzero`.
  - `"pixel"`: greedy-meshes the coverage mask into axis-aligned rectangles for a blocky/voxel shadow; holes drop out naturally as empty cells.
- **Point lights:** each shadow-casting point light gets its own radial override built along `casterCentroid → lightPosition` (`overridePointSilhouettes`), never reusing the directional override.
- **Shared core builder:** `buildParametricCasterOverride` lives in `core` so vanilla, React, and Vue emit byte-identical loops.
- **Cost & smooth-interaction knobs:** Cross-mesh shadows follow moving lights at 60fps+; self-shadow is O(faces × bands × points) and irreducible by broad-phase AABB culling. Two knobs control interactive cost:
  - Per-mesh `shadowDefinition` (`PolyMeshTransform.shadowDefinition`, `<PolyMesh shadowDefinition>`, `shadow-definition`).
  - Progressive `shadow.dragDefinition` (**vanilla-only**, intentional asymmetry — React/Vue apps lower `shadow.definition` in state during drag): light-direction changes emit at `min(def, dragDefinition)` (castle ~100fps at 16 vs 36fps at 96), then a debounced pass refines at full `definition` once settled.
- **Animated shadows (`shadow.followAnimation`, all three renderers):** frozen by default during same-topology deforms; opting in throttles re-emits to an 80ms leading + trailing window (~12fps) so paused animations land on their final pose. Topology changes always re-emit.

The fps↔definition curve and per-phase breakdown can be profiled with `bench/perf-vanilla.html` and the `chrome-trace` skill.

---

## Lights & lighting modes

### Lights

The scene takes one `directionalLight`, one `ambientLight`, and zero or more `pointLights` (`PolyPointLight[]`).

- `directionalLight.direction` is the unit source vector from the surface toward the distant light.
- `pointLights` are **direction-only** (no distance falloff — flat per-face from centroid toward light, matching `THREE.PointLight(color, intensity, 0, 0)` for small faces/distant lights) and **baked-mode only** (ignored for both surface shading and shadows in dynamic mode because per-face direction varies with position).

### Lighting modes (`PolyTextureLightingMode = "baked" | "dynamic"`)

- **Baked:** Lambert (directional + each point light + ambient, linear-space `/ π` matching Three.js `MeshLambertMaterial`) is computed once on the CPU per polygon into inline `color` (`<b>`/`<i>`/`<u>`) or rasterised atlas pixels (`<s>`).
  - Direct image `<s>` leaves preserve source pixels (`texturePresentation.lighting="source"`); scene-lit direct images fall back to the atlas path.
  - **Intentional renderer asymmetry:** Vanilla defaults `bakedLightPolicy: "manual"`, freezing baked lit surfaces on `setOptions({ directionalLight })` until explicit `mesh.rebakeAtlas()` so high-frequency light drags stay fast (cast shadows still follow live, and `setOptions({ pointLights })` does re-render). React and Vue pass `bakedLightPolicy: "auto"` to auto-rebake on light prop changes. Do not "fix" this asymmetry without explicit approval.
- **Dynamic:** Scene root carries directional + ambient setup as `@property`-registered custom properties (`--plx/y/z`, `--plr/g/b`, `--pli`, `--par/g/b`, `--pai`). Leaves carry `--pnx/y/z` and `--psr/g/b` (or inherit hoisted `--plam` from `.polycss-bucket`). CSS `calc()` resolves linear-space Lambert at paint time — zero JS, no atlas redraw. Point lights are ignored; cast shadows are directional-only.

All solid and atlas-backed tags work in both modes. Direct image `<s>` leaves are source-lit only. The `.vox` direct-matrix fast path is baked-only (dynamic mode uses the polygon path). The full CSS coverage matrix lives in `packages/polycss/src/styles/styles.ts`.

---

## Meshing implications (what generators must respect)

- **Polygon count is the dominant cost.** Each polygon is one DOM node, one `matrix3d`, one paint. Halving polygon count is almost always worth a smarter mesher.
- **Lossy optimization favors low DOM render cost.** Default `"lossy"` `loadMesh` bakes uniform solid texture swatches, merges visually redundant baked swatch colors, tries endpoint-preserving static QEM triangle simplification (relaxed seam-key pass + strict source-vertex fallback, accepted only when final DOM leaf count beats baseline), and scores exact + approximate isolated triangle-pair merge candidates inside the boundary displacement budget (accepting aggressive variants only on material cost win with non-worsening seam/topology diagnostics).
  - **STL conservative exception:** STL parse results force `"lossless"` and skip ray-based interior culling because public CAD/STL corpora often have open/non-manifold shells where false-positive culling causes visible data loss.
  - Import uses read-only `seamOverlapSafetyDiagnostics` to gate aggressive lossy candidates without mutating seam geometry.
- **Fill ratio matters for atlas `<s>` leaves.** An atlas slice equals its local-2D bounding rect (`area / bboxArea`: axis-aligned rect = `1.0`, right-isosceles triangle = `0.5`, skinny triangle ≪ `0.5`).
- **Regular grids are not a constraint.** Any crack-free planar tiling without T-junctions is valid; break grids to fit larger axis-aligned rects.
- **Coplanarity is a hard requirement at render time.** Non-triangular polygons must have all vertices on one plane within epsilon, or the renderer opens seams. Snap-and-propagate shared vertices to a common plane within the cumulative per-vertex displacement budget.

---

## The "no JS in the render loop" principle

**JavaScript must not run per-frame to paint polygons when motion can be expressed as a scene, mesh, camera, or light update.** Once built and rasterised, the browser drives rendering via CSS (`matrix3d`, `@property` `calc()`, `background-blend-mode`, `corner-shape`, `border-shape`).

### The two closed exceptions

1. **Imported skeletal animation:** glTF/GLB skinning deforms each polygon independently. The vanilla stable-DOM path samples the active clip in JS via zero-allocation `Float64Array` frames (`updateStableTriangleFrame`), keeps leaves mounted, caches baked transform frames, and pins baked triangle colors while transforms animate (recomputing Lambert per deformed low-poly normal causes color pumping, so color refresh is internal opt-in only). On WebKit/Safari where triangles fall back to solid atlas `<s>` leaves, `updatePolygonsWithStableTopology` keeps atlas elements and blob URLs mounted, caches transform frames, and hides briefly degenerate triangles until the next valid frame. Do not add a user-facing "baseline vs optimized" toggle.
2. **Closed `domformat` reference mount:** May schedule validated prepared playback and interaction tables via deadline timers (`setTimeout` → single paint-aligned rAF, no continuous display polling), writing only declared sinks on retained targets (disabled by `animate: false`). Supports bounded catch-up (≤ 8 ticks + 1 suspension tick), single-step deadline reset, or animation-only collapsed elapsed reconstruction (effects/interaction simulate every admitted tick). Closed compositor timing may hand fixed-cadence cycles to viewer-owned WAAPI or linear CSS transitions, snapping synchronously on seek/catch-up/restart/pause/wrap.

| Where JS runs | Where JS does NOT run |
|---|---|
| Scene construction (`createPolyScene`, mesh ops, vertex snapping) | Per-frame polygon paint |
| OBJ/STL/glTF/GLB/VOX import, mesh optimisation, coplanar merging | Per-frame Lambert evaluation (dynamic mode is pure CSS) |
| Atlas planning + rasterisation (one-shot to `<canvas>`, then `toBlob`) | Per-frame atlas redraw (only on baked-mode light changes) |
| Control input handling (`PolyOrbitControls`, `PolyMapControls`, `PolyTransformControls`) | Per-frame transform recomputation of every polygon for camera/mesh motion |
| Camera math (matrix4 product → scene-root `transform` CSS var) | Per-polygon JS in any hot path |
| Hover/selection raycasting (only on pointer events, not per frame) | Continuous renderer re-rendering "ticks" |

If you find yourself wanting a `requestAnimationFrame` loop to update many renderer DOM nodes outside skeletal animation or the closed `domformat` prepared-runtime exception, stop. Find the CSS variable that should carry the change, and update that single variable on a single ancestor.
