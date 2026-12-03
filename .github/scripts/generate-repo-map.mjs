#!/usr/bin/env node
/**
 * Generates and fail-closed verifies `.github/architecture/repo-map.md`.
 *
 * Keeps a single compact (~150–200 line) structural, state-container, alias,
 * and verification-gate map synchronized with the real repository tree:
 *
 *   1. Validates `packages/workspace-aliases.mjs` covers every publishable
 *      JS export subpath, points to existing source files, orders subpaths
 *      before root package names, and matches `website/tsconfig.json#paths`.
 *   2. Verifies every file + symbol anchor referenced in the pipeline and
 *      mutable-state tables actually exists in the codebase (fails closed on
 *      stale anchors).
 *   3. Computes deterministic package metrics, top import hubs (`fanIn`),
 *      and largest source files using the lexical scanner from
 *      `check-boundaries.mjs`.
 *   4. In `--check` mode, fails closed if `.github/architecture/repo-map.md`
 *      drifts from the generated output, or if alias / anchor invariants fail.
 *
 * Usage:
 *   node .github/scripts/generate-repo-map.mjs           # regenerate map
 *   node .github/scripts/generate-repo-map.mjs --check   # CI fail-closed check
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { extractSpecifiers } from "./check-boundaries.mjs";
import { isDirectRun } from "./is-direct-run.mjs";
import { WORKSPACE_SOURCE_ENTRIES } from "../../packages/workspace-aliases.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..", "..");

export const MAP_RELATIVE_PATH = ".github/architecture/repo-map.md";

const SKIPPED_DIRS = new Set([
  "node_modules",
  "dist",
  ".generated",
  "coverage",
  "build",
  "vendor",
  ".astro",
  "gallery-domformat-corpus",
]);

const CODE_EXTS = new Set([".ts", ".tsx", ".mts", ".cts", ".mjs", ".cjs", ".js"]);
const TEST_RE = /\.(test|spec)\.[^.]+$/;

const PIPELINES = [
  {
    name: "Parse & Optimize",
    chain: [
      { file: "packages/core/src/parser/loadMesh.ts", symbol: "loadMesh" },
      { file: "packages/core/src/parser/parseGltf.ts", symbol: "parseGltf" },
      { file: "packages/core/src/merge/optimizePolygons.ts", symbol: "optimizeMeshPolygons" },
    ],
    notes: "OBJ/GLB/glTF/VOX/STL -> `Polygon[]` (+ optional `voxelSource`). Pure ES2020 in `core`.",
  },
  {
    name: "Atlas Plan & Leaf Emit",
    chain: [
      { file: "packages/core/src/atlas/plan.ts", symbol: "computeTextureAtlasPlan" },
      { file: "packages/polycss/src/render/atlas/packing.ts", symbol: "packTextureAtlasPlansWithScale" },
      { file: "packages/polycss/src/render/atlas/renderPolygons.ts", symbol: "renderPolygonsWithTextureAtlas" },
      { file: "packages/polycss/src/render/voxelRenderer.ts", symbol: "createPolyVoxelRenderer" },
    ],
    notes: "Cheapest strategy per polygon (`<b>` -> `<u>` -> `<i>` -> `<s>`); direct voxel fast path for baked `.vox`.",
  },
  {
    name: "Scene Runtime & Rebake",
    chain: [
      { file: "packages/polycss/src/api/createPolyScene.ts", symbol: "createPolyScene" },
      { file: "packages/polycss/src/api/scene/mountSync.ts", symbol: "syncMountedRendered" },
      { file: "packages/polycss/src/api/scene/rebake.ts", symbol: "requestRebakeAtlas" },
      { file: "packages/polycss/src/api/scene/lightingVars.ts", symbol: "applyDynamicLightVars" },
    ],
    notes: "Single DOM renderer exposed via `@layoutit/polycss/runtime`; no per-frame rAF leaf writes.",
  },
  {
    name: "Cast & Receiver Shadows",
    chain: [
      { file: "packages/core/src/shadow/computeReceiverShadows.ts", symbol: "computeMergedReceiverShadows" },
      { file: "packages/polycss/src/api/scene/shadowOrchestrator.ts", symbol: "emitSceneShadows" },
      { file: "packages/polycss/src/api/scene/shadowSvg.ts", symbol: "ensureGroundShadow" },
      { file: "packages/polycss/src/api/scene/shadowCache.ts", symbol: "clearAllSceneShadows" },
    ],
    notes: "CPU-projected SVG overlays under `.polycss-shadows`; cached by quantized light + camera facing.",
  },
  {
    name: "React & Vue Adopt-DOM",
    chain: [
      { file: "packages/react/src/scene/PolyScene.tsx", symbol: "PolyScene" },
      { file: "packages/react/src/scene/PolyMesh.tsx", symbol: "PolyMesh" },
      { file: "packages/vue/src/scene/PolyScene.ts", symbol: "PolyScene" },
      { file: "packages/vue/src/scene/PolyMesh.ts", symbol: "PolyMesh" },
    ],
    notes: "Framework owns outer `<div>` refs; runtime adopts elements (`elements`, `wrapper`) with `bakedLightPolicy: \"auto\"`.",
  },
  {
    name: "Morph & Domformat",
    chain: [
      { file: "packages/morph/src/prepare/prepare.ts", symbol: "preparePolyMorphModel" },
      { file: "packages/morph/src/render/mount.ts", symbol: "mountPolyMorphModel" },
      { file: "packages/domformat/src/schema.ts", symbol: "validatePolycssChannelInvariants" },
    ],
    notes: "Prepared runtime & closed `domformat@0` wire contract (private, producer-neutral).",
  },
];

const STATE_CONTAINERS = [
  {
    container: "SceneContext",
    file: "packages/polycss/src/api/scene/sceneContext.ts",
    symbol: "SceneContext",
    flags: "`options.current`, `meshes`, `shadowSvgState`, `lastEmittedShadowLightKey`",
    writers: [
      { file: "packages/polycss/src/api/createPolyScene.ts", symbol: "setOptions" },
      { file: "packages/polycss/src/api/scene/shadowOrchestrator.ts", symbol: "emitSceneShadows" },
    ],
    invariant: "`setOptions` checks `hasOwnProperty` for every optional prop (including `textureQuality`, `directionalLight`, `strategies`, `shadow`) so clearing to `undefined` updates leaves and shadows.",
  },
  {
    container: "MeshEntry",
    file: "packages/polycss/src/api/scene/internalTypes.ts",
    symbol: "MeshEntry",
    flags: "`rebakeInFlight`, `rebakeQueued`, `stableDom`, `adoptedWrapper`, `ownedNodes`, `atomicSwapVersion`, `disposed`, `renderOverrides`",
    writers: [
      { file: "packages/polycss/src/api/createPolyScene.ts", symbol: "renderEntry" },
      { file: "packages/polycss/src/api/scene/rebake.ts", symbol: "rebakeRenderEntryInPlace" },
      { file: "packages/polycss/src/api/scene/mountLifecycle.ts", symbol: "clearMountedRendered" },
    ],
    invariant: "Every path in `rebakeRenderEntryInPlace` must run `finish()` to clear `rebakeInFlight` and drain `rebakeQueued`. `stableDom` resets to `false` when polygons are not stable-triangle eligible. `adoptedWrapper` is never removed from DOM on dispose.",
  },
  {
    container: "ShadowSvgState",
    file: "packages/polycss/src/api/scene/shadowSvg.ts",
    symbol: "ShadowSvgState",
    flags: "`shadowRoot`, `groundSvg`, `groundVisible`, `currentGroundCssZ`",
    writers: [
      { file: "packages/polycss/src/api/scene/shadowSvg.ts", symbol: "disposeShadowRoot" },
      { file: "packages/polycss/src/api/scene/shadowCache.ts", symbol: "clearAllSceneShadows" },
    ],
    invariant: "`clearAllSceneShadows` (called on `scene.destroy()`) detaches `shadowRoot` so adopted `<PolyScene>` elements never accumulate orphan `.polycss-shadows` wrappers across StrictMode remounts.",
  },
  {
    container: "CameraHandle",
    file: "packages/polycss/src/api/createPolyCamera.ts",
    symbol: "createPolyCamera",
    flags: "`state` (`rotX`, `rotY`, `zoom`, `distance`, `target`)",
    writers: [
      { file: "packages/polycss/src/api/createPolyOrbitControls.ts", symbol: "createPolyOrbitControls" },
      { file: "packages/react/src/camera/useCamera.ts", symbol: "usePolyCamera" },
      { file: "packages/vue/src/camera/useCamera.ts", symbol: "usePolyCamera" },
    ],
    invariant: "Mutating camera state requires `scene.applyCamera()` to flush DOM transforms, voxel face culling, and receiver-shadow visibility boundaries.",
  },
  {
    container: "React runtimeSceneSlot",
    file: "packages/react/src/scene/sceneContext.ts",
    symbol: "RuntimeSceneSlot",
    flags: "`current`, `subscribe`, `set`",
    writers: [
      { file: "packages/react/src/scene/PolyScene.tsx", symbol: "PolyScene" },
      { file: "packages/react/src/scene/PolyMesh.tsx", symbol: "PolyMesh" },
    ],
    invariant: "Synchronous commit-1 handoff from `<PolyScene>` to child `<PolyMesh>` without triggering extra React re-renders; `<PolyMesh>` preserves `.polycss-voxel-mesh` across `className` updates and skips redundant `setTransform` on dynamic mount.",
  },
  {
    container: "Vue sceneCtx",
    file: "packages/vue/src/scene/sceneContext.ts",
    symbol: "PolySceneContextKey",
    flags: "`runtimeScene` ref, `isLoadingSlot`, `activeVoxelSource`",
    writers: [
      { file: "packages/vue/src/scene/PolyScene.ts", symbol: "PolyScene" },
      { file: "packages/vue/src/scene/PolyMesh.ts", symbol: "PolyMesh" },
    ],
    invariant: "`PolyMesh` watches `isLoadingSlot`/`activeVoxelSource` with `flush: \"post\"` and `polygons` with `flush: \"pre\"` so async `src` transitions mount once and `props.class` updates preserve `.polycss-voxel-mesh`.",
  },
];

const GATE_MATRIX = [
  {
    gate: "Static guards & script tests",
    command: "`pnpm check:guards`",
    proves: "Package dependency + `/runtime`-only subpath boundaries, React↔Vue mirror/export parity, `AGENTS.md` size & links, README/skill sync, alias & repo-map freshness, gate unit tests.",
    blindSpots: "Runtime browser behavior, CSS rendering, pixel output, timing.",
  },
  {
    gate: "Unit & coverage suite",
    command: "`pnpm test:coverage`",
    proves: "Math, parsers, shadow geometry, runtime seams, and React/Vue component logic under `happy-dom` + v8 coverage thresholds across all 8 packages.",
    blindSpots: "Real browser layout/compositing, WebKit/Firefox quirks, real Canvas/Blob image decoding.",
  },
  {
    gate: "3-way DOM/CSS IR conformance",
    command: "`pnpm check:ir`",
    proves: "Compiled `polycss`, `react`, and `vue` `dist/index.js` emit matching DOM tags, lighting vars, transforms, and shadows in `happy-dom`.",
    blindSpots: "Post-mount mutations, real browser pixel rasterization.",
  },
  {
    gate: "Tarball pack check",
    command: "`pnpm check:packs`",
    proves: "All 7 publishable tarballs contain declared entries + `typesVersions` + `README.md`, zero `workspace:` leaks, zero test files.",
    blindSpots: "Runtime execution inside consumer apps.",
  },
  {
    gate: "Visual pixelmatch gate",
    command: "`pnpm bench:gate:ci -- --base-ref origin/main --browsers chromium,firefox`",
    proves: "0-px (`threshold: 0`, `includeAA: true`) base-vs-candidate static equivalence and 4-way Vanilla/HTML/React/Vue pixel + leaf-tag parity on real Chromium and Firefox.",
    blindSpots: "Post-mount state transitions, StrictMode, async `src` loading, animation frame times (only captures 1 static frame at mount).",
  },
  {
    gate: "A/B performance gate",
    command: "`pnpm bench:gate:perf -- --base-ref origin/main`",
    proves: "Active camera/light motion (`sceneAttrMutations > 0`), 0 per-frame childList and descendant attribute mutations, exact leaf counts, no DOM/style/`<s>`/layout regressions, paired p50/p95/JS/bimodal budgets on Chromium.",
    blindSpots: "Firefox/WebKit perf, visual correctness, non-motion UI transitions.",
  },
  {
    gate: "Lifecycle & SSR gate",
    command: "`pnpm bench:gate:lifecycle`",
    proves: "Pure Node SSR (zero DOM globals) for React + Vue `renderToString`, dev-mode React `<StrictMode>` remounts + live decoded blob `<Poly>`, 3× rebake + `undefined` prop clears, real `.vox` class updates, stable-topology overrides, dynamic shadows, real `.obj` Vue async `src` single-mount, and controls interaction in real Chromium.",
    blindSpots: "Pixel accuracy (covered by `visual-gate`) and frame timing (covered by `perf-gate`).",
  },
  {
    gate: "Domformat browser & Gallery corpus",
    command: "`pnpm --filter @layoutit/polycss-website verify:domformat:fresh`",
    proves: "`domformat@0` runtime conformance in Chromium and byte-exact 304-model Gallery corpus regeneration on macOS.",
    blindSpots: "React/Vue adapters and dynamic CSS lighting paths.",
  },
];

function toPosix(p) {
  return p.split(sep).join("/");
}

function walkFiles(dir, predicate) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    if (SKIPPED_DIRS.has(name)) continue;
    const abs = resolve(dir, name);
    const st = statSync(abs);
    if (st.isDirectory()) out.push(...walkFiles(abs, predicate));
    else if (predicate(abs, name)) out.push(abs);
  }
  return out;
}

function countLines(text) {
  if (!text) return 0;
  return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}

/**
 * Validates `packages/workspace-aliases.mjs` against all workspace manifests
 * and `website/tsconfig.json`. Returns an array of violation strings (empty = valid).
 */
