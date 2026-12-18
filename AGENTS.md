# PolyCSS — agent guide

This file is the single source of truth for AI coding agents (Claude Code, Cursor, etc.). `CLAUDE.md` is a symlink to this file — **always edit `AGENTS.md`, never `CLAUDE.md`**. Keep this file under 20 KB (enforced by `.github/scripts/check-agents-doc.test.mjs`) so agent rule loaders never truncate operational rules; deep subsystem references live in `.github/architecture/*.md`. **Start with [.github/architecture/repo-map.md](.github/architecture/repo-map.md)** (auto-generated via `pnpm map`, enforced by `pnpm check:map`) for package exports, shared workspace aliases (`packages/workspace-aliases.mjs`), import hubs, core pipelines, mutable runtime state invariants, and the verification gate coverage matrix.

## What this repo is

PolyCSS is a CSS-based polygon mesh rendering engine. It paints 3D meshes by emitting one DOM element per polygon, transforming it with `matrix3d`, and letting the browser composite the result. No WebGL, no canvas-per-frame. Rasterisation happens once into a texture atlas; everything after that is pure DOM + CSS.

Monorepo layout (pnpm workspaces):

| Package | npm name | Role |
|---|---|---|
| `packages/core` | `@layoutit/polycss-core` | Pure math: Vec3, Polygon, scene, camera, mesh ops, atlas planning. Zero browser globals (`lib: ES2020` only). |
| `packages/polycss` | `@layoutit/polycss` | Single DOM/CSS renderer (`createPolyScene`, atlas, voxels, shadows, styles, controls) + custom elements (`<poly-scene>`, etc.) + side-effect-free `@layoutit/polycss/runtime` public subpath and `@layoutit/polycss/internal` adapter-plumbing subpath. Depends on `core` only. |
| `packages/react` | `@layoutit/polycss-react` | Thin Adopt-DOM React components + hooks over `@layoutit/polycss/runtime` and `@layoutit/polycss/internal`. Depends on `core` and `@layoutit/polycss`. |
| `packages/vue` | `@layoutit/polycss-vue` | Vue 3 mirror of React over `@layoutit/polycss/runtime` and `@layoutit/polycss/internal`. Depends on `core` and `@layoutit/polycss`. |
| `packages/fonts` | `@layoutit/polycss-fonts` | Fonts + text → extruded 3D `Polygon[]`. Framework-agnostic. Depends on `core` + `earcut`. |
| `packages/morph` | `@layoutit/polycss-morph` | Framework-agnostic prepared-model contracts, Node preparation (`./prepare`), browser loading, retained DOM mounting, sparse deformation, skinning, and playback. No React/Vue mirrors. |
| `packages/domformat` | `@layoutit/polycss-domformat` | Private strict-TypeScript `domformat@0` writer, reader, validator, CLI, and browser mount. Producer-neutral wire contract. Not published. |
| `packages/skills` | `@layoutit/polycss-skills` | Zero-dependency `npx` installer for the PolyCSS agent skill (`skill/SKILL.md` + `skill/docs/*.md`). |
| `website` | `@layoutit/polycss-website` | Astro + Starlight docs site. Not published. |
| `examples/{html,vanilla,react,vue}` | private | Per-framework Vite apps demonstrating minimal usage. Built in CI. Not published. |

Public API is **mirrored** across React and Vue. Explicit `*/three` subpaths (`@layoutit/polycss-core/three`, `@layoutit/polycss/three`, `@layoutit/polycss-react/three`, `@layoutit/polycss-vue/three`) provide Three-compatible Y-up adapters (`[x, -z, y]` axis map, radians, `mountPolyThreeScene` defaults `textureLighting` to `"baked"`).

## Rendering model & core invariants

**Before editing — or proposing deletions/simplifications to — render strategies, lighting, meshing, cast/receiver shadows, or animation paths, read [.github/architecture/rendering-and-shadows.md](.github/architecture/rendering-and-shadows.md) and the implementation.**

- **One visible `Polygon` → one leaf DOM element.** Tag = render strategy, cheapest → most expensive:
  - `<b>` — Quads (axis-aligned rects; guarded projective quads on Chromium, Firefox, and Safari 26.4+/WebKit with `corner-shape`; `.vox` direct fast path inside `.polycss-voxel-face` wrappers). Zero atlas memory.
  - `<u>` — Solid triangles (`corner-shape: bevel` primary — sized via `--polycss-tri-size`: `32px` on Chromium and 3× WebKit, `64px` on >1.25× Retina/mobile and `128px` on 1× desktop WebKit/Safari; CSS border-trick fallback on non-WebKit, `96px` on Firefox) and exact `corner-shape` beveled solids (`16px` on Chromium, `32px` on 3× WebKit, `64px` on >1.25× Retina/mobile and `128px` on 1× desktop WebKit/Safari). Zero atlas memory.
  - `<i>` — Border-shape clipped solids (Chromium + `pointer:fine` + `hover:hover`). Zero atlas memory.
  - `<s>` — Atlas texture slices, direct `textureImageSource` image leaves, and universal fallback (cannot be disabled).
