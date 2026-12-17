# PolyCSS Morph & domformat Boundaries

> Linked from [AGENTS.md](../../AGENTS.md). Read before changing `packages/morph` or `packages/domformat`.

### PolyCSS Morph boundary

`@layoutit/polycss-morph` is an imperative, framework-agnostic prepared-model
layer. It does not replace ordinary `Polygon[]` loading and it does not add
React or Vue wrappers.

- `@layoutit/polycss-morph/prepare` is the Node-only authoring boundary. It
  reads strict config plus glTF/GLB input and writes a deterministic,
  content-addressed package with `manifest.json` last. The generic preparer
  directly authors `static-prepared` and `morph-regions` with canonical solid
  CSS triangle leaves for base-color materials plus packed prepared alpha-atlas
  pages for browsers without the corner-shape triangle primitive. Every
  polygon owns a slice sized to its local-2D bounding rect and a precomputed
  transform relation; there is no shared canonical triangle mask. The pages
  are generated with Node built-ins, add no native image dependency, and are
  selected once at mount without runtime rasterization. Product adapters or
  dedicated tooling may author other validated image-backed, `joint-skin`, and
  `prepared-playback` packages.
- `@layoutit/polycss-morph` is the browser-safe boundary. It validates and loads
  prepared packages, mounts one retained PolyCSS graph, and exposes
  caller-driven runtimes for morphs, controls, springs, animation, skinning,
  and prepared playback.
- Sparse deformation supports retained solid triangles and affine solid quads.
  Browsers where PolyCSS enables projective quad compositing (Chromium, Firefox,
  Safari 26.4+, and WebKit with `corner-shape`) also accept planar projective
  solid quads. Quad updates recompute one CSS `matrix3d(...)` per dirty leaf;
  deformation rejects non-coplanar, non-convex, or compositor-unstable geometry,
  and the retained mount rejects projective quad matrices on legacy pre-26.4
  Safari without `corner-shape` before DOM writes.
- `createPolyMorphPreparedDomTarget` adopts a caller-owned retained graph as
  source-ordered model, shape, and leaf targets. It tracks requested values for
  sparse write deduplication, preserves element identity, invalidates writers
  when destroyed, and leaves DOM teardown to the caller.
- A mount uses PolyCSS's public solid-triangle support check and scales
  `--polycss-tri-size` + leaf matrices once at mount (96px in Firefox, 32/64/128px
  by DPR on `corner-shape` WebKit/Safari), while pre-`corner-shape` WebKit/Safari
  selects each leaf's prepared polygon-sized atlas slice. Image paint comes only from loader-verified bytes:
  mount creates object URLs once and revokes them at teardown, with no resource
  refetch or arbitrary prepared CSS injection. It creates topology and leaves
  once. Runtime samples may update only declared model, shape, or leaf state.
  They must preserve leaf identity, must not rebuild topology or redraw atlases,
  and must not own a scheduler. Prepared playback commits a sample only after
  the caller's retained apply succeeds. The caller owns input and timing.
- Morph does not copy renderer feature detection or maintain a fourth visual
  browser harness. Package certification exercises native and fallback retained
  DOM resolution; actual engine-specific triangle painting remains covered by
  the renderer-owned browser paths that define `isSolidTriangleSupported`.
- The four executable profiles are `static-prepared`, `morph-regions`,
  `joint-skin`, and `prepared-playback`.
- Product-specific source cadence, schemas, preparation provenance, mounting
  paths, product behavior, and oracle evidence stay in the consuming product.

### domformat boundary

`@layoutit/polycss-domformat` is the private, producer-neutral reference package
for the experimental `domformat@0` wire contract. It is not a serialization
alias for Morph packages and does not depend on Morph or renderer internals.

- Node exposes only `buildDom`, `readDom`, `readDomFile`, `validateDocument`,
  and `DomFormatError`; the CLI exposes only `encode`, `decode`, `inspect`, and
  `validate`; the browser subpath exposes only `readDomBrowser`,
  `readDomBrowserUrl`, and `mountDom`.
- Producers emit the closed writer manifest natively. Source parsing,
  preparation, lowering, and product adapters remain in producer packages.