export function validateWorkspaceAliases(root, entries = WORKSPACE_SOURCE_ENTRIES) {
  const violations = [];
  const packagesDir = resolve(root, "packages");
  const keys = Object.keys(entries);

  // 1. Subpath ordering: every `@scope/pkg/subpath` must precede `@scope/pkg`.
  const seenRoots = new Set();
  for (const key of keys) {
    const parts = key.split("/");
    const rootPkg = key.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
    const isSubpath = key !== rootPkg;
    if (isSubpath && seenRoots.has(rootPkg)) {
      violations.push(
        `packages/workspace-aliases.mjs: subpath "${key}" must be listed before root "${rootPkg}"`,
      );
    }
    if (!isSubpath) seenRoots.add(rootPkg);
  }

  // 2. Every alias target exists on disk.
  for (const [spec, rel] of Object.entries(entries)) {
    const abs = resolve(packagesDir, rel);
    if (!existsSync(abs)) {
      violations.push(
        `packages/workspace-aliases.mjs: "${spec}" points to missing source "packages/${rel}"`,
      );
    }
  }

  // 3. Every publishable package JS export subpath is covered by WORKSPACE_SOURCE_ENTRIES.
  if (existsSync(packagesDir)) {
    for (const dir of readdirSync(packagesDir).sort()) {
      const pkgJsonPath = resolve(packagesDir, dir, "package.json");
      if (!existsSync(pkgJsonPath)) continue;
      const manifest = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
      if (manifest.private || dir === "skills") continue;
      const exportsField = manifest.exports;
      if (!exportsField || typeof exportsField !== "object") continue;
      for (const [subpath, target] of Object.entries(exportsField)) {
        if (subpath === "./package.json") continue;
        const importTarget = typeof target === "string" ? target : target?.import;
        if (typeof importTarget !== "string" || !importTarget.endsWith(".js")) continue;
        const spec = subpath === "." ? manifest.name : `${manifest.name}/${subpath.replace(/^\.\//, "")}`;
        if (!Object.prototype.hasOwnProperty.call(entries, spec)) {
          violations.push(
            `packages/workspace-aliases.mjs: missing exported subpath "${spec}" declared in packages/${dir}/package.json`,
          );
        }
      }
    }
  }

  // 4. `website/tsconfig.json#compilerOptions.paths` matches every alias entry.
  const websiteTsconfigPath = resolve(root, "website/tsconfig.json");
  if (existsSync(websiteTsconfigPath)) {
    const tsconfig = JSON.parse(readFileSync(websiteTsconfigPath, "utf8"));
    const paths = tsconfig?.compilerOptions?.paths ?? {};
    for (const [spec, rel] of Object.entries(entries)) {
      const expected = `packages/${rel}`;
      const actual = paths[spec]?.[0];
      if (actual !== expected) {
        violations.push(
          `website/tsconfig.json: paths["${spec}"] is ${JSON.stringify(actual)} (expected ${JSON.stringify(expected)})`,
        );
      }
    }
  }

  return violations;
}

