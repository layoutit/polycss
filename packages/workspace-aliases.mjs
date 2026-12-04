/**
 * Single source of truth for workspace package -> TypeScript source entry aliases.
 *
 * Consumed by:
 *   - packages/vitest.base.mjs (all package Vitest configs)
 *   - bench/build.mjs (visual, perf, and lifecycle gate bundles, including base worktrees)
 *   - website/astro.config.mjs (Vite/Astro website build)
 *   - website/scripts/{generate,prove}-gallery-domformat.mjs & generate-builder-shape-thumbnails.mjs
 *
 * Validated in CI by `.github/scripts/generate-repo-map.mjs --check` against
 * every package's `package.json#exports` and `website/tsconfig.json#compilerOptions.paths`.
 *
 * Subpaths MUST stay listed before their root package name so prefix-matching
 * bundlers (Vite/Rollup/esbuild) never shadow a subpath with the root entry.
 */
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const defaultPackagesRoot = dirname(fileURLToPath(import.meta.url));

/** Ordered map of workspace specifier -> path relative to `packages/`. */
export const WORKSPACE_SOURCE_ENTRIES = Object.freeze({
  "@layoutit/polycss-core/three": "core/src/three/index.ts",
  "@layoutit/polycss-core": "core/src/index.ts",
  "@layoutit/polycss/runtime": "polycss/src/runtime.ts",
  "@layoutit/polycss/internal": "polycss/src/internal.ts",
  "@layoutit/polycss/elements": "polycss/src/elements/index.ts",
  "@layoutit/polycss/three": "polycss/src/three.ts",
  "@layoutit/polycss": "polycss/src/index.ts",
  "@layoutit/polycss-react/three": "react/src/three/index.ts",
  "@layoutit/polycss-react": "react/src/index.ts",
  "@layoutit/polycss-vue/three": "vue/src/three/index.ts",
  "@layoutit/polycss-vue": "vue/src/index.ts",
  "@layoutit/polycss-fonts": "fonts/src/index.ts",
  "@layoutit/polycss-morph/prepare": "morph/src/prepare.ts",
  "@layoutit/polycss-morph": "morph/src/index.ts",
});

/**
 * Resolve workspace source aliases as a plain `{ [specifier]: absolutePath }` map
 * for esbuild and Vitest. When `packagesRoot` differs from this checkout's
 * `packages/` (e.g. an older git worktree in base-vs-candidate gates), entries
 * whose file does not exist in that worktree are omitted gracefully.
 */
export function createWorkspaceSourceAliases(
  packagesRoot = defaultPackagesRoot,
  keys = Object.keys(WORKSPACE_SOURCE_ENTRIES),
) {
  const isExternalRoot = resolve(packagesRoot) !== resolve(defaultPackagesRoot);
  const out = {};
  for (const key of keys) {
    const rel = WORKSPACE_SOURCE_ENTRIES[key];
    if (!rel) throw new Error(`Unknown workspace source alias key: ${key}`);
    const abs = resolve(packagesRoot, rel);
    if (isExternalRoot && !existsSync(abs)) continue;
    out[key] = abs;
  }
  return out;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Resolve workspace source aliases as exact-match Vite/Rollup `{ find: RegExp, replacement }`
 * rules so subpaths and root entries never collide.
 */
export function createViteWorkspaceSourceAliases(
  packagesRoot = defaultPackagesRoot,
  keys = Object.keys(WORKSPACE_SOURCE_ENTRIES),
) {
  const map = createWorkspaceSourceAliases(packagesRoot, keys);
  return Object.entries(map).map(([spec, replacement]) => ({
    find: new RegExp(`^${escapeRegExp(spec)}$`),
    replacement,
  }));
}
