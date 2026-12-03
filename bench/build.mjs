/**
 * Bundle bench renderer paths and helper entries into self-contained browser ESM
 * files that the perf-*.html pages can `import` directly:
 *
 *   bench/.generated/polycss.js
 *                              ← imperative API (createPolyScene + controls
 *                                + loadMesh) used by vanilla bench pages
 *   bench/.generated/polycss-elements.js
 *                              ← side-effect bundle that registers the
 *                                custom elements; used by perf-html.html
 *   bench/.generated/polycss-render-stats.js
 *                              ← shared render stats helper used by perf-shared.mjs
 *   bench/.generated/polycss-react.js
 *                              ← React entry (bench/entries/react.tsx)
 *                                bundled with React + ReactDOM + @layoutit/polycss-react
 *   bench/.generated/polycss-vue.js
 *                              ← Vue entry (bench/entries/vue.ts) bundled
 *                                with Vue 3 + @layoutit/polycss-vue
 *
 * Why not reuse the published dists? The packages keep workspace-peer
 * imports as bare specifiers (e.g. `@layoutit/polycss-core`), which the browser
 * can't resolve. esbuild here re-bundles with `bundle: true` and aliases
 * the workspace packages to their SOURCE — so editing source lands in
 * the bundle without a tsup build pass.
 *
 * Run: `node bench/build.mjs`  (or `pnpm bench:build`).
 */
import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");

const argv = process.argv.slice(2);
const optStr = (name, dflt = "") => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? (argv[i + 1] ?? dflt) : dflt;
};

const packagesRoot = resolve(optStr("packages-root", resolve(repoRoot, "packages")));
const bundleDir = resolve(optStr("out-dir", resolve(__dirname, ".generated")));
const group = optStr("group", "all");

const ALIASES = {
  "@layoutit/polycss-core":       resolve(packagesRoot, "core/src/index.ts"),
  "@layoutit/polycss-core/three": resolve(packagesRoot, "core/src/three/index.ts"),
  "@layoutit/polycss":            resolve(packagesRoot, "polycss/src/index.ts"),
  "@layoutit/polycss/runtime":    resolve(packagesRoot, "polycss/src/runtime.ts"),
  "@layoutit/polycss/elements":   resolve(packagesRoot, "polycss/src/elements/index.ts"),
  "@layoutit/polycss/three":      resolve(packagesRoot, "polycss/src/three.ts"),
  "@layoutit/polycss-react":      resolve(packagesRoot, "react/src/index.ts"),
  "@layoutit/polycss-vue":        resolve(packagesRoot, "vue/src/index.ts"),
  "three":                        resolve(repoRoot, "node_modules/three/build/three.module.js"),
  // Pin React + ReactDOM to the workspace-root copies so the alias-resolved
  // @layoutit/polycss-react source AND the bench entry import the SAME instance.
  // Without this, esbuild treats two `react` imports starting from different
  // tree positions as separate modules → "Cannot read properties of null
  // (reading 'useRef')" because each copy keeps its own internal dispatcher.
  "react":             resolve(repoRoot, "node_modules/react/index.js"),
  "react/jsx-runtime": resolve(repoRoot, "node_modules/react/jsx-runtime.js"),
  "react-dom":         resolve(repoRoot, "node_modules/react-dom/index.js"),
  "react-dom/client":  resolve(repoRoot, "node_modules/react-dom/client.js"),
};

const RENDER_STATS_PLUGIN = {
  name: "polycss-render-stats-source",
  setup(buildApi) {
    // `perf-shared.mjs` imports `./.generated/polycss-render-stats.js` for raw
    // browser ESM loads; redirect it to source during esbuild bundling so
    // parallel `Promise.all` builds never race on a clean checkout and base
    // worktrees compile render stats from `packagesRoot` instead of candidate
    // `.generated/` artifacts.
    buildApi.onResolve({ filter: /(?:^|\/)\.generated\/polycss-render-stats\.js$/ }, () => ({
      path: resolve(__dirname, "entries/renderStats.ts"),
    }));
  },
};

const COMMON = {
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2020",
  minify: false,        // keep readable for debugging
  sourcemap: false,
  alias: ALIASES,
  plugins: [RENDER_STATS_PLUGIN],
  nodePaths: [resolve(repoRoot, "node_modules")],
  loader: { ".tsx": "tsx", ".ts": "ts" },
  jsx: "automatic",     // React 17+ classic-vs-automatic; React entry uses automatic
  define: {
    "process.env.NODE_ENV": "\"production\"",
  },
};

const targets = [
  {
    label: "vanilla (createPolyScene + controls + loadMesh)",
    entry: resolve(packagesRoot, "polycss/src/index.ts"),
    out: resolve(bundleDir, "polycss.js"),
    gate: true,
  },
  {
    label: "elements (side-effect register)",
    entry: resolve(packagesRoot, "polycss/src/elements/index.ts"),
    out: resolve(bundleDir, "polycss-elements.js"),
    gate: true,
  },
  {
    label: "render stats helper",
    entry: resolve(__dirname, "entries/renderStats.ts"),
    out: resolve(bundleDir, "polycss-render-stats.js"),
    gate: true,
  },
  {
    label: "react entry",
    entry: resolve(__dirname, "entries/react.tsx"),
    out: resolve(bundleDir, "polycss-react.js"),
    gate: true,
  },
  {
    label: "vue entry",
    entry: resolve(__dirname, "entries/vue.ts"),
    out: resolve(bundleDir, "polycss-vue.js"),
    gate: true,
  },
  {
    label: "lifecycle gate entry (dev React StrictMode + Vue)",
    entry: resolve(__dirname, "entries/lifecycle.tsx"),
    out: resolve(bundleDir, "polycss-lifecycle.js"),
    gate: false,
    lifecycle: true,
    define: {
      "process.env.NODE_ENV": "\"development\"",
    },
  },
];

const selected =
  group === "gate"
    ? targets.filter((t) => t.gate)
    : group === "lifecycle"
      ? targets.filter((t) => t.lifecycle)
      : targets;
if (group !== "all" && group !== "gate" && group !== "lifecycle") {
  throw new Error(`Unknown --group "${group}" (expected "all", "gate", or "lifecycle")`);
}

const t0 = performance.now();
await mkdir(bundleDir, { recursive: true });
await Promise.all(
  selected.map(async (t) => {
    const start = performance.now();
    await build({
      ...COMMON,
      define: t.define ?? COMMON.define,
      entryPoints: [t.entry],
      outfile: t.out,
    });
    console.log(`[bench/build] bundled ${t.label} … ${(performance.now() - start).toFixed(0)}ms`);
  }),
);
console.log(`[bench/build] ${selected.length} bundles ready in ${(performance.now() - t0).toFixed(0)}ms`);