/**
 * Verifies every `{ file, symbol }` anchor referenced in PIPELINES and
 * STATE_CONTAINERS actually exists in the repository.
 */
export function validateCodeAnchors(root) {
  const violations = [];
  const anchors = [];
  for (const p of PIPELINES) anchors.push(...p.chain);
  for (const s of STATE_CONTAINERS) {
    anchors.push({ file: s.file, symbol: s.symbol });
    anchors.push(...s.writers);
  }
  const seen = new Set();
  for (const { file, symbol } of anchors) {
    const key = `${file}#${symbol}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const abs = resolve(root, file);
    if (!existsSync(abs)) {
      violations.push(`repo-map anchor missing file: ${file}`);
      continue;
    }
    const content = readFileSync(abs, "utf8");
    const symRe = new RegExp(`\\b${symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    if (!symRe.test(content)) {
      violations.push(`repo-map anchor missing symbol "${symbol}" in ${file}`);
    }
  }
  return violations;
}

function collectPackageStats(root) {
  const packagesDir = resolve(root, "packages");
  const rows = [];
  for (const dir of readdirSync(packagesDir).sort()) {
    const pkgDir = resolve(packagesDir, dir);
    const manifestPath = resolve(pkgDir, "package.json");
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const exportsList =
      manifest.exports && typeof manifest.exports === "object"
        ? Object.keys(manifest.exports).filter((k) => k !== "./package.json")
        : ["."];
    const wsDeps = [];
    for (const field of ["dependencies", "peerDependencies"]) {
      for (const name of Object.keys(manifest[field] ?? {})) {
        if (name.startsWith("@layoutit/")) wsDeps.push(name);
      }
    }
    const srcFiles = walkFiles(resolve(pkgDir, "src"), (abs) => CODE_EXTS.has(extname(abs)));
    const prodFiles = srcFiles.filter((f) => !TEST_RE.test(f));
    const testFiles = srcFiles.filter((f) => TEST_RE.test(f));
    const prodLines = prodFiles.reduce((sum, f) => sum + countLines(readFileSync(f, "utf8")), 0);
    rows.push({
      dir,
      name: manifest.name,
      visibility: manifest.private ? "private" : "npm",
      exports: exportsList.join(", "),
      wsDeps: wsDeps.length > 0 ? wsDeps.sort().join(", ") : "—",
      prodFiles: prodFiles.length,
      prodLines,
      testFiles: testFiles.length,
    });
  }
  return rows;
}

function findAliasConsumers(root) {
  const roots = ["packages", "bench", "website"];
  const consumers = [];
  for (const sub of roots) {
    const files = walkFiles(resolve(root, sub), (abs, name) => {
      if (!CODE_EXTS.has(extname(name))) return false;
      if (TEST_RE.test(name)) return false;
      if (toPosix(relative(root, abs)) === "packages/workspace-aliases.mjs") return false;
      return true;
    });
    for (const abs of files) {
      const content = readFileSync(abs, "utf8");
      if (content.includes("workspace-aliases.mjs") || content.includes("workspaceAliases: true")) {
        consumers.push(toPosix(relative(root, abs)));
      }
    }
  }
  if (existsSync(resolve(root, "website/tsconfig.json"))) {
    consumers.push("website/tsconfig.json");
  }
  return consumers.sort();
}

function resolveRelativeTarget(fromAbs, spec) {
  const base = resolve(dirname(fromAbs), spec);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.mjs`,
    `${base}.js`,
    resolve(base, "index.ts"),
    resolve(base, "index.tsx"),
    resolve(base, "index.mjs"),
    resolve(base, "index.js"),
  ];
  for (const c of candidates) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

function collectImportHubsAndLargest(root) {
  const scanRoots = [
    ...readdirSync(resolve(root, "packages"))
      .sort()
      .map((d) => resolve(root, "packages", d, "src")),
    resolve(root, "bench"),
    resolve(root, "website/src"),
  ].filter((d) => existsSync(d));

  const prodFiles = [];
  for (const dir of scanRoots) {
    prodFiles.push(
      ...walkFiles(dir, (abs) => CODE_EXTS.has(extname(abs)) && !TEST_RE.test(abs)),
    );
  }

  const aliasAbsMap = new Map(
    Object.entries(WORKSPACE_SOURCE_ENTRIES).map(([k, rel]) => [k, resolve(root, "packages", rel)]),
  );
  const fanIn = new Map();
  const sizes = [];

  for (const abs of prodFiles) {
    const content = readFileSync(abs, "utf8");
    const rel = toPosix(relative(root, abs));
    const lines = countLines(content);
    sizes.push({ path: rel, lines });

    const seenTargets = new Set();
    for (const spec of extractSpecifiers(content)) {
      let targetAbs = null;
      if (spec.startsWith("./") || spec.startsWith("../")) {
        targetAbs = resolveRelativeTarget(abs, spec);
      } else if (aliasAbsMap.has(spec)) {
        targetAbs = aliasAbsMap.get(spec);
      }
      if (!targetAbs || targetAbs === abs) continue;
      const targetRel = toPosix(relative(root, targetAbs));
      if (seenTargets.has(targetRel)) continue;
      seenTargets.add(targetRel);
      fanIn.set(targetRel, (fanIn.get(targetRel) ?? 0) + 1);
    }
  }

  const sizeMap = new Map(sizes.map((s) => [s.path, s.lines]));
  const topHubs = Array.from(fanIn.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([path, count]) => ({ path, fanIn: count, lines: sizeMap.get(path) ?? 0 }));

  const largest = sizes
    .sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path))
    .slice(0, 12);

  return {
    totalProdFiles: prodFiles.length,
    totalProdLines: sizes.reduce((sum, s) => sum + s.lines, 0),
    topHubs,
    largest,
  };
}

export function generateRepoMapMarkdown(root) {
  const pkgRows = collectPackageStats(root);
  const aliasConsumers = findAliasConsumers(root);
  const { totalProdFiles, totalProdLines, topHubs, largest } = collectImportHubsAndLargest(root);

  const lines = [];
  lines.push("<!-- AUTO-GENERATED by .github/scripts/generate-repo-map.mjs — run `pnpm map` to update. -->");
  lines.push("# PolyCSS Repository Map");
  lines.push("");
  lines.push(
    `Tracked production code scanned across \`packages/*/src\`, \`bench/\`, and \`website/src\`: **${totalProdFiles.toLocaleString("en-US")} files**, **${totalProdLines.toLocaleString("en-US")} lines**. Regenerate with \`pnpm map\`; verified in CI by \`pnpm check:map\`.`,
  );
  lines.push("");

  lines.push("## 1. Packages & Entry Points");
  lines.push("");
  lines.push("| Package | Visibility | Exports | Workspace deps | Src files | Src lines | Test files |");
  lines.push("|---|---|---|---|---:|---:|---:|");
  for (const r of pkgRows) {
    lines.push(
      `| \`packages/${r.dir}\` (\`${r.name}\`) | ${r.visibility} | \`${r.exports}\` | ${r.wsDeps === "—" ? "—" : r.wsDeps.split(", ").map((d) => `\`${d}\``).join(", ")} | ${r.prodFiles} | ${r.prodLines.toLocaleString("en-US")} | ${r.testFiles} |`,
    );
  }
  lines.push("");

  lines.push("## 2. Canonical Workspace Source Aliases");
  lines.push("");
  lines.push(
    "Single source of truth: [`packages/workspace-aliases.mjs`](../../packages/workspace-aliases.mjs) (validated against every `package.json#exports` and `website/tsconfig.json`).",
  );
  lines.push("");
  lines.push("| Specifier | Source entry |");
  lines.push("|---|---|");
  for (const [spec, rel] of Object.entries(WORKSPACE_SOURCE_ENTRIES)) {
    lines.push(`| \`${spec}\` | \`packages/${rel}\` |`);
  }
  lines.push("");
  lines.push(`**Consumers (${aliasConsumers.length}):** ${aliasConsumers.map((c) => `\`${c}\``).join(", ")}`);
  lines.push("");

  lines.push("## 3. Top Import Hubs (`fanIn`) & Largest Source Files");
  lines.push("");
  lines.push("### Highest `fanIn` (production files importing this file)");
  lines.push("");
  lines.push("| Fan-in | Lines | File |");
  lines.push("|---:|---:|---|");
  for (const h of topHubs) {
    lines.push(`| ${h.fanIn} | ${h.lines.toLocaleString("en-US")} | \`${h.path}\` |`);
  }
  lines.push("");

  lines.push("### Largest production source files");
  lines.push("");
  lines.push("| Lines | File |");
  lines.push("|---:|---|");
  for (const f of largest) {
    lines.push(`| ${f.lines.toLocaleString("en-US")} | \`${f.path}\` |`);
  }
  lines.push("");

  lines.push("## 4. Core Render & Control Pipelines");
  lines.push("");
  lines.push("| Pipeline | Entry chain (`file:symbol`) | Notes |");
  lines.push("|---|---|---|");
  for (const p of PIPELINES) {
    const chain = p.chain.map((a) => `\`${a.file}\` (\`${a.symbol}\`)`).join(" → ");
    lines.push(`| **${p.name}** | ${chain} | ${p.notes} |`);
  }
  lines.push("");

  lines.push("## 5. Mutable Runtime State Containers & Invariants");
  lines.push("");
  lines.push("| Container | Owner (`file:symbol`) | Key mutable fields | Primary writers | Invariant |");
  lines.push("|---|---|---|---|---|");
  for (const s of STATE_CONTAINERS) {
    const writers = s.writers.map((w) => `\`${w.file}\` (\`${w.symbol}\`)`).join(", ");
    lines.push(`| **${s.container}** | \`${s.file}\` (\`${s.symbol}\`) | ${s.flags} | ${writers} | ${s.invariant} |`);
  }
  lines.push("");

  lines.push("## 6. Verification Gate Coverage Matrix");
  lines.push("");
  lines.push("| Gate | Command | What it proves | Explicit blind spots |");
  lines.push("|---|---|---|---|");
  for (const g of GATE_MATRIX) {
    lines.push(`| **${g.gate}** | ${g.command} | ${g.proves} | ${g.blindSpots} |`);
  }
  lines.push("");

  return lines.join("\n");
}

