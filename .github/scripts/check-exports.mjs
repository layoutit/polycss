#!/usr/bin/env node
/**
 * Enforce React ↔ Vue public API export parity on root (`src/index.ts`) and
 * `src/three/index.ts` barrels.
 *
 * Extracts exported runtime value and type names directly from the TypeScript
 * entry barrels — covering `export { ... }`, `export type { ... }`, direct
 * `export [declare] const/let/var/function/class/enum/type/interface`,
 * `export * as Ns`, and failing closed on bare `export * from` wildcards.
 *
 * Usage:
 *   node .github/scripts/check-exports.mjs
 */
import { readFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..", "..");

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
}

export function extractBarrelExports(source) {
  const clean = stripComments(source);
  const values = new Set();
  const types = new Set();
  const wildcards = [];

  // 1. `export [type] { ... } [from "..."]`
  const blockRe = /\bexport\s+(type\s+)?\{([^}]*)\}/g;
  let m;
  while ((m = blockRe.exec(clean))) {
    const isBlockType = Boolean(m[1]);
    const body = m[2];
    for (const rawItem of body.split(",")) {
      const item = rawItem.trim();
      if (!item) continue;
      const itemType = isBlockType || /^type\s+/.test(item);
      const stripped = item.replace(/^type\s+/, "").trim();
      const parts = stripped.split(/\s+as\s+/);
      const exportedName = (parts[1] ?? parts[0]).trim();
      if (!exportedName || exportedName === "default") continue;
      (itemType ? types : values).add(exportedName);
    }
  }

  // 2. `export * as Namespace from "..."`
  const nsRe = /\bexport\s+(type\s+)?\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\b/g;
  while ((m = nsRe.exec(clean))) {
    (m[1] ? types : values).add(m[2]);
  }

  // 3. Bare `export [type] * from "..."` — fail closed (barrels must enumerate exports)
  const wildcardRe = /\bexport\s+(?:type\s+)?\*\s+from\s+(['"`][^'"`]+['"`])/g;
  while ((m = wildcardRe.exec(clean))) {
    wildcards.push(m[1]);
  }

  // 4. Direct runtime declarations: `export [declare] [async] (const|let|var|function|class|enum|namespace) Name`
  const valueDeclRe =
    /\bexport\s+(?:declare\s+)?(?:(?:async\s+)?function\s*\*?|(?:abstract\s+)?class|(?:const\s+)?enum|namespace|const|let|var)\s+([A-Za-z_$][\w$]*)/g;
  while ((m = valueDeclRe.exec(clean))) {
    values.add(m[1]);
  }

  // 4b. Fail closed on destructured value exports (`export const { ... }` / `export const [ ... ]`)
  const destructuredRe = /\bexport\s+(?:const|let|var)\s*([{[])/g;
  while ((m = destructuredRe.exec(clean))) {
    wildcards.push(`<destructured export ${m[1]}...>`);
  }

  // 4c. `export default ...`
  if (/\bexport\s+default\b/.test(clean)) {
    values.add("default");
  }

  // 5. Direct type declarations: `export [declare] (type|interface) Name`
  const typeDeclRe = /\bexport\s+(?:declare\s+)?(?:type|interface)\s+([A-Za-z_$][\w$]*)/g;
  while ((m = typeDeclRe.exec(clean))) {
    types.add(m[1]);
  }

  return { values, types, wildcards };
}

export const EXPORT_PAIRS = [
  {
    name: "root",
    react: "packages/react/src/index.ts",
    vue: "packages/vue/src/index.ts",
    // Explicit allowlist for genuine framework idioms and pre-existing debt
    // recorded before export-parity enforcement. New symbols must mirror.
    allowReactOnlyValues: {
      PolyCameraContext: "React Context object; Vue counterpart is PolyCameraContextKey.",
      useCameraContext: "React context helper hook; Vue uses inject(PolyCameraContextKey).",
    },
    allowVueOnlyValues: {
      PolyCameraContextKey: "Vue InjectionKey; React counterpart is PolyCameraContext.",
      PolySelectionContextKey: "Vue InjectionKey for PolySelect context.",
    },
    allowReactOnlyTypes: {
      TransformProps: "Pre-existing React shape prop type (debt: mirror or align in future API cleanup).",
      DOMPassthroughProps: "Pre-existing React DOM passthrough prop type.",
      PolyFirstPersonControlsProps: "Pre-existing React controls prop type.",
      PolyControlsCamera: "Pre-existing React controls camera type.",
      SharedControlsProps: "Pre-existing React controls shared prop type.",
      UsePolyAnimationResult: "React counterpart of Vue's UsePolyAnimationResultVue.",
    },
    allowVueOnlyTypes: {
      PolyContext: "Vue shape context type.",
      UsePolyAnimationResultVue: "Vue counterpart of React's UsePolyAnimationResult.",
    },
  },
  {
    name: "three",
    react: "packages/react/src/three/index.ts",
    vue: "packages/vue/src/three/index.ts",
    allowReactOnlyValues: {},
    allowVueOnlyValues: {},
    allowReactOnlyTypes: {},
    allowVueOnlyTypes: {},
  },
];

export function compareExportPair(pair, reactSource, vueSource) {
  const r = extractBarrelExports(reactSource);
  const v = extractBarrelExports(vueSource);
  const errors = [];

  for (const spec of r.wildcards) {
    errors.push(`[${pair.name}] react barrel uses bare "export * from ${spec}" — list exports explicitly for parity checking`);
  }
  for (const spec of v.wildcards) {
    errors.push(`[${pair.name}] vue barrel uses bare "export * from ${spec}" — list exports explicitly for parity checking`);
  }

  const checkDiff = (kind, setA, setB, labelA, labelB, allowMap) => {
    const allow = allowMap ?? {};
    for (const sym of [...setA].sort()) {
      if (!setB.has(sym) && !(sym in allow)) {
        errors.push(`[${pair.name}] ${kind} "${sym}" is exported by ${labelA} but missing from ${labelB}`);
      }
    }
    for (const sym of Object.keys(allow)) {
      if (!setA.has(sym)) {
        errors.push(`[${pair.name}] stale allowlist entry "${sym}" (${labelA} ${kind}): symbol no longer exported`);
      } else if (setB.has(sym)) {
        errors.push(`[${pair.name}] stale allowlist entry "${sym}" (${labelA} ${kind}): now mirrored in ${labelB} — remove from allowlist`);
      }
    }
  };

  checkDiff("value", r.values, v.values, "react", "vue", pair.allowReactOnlyValues);
  checkDiff("value", v.values, r.values, "vue", "react", pair.allowVueOnlyValues);
  checkDiff("type", r.types, v.types, "react", "vue", pair.allowReactOnlyTypes);
  checkDiff("type", v.types, r.types, "vue", "react", pair.allowVueOnlyTypes);

  return { errors, reactCounts: { values: r.values.size, types: r.types.size }, vueCounts: { values: v.values.size, types: v.types.size } };
}

export function checkAllExports({ root = repoRoot, pairs = EXPORT_PAIRS } = {}) {
  const allErrors = [];
  const results = [];
  for (const pair of pairs) {
    const reactSrc = readFileSync(resolve(root, pair.react), "utf8");
    const vueSrc = readFileSync(resolve(root, pair.vue), "utf8");
    const res = compareExportPair(pair, reactSrc, vueSrc);
    allErrors.push(...res.errors);
    results.push({ name: pair.name, ...res });
  }
  return { ok: allErrors.length === 0, results, errors: allErrors };
}

const resolveEntryUrl = (p) => {
  try {
    return pathToFileURL(realpathSync(p)).href;
  } catch {
    return pathToFileURL(resolve(p)).href;
  }
};
const isMainModule =
  process.argv[1] && import.meta.url === resolveEntryUrl(process.argv[1]);

if (isMainModule) {
  const res = checkAllExports();
  if (!res.ok) {
    for (const err of res.errors) console.error(`[check:exports] ERROR: ${err}`);
    process.exit(1);
  }
  const summary = res.results
    .map((r) => `${r.name}: react(${r.reactCounts.values}v/${r.reactCounts.types}t) ↔ vue(${r.vueCounts.values}v/${r.vueCounts.types}t)`)
    .join(", ");
  console.log(`Export parity check passed (${summary}).`);
}