- **No JS in the render loop.** Never run `requestAnimationFrame` to paint or update per-polygon DOM nodes when a scene/mesh/camera/light CSS variable can carry the change. The only exceptions are imported glTF/GLB skeletal skinning and the closed `domformat` prepared-runtime scheduler.
- **Lighting modes:** `"baked"` computes Lambert (directional + point lights + ambient) once on CPU (vanilla defaults to `bakedLightPolicy: "manual"`, freezing lit surface on `directionalLight` change until `rebakeAtlas()`; React/Vue pass `bakedLightPolicy: "auto"` to auto-rebake). `"dynamic"` evaluates directional + ambient Lambert in CSS `calc()` using scene/leaf custom properties; point lights are baked-only.
- **Cast shadows** are CPU-projected SVG overlays (`computeMergedReceiverShadows` in core), not strategy leaf tags. Vanilla defaults to `groundShadowFallback: false` (no shadow without a receiver); React/Vue pass `groundShadowFallback: true` to emit a compound ground-plane shadow when no receiver exists.
- **Voxel meshes** (≤ 6 axis-aligned face normals) are the only exception to "all polygons stay mounted" (camera-facing face culling).

## Package & subsystem boundaries

- **Morph & `domformat`:** Before editing `packages/morph` or `packages/domformat`, read [.github/architecture/morph-and-domformat.md](.github/architecture/morph-and-domformat.md). `domformat` is private, producer-neutral, and excluded from `bump-versions.mjs` and npm publish.
- **Naming & Three.js parity:** Brand text is **PolyCSS** (`polycss` only for identifiers/paths). `Poly` prefix marks user-facing APIs (`usePoly*`, `Poly*`, `<poly-*>`); core domain math/ops stay unprefixed. Leaf tags (`<b>`, `<i>`, `<s>`, `<u>`) are internal. See [.github/architecture/cross-package-and-mirrors.md](.github/architecture/cross-package-and-mirrors.md).
- **Package READMEs & agent skill:** Edit `<!-- polycss:shared:* -->` blocks only in root `README.md` (`pnpm sync:readmes`); edit agent skill docs only in `packages/skills/skill/` (`pnpm sync:skill`). See [.github/architecture/docs-and-skill-eval.md](.github/architecture/docs-and-skill-eval.md).

## Cross-package discipline & automated guards

**For full `check-boundaries.mjs` and `check-mirrors.mjs` mechanics, read [.github/architecture/cross-package-and-mirrors.md](.github/architecture/cross-package-and-mirrors.md).**

- **Single DOM renderer:** `@layoutit/polycss/runtime` owns the single atlas pipeline, feature detection, direct voxel renderer, shadow orchestrator, base stylesheet (`styles.ts`), and camera/control engines. React and Vue are thin Adopt-DOM bindings (`createPolyScene(..., { elements, wrapper })`) with zero duplicated renderer glue.
- React and Vue are mirror images: any public API or adapter fix in one must land in the other (and vanilla/core when applicable) in the same PR.
- Automated guards enforced in CI, `pnpm check:guards`, and `pnpm verify`:
  - `pnpm check:boundaries` — lexical import + manifest dependency enforcement (`DEEP_IMPORT_ALLOWLIST` is empty).
  - `pnpm check:mirrors --require-base` — identical react↔vue files, 12 mirror sets covering all of `packages/{react,vue}/src`, per-pair & cross-lane-group diff parity against base ref, and fail-closed tamper-evident waivers (`.github/mirror-waivers.json`). Note: touch parity ≠ semantic parity.
  - `pnpm check:exports` — React↔Vue root and `./three` barrel value/type export parity (block, direct, and namespace exports; fails closed on bare `export *`).
  - `pnpm check:ir` — zero-browser cross-renderer DOM/CSS IR conformance across compiled `polycss`, `react`, and `vue` `dist/index.js` in `happy-dom` (real lighting/normal/albedo vars, baked paint, transforms, shadows, and `*/three`).
  - `pnpm check:packs` — read-only parallel `pnpm pack` verification for all 7 publishable packages (all declared entries + `typesVersions` + `README.md`, zero `workspace:` leaks, zero test files, plus zero-network `morph` registry-dependency export compatibility against the published `core` version).
  - `pnpm check:readmes` and `pnpm check:skill` — shared README blocks and website skill sync.

## Backward compatibility & iterating on the system

- **No BC shims.** Clean breaks only. No re-export aliases for renamed symbols, no `@deprecated` wrappers.
- **Architectural changes require user approval.** Dropping a strategy, adding a lighting mode, renaming a public convention, or relaxing the no-JS-in-render-loop rule — propose, don't decide.
- **Same-PR sync.** Update `AGENTS.md` (or the relevant `.github/architecture/*.md`) in the same PR when contracts change; prune obsolete prose rather than appending.

## Commits & PRs