export function runRepoMap({ root = repoRoot, check = false } = {}) {
  const violations = [
    ...validateWorkspaceAliases(root),
    ...validateCodeAnchors(root),
  ];
  const expected = generateRepoMapMarkdown(root);
  const targetPath = resolve(root, MAP_RELATIVE_PATH);

  if (check) {
    if (!existsSync(targetPath)) {
      violations.push(`${MAP_RELATIVE_PATH} is missing — run "pnpm map" to generate it`);
    } else {
      const actual = readFileSync(targetPath, "utf8");
      if (actual !== expected) {
        violations.push(`${MAP_RELATIVE_PATH} is out of date — run "pnpm map" to regenerate it`);
      }
    }
    return { ok: violations.length === 0, violations, path: targetPath };
  }

  if (violations.length > 0) {
    return { ok: false, violations, path: targetPath };
  }
  writeFileSync(targetPath, expected, "utf8");
  return { ok: true, violations: [], path: targetPath, bytes: Buffer.byteLength(expected) };
}

if (isDirectRun(import.meta.url)) {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const unknown = args.filter((a) => a !== "--check");
  if (unknown.length > 0) {
    console.error(`[repo-map] Unknown argument(s): ${unknown.join(", ")}`);
    process.exit(1);
  }
  const result = runRepoMap({ root: repoRoot, check });
  if (!result.ok) {
    console.error("[repo-map] Check failed:\n");
    for (const v of result.violations) console.error(`  - ${v}`);
    process.exit(1);
  }
  if (check) {
    console.log(`[repo-map] ${MAP_RELATIVE_PATH} and workspace aliases are up to date.`);
  } else {
    console.log(`[repo-map] wrote ${MAP_RELATIVE_PATH} (${result.bytes} bytes).`);
  }
}
