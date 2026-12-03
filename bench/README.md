# PolyCSS Bench & Visual Gates

Browser harnesses, visual regression gates, IR conformance checks, and FPS profiling.

## Commands

- `pnpm bench:build` — bundle the 5 browser entries (`polycss`, `polycss-elements`, `polycss-render-stats`, `polycss-react`, `polycss-vue`) into `bench/.generated/`.
- `pnpm bench:gate:parity` — HEAD internal equivalence across vanilla, HTML elements, React, and Vue (`pixelmatch`, zero committed baselines).
- `pnpm bench:gate:strict -- --base-ref main` — fail-closed base-vs-candidate static triptych gate (`threshold: 0, includeAA: true`, 0 px diff, `pageerror` + `renderStats` tag-shift checks).
- `pnpm bench:gate:ci -- --base-ref main` — single-pass `strict,parity` run with shared static capture cache and `report.html` output.
- `pnpm bench:gate:oracle -- --base-ref main` — compare base and candidate dynamic lighting against base `mode=baked`.
- `pnpm bench:gate:video -- --base-ref main` — 360° frame-locked motion triptych MP4 gate.
- `pnpm check:ir` — zero-browser cross-renderer DOM/CSS IR conformance (`bench/renderer-ir-conformance.test.mjs`).
- `pnpm bench:serve` / `pnpm bench:perf` — local bench server (`:4400`) and FPS/frame-time benchmark (`bench/perf-*.html`).
- `pnpm bench:trace` — Chrome performance tracing (`bench/nonvoxel-vanilla.html` + `bench/nonvoxel-variants.mjs`).

Shadow design notes cited by `packages/core/src/shadow/` live in `bench/notes/`.