- Conventional commits format, single-line subject. No body unless genuinely useful.
- **NO `Co-Authored-By: Claude` trailer** and **NO "Generated with Claude Code" footer** anywhere.
- Never `--amend` commits — create new follow-up commits only.
- Do not use a `codex/` branch prefix.
- **Never push without explicit user approval** in the current conversation. Commit locally and stop for review unless explicitly asked to push.
- `main` is protected; all work lands via PR.

## Tests, visual gates & build

- **One-command local preflight:** `pnpm verify` runs `check:guards`, `test`, `test:website`, `build:packages`, `typecheck`, `typecheck:website`, `typecheck:examples`, `check:ir`, `check:packs`, `bench:build`, and `examples/*` builds. `pnpm test:coverage` enforces coverage thresholds across all 8 workspace packages.
- **`pnpm test && pnpm build` is mandatory** before opening a PR (Vitest does not catch `tsup`/DTS declaration errors). Never delete or weaken tests to pass a refactor.
- **Renderer changes require fail-closed `pixelmatch` static + 360° video triptych gates** via `bench/visual-gate.mjs` (`pixelmatch` + `pngjs` in Node):
  - `pnpm bench:gate:parity` — HEAD internal equivalence (4-way renderer parity across vanilla/html/react/vue, strategy parity vs `all-s`, dynamic vs baked, shadows, translucent faces, plus fail-closed `renderStats` tag-shift checks) with zero static PNG baselines.
  - `pnpm bench:gate:strict -- --base-ref <ref>` and `pnpm bench:gate:video -- --base-ref <ref>` — harness-decoupled base-vs-candidate pixelmatch gates (`threshold: 0, includeAA: true`, 0 mismatched px, plus `pageerror` and `renderStats` tag-shift checks on Chromium/Firefox).
  - `pnpm bench:gate:ci -- --base-ref <ref>` (or `--mode strict,parity`) — runs both suites in a single browser session with a shared per-engine static capture cache and emits `report.html` alongside `report.json`.
  - `--mode oracle` / `--mode video-oracle` — base-anchored `mode=baked` comparison (`threshold: 0.05, includeAA: false`, zero regressions and absolute cap; pass `--oracle-from-cand` only when the PR itself fixes baked lighting).
  - `--browsers chromium,firefox,webkit` — adds headless WebKit via Playwright `recordVideo` + compositor flush (`threshold: 0.1, includeAA: false`, max 10 px). Never bump `playwright` (`1.58.2` is pinned for macOS Gallery `domformat` certification).
  - `pnpm bench:gate:perf -- --base-ref <ref>` — fail-closed A/B perf gate (`bench/perf-gate.mjs`): enforces active motion, 0 per-frame descendant DOM mutations, exact leaf counts, no non-bucket DOM/style/`<s>`/layout regressions, and paired p50/p95/JS-per-frame/bimodal budgets on Chromium.
  - `pnpm bench:gate:lifecycle` — fail-closed Node SSR + Chromium lifecycle gate (`bench/lifecycle-gate.mjs`): verifies pure Node SSR (zero DOM globals), React `<StrictMode>` remounts and textured `<Poly>` blob URLs, `setOptions` / 3× rebake / `undefined` clears, real `.vox` class updates, stable-topology overrides, dynamic shadow emits, Vue async `src` single-mount, and controls interaction.
  - Shared browser and `ffmpeg` discovery lives in `bench/browser-discovery.mjs`. Gate fail-closed invariants are unit-tested in `bench/{visual,perf,lifecycle}-gate.test.mjs` (`pnpm test:scripts`).
- **CI (`.github/workflows/ci.yml`)** runs `test-and-build` (`check:guards`, unified `test:coverage`, `build:packages`, `typecheck`, `check:packs`, `check:ir`, `test:website`, website/bench/examples typecheck & builds), path-filtered PR `visual-gate` (Chromium + Firefox), `perf-gate` (paired A/B on Chromium), `lifecycle-gate` (Node SSR + Chromium), and `certify-domformat-browser` / `certify-gallery-domformat-corpus` (path-filtered on PRs, unconditional on `push: main`). `.github/workflows/publish-packages.yml` runs `check:guards`, `test`, `build:packages`, `typecheck`, `check:ir`, `check:packs`, and `morph test:package` before publishing.
- **Pre-push & dead-code hygiene:** Check `.github/workflows/ci.yml` path filters before editing peripheral packages (`packages/domformat` triggers the 45-minute `certify-domformat-browser` job; `packages/morph` is tested against npm-published `@layoutit/polycss-core` by `test:package:registry`). Always grep the entire repo including `.agents/` (e.g., `.agents/skills/chrome-trace/scripts/`) and `website/` (including DOM tag selectors like `:scope > u, :scope > s` in `VanillaScene/stableAnimationCache.ts`) before deleting any export or changing leaf tags.

## Style / process

- Keep root and package READMEs concise (install, minimal usage, website links).
- No time estimates in planning docs; prune superseded content.
- No half-finished features, speculative abstractions, or defensive code for impossible cases.
- Comments explain *why* (non-obvious constraints, browser quirks, invariants), never *what*.