- The only physical form is canonical `.json` plus digest-bound external
  sibling resource files. There is no `.dom` packet, gzip document transport,
  embedded payload, archive, or alternate packaging mode. One fixed typed
  state-page resource kind may use bounded gzip with exact encoded and decoded
  identities; this is not a generic binary/custom-codec facility.
- Mounting follows `validate → construct → bind → initialize → publish →
  destroy`, with rollback on partial failure and idempotent teardown. Eager
  CSS/images verify before construction; initial and fixed-interaction state
  pages verify before attachment; playback-initial, interaction-entry, and the
  current prepared-bank entry remain pinned beside deferred current/lookahead
  pages under an exact hard resident window. Inactive bank entries are not all
  retained. Sync
  nonresident seek fails without mutation and
  `seekAsync` cancels stale generations before exact publication.
- Runtime publication preserves sparse prepared tables and retained identity.
  Variant class/effect ownership is explicit, packed full atlas positions are
  typed signed-pixel dictionary entries, catch-up coalesces only touched
  targets, and class/transform/address writes complete before reveal.
- Root presentation profiles are bounded numeric width breakpoints or one
  landscape-first row followed by portrait width bands, with prepared
  contain/cover bounds and optional quarter-turns. Same-topology
  viewport profiles may override leaf transform/visibility, carry sparse
  profile-by-source-frame visibility, and evaluate the closed prepared
  viewport-affine coefficient form only on resize/profile change. Playback keeps a
  required baseline timeline and may select ordered bounded overrides by those
  root profile ids; all use the binding's bounded rate, exact rational interval,
  or prepared deadline schedule. Selection precedes initial
  publication. Only an animation schedule identity change restarts logical
  tick zero and the initial one-based source frame before viewport reveal;
  presentation-only band changes preserve the current deadline. Interaction state survives profile changes until
  animation re-entry restarts the selected schedule. The typed orbit
  operation exposes only finite clamped pitch/yaw/zoom and prepared cyclic
  address rows; pointer/wheel/inertia/camera-widget policy stays in the host.
- An optional finite prepared-bank table maps host-selected stable ids to
  canonical entry frames and schedules over the same retained topology. Sync
  selection requires residency; async selection verifies the complete
  cross-channel window before atomic publication. Random, shuffle, catalog,
  playlist, and fetch-choice policy stay in the host.
- META may bind multiple exact byte-identity artifacts. Separately inert,
  bounded claims never grant fetching, execution, trust, authenticity, or
  rights authority.
- The package is authored in strict TypeScript, built as code-split ESM plus
  declarations with tsup, `private`, and MIT-licensed. Workspace test/build
  commands include it; public version-bump and npm-publish automation must not.
  Public Node and browser signatures describe the closed document, resource,
  options, lifecycle, and controller contracts.
- Domformat's repository-side tests intentionally remain one certification
  suite under `test/` using `node:test`. In-process contract tests share the
  same corpora and helpers as the raw-ESM, CLI-subprocess, independent Python,
  and real-browser harnesses, with one package-level coverage gate. Tests
  execute the authored TypeScript through `tsx`; the release gate separately
  exercises the clean-installed compiled package. This is the package's
  explicit exception to sibling Vitest/co-location conventions, not an
  exception to strict typing, declarations, coverage, or the mandatory build
  gate.
- Install tarballs contain only package metadata, README, CLI, compiled runtime,
  and declarations. Specifications, independent readers/producers, fixtures, the
  alternate mount shell, scripts, and tests remain repository-side
  certification material. The alternate shell shares the single reference
  lifecycle, input adapter, and profile interpreters rather than copying them.
- The first concrete producer is website-owned:
  `website/scripts/generate-gallery-domformat.mjs` lowers all Gallery presets
  through shared Gallery preset/loader/presentation/animation behavior into
  canonical documents under
  `website/gallery-domformat-corpus/`. The generated 304-model corpus and its
  digest-bound CSS/image siblings are website assets, never package payload or
  runtime code. Its catalog pins the exact Chromium strategy environment and
  per-model strategy counts; the corpus does not claim browser-neutral leaf
  topology. Static documents are presentation-only; animated documents add
  one Gallery-selected preferred clip at 30 Hz. Adding this producer does not
  move source parsing or renderer internals into domformat.
