import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../..");

function collectStringLiterals(block) {
  const out = [];
  for (const m of block.matchAll(/"([^"]+)"/g)) out.push(m[1]);
  return out;
}

function collectAttributeReads(src) {
  const reads = new Set();
  for (const m of src.matchAll(
    /(?:getAttribute|hasAttribute|numAttr|strAttr|parseVec3Attr)\(\s*(?:this|el)?\s*,?\s*"([^"]+)"/g,
  )) {
    reads.add(m[1]);
  }
  return [...reads].sort();
}

test("every custom element observes every attribute it reads (per-file and per-shape-class)", () => {
  const elementsDir = join(repoRoot, "packages/polycss/src/elements");
  const files = readdirSync(elementsDir)
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .sort();

  const missing = [];
  for (const file of files) {
    const src = readFileSync(join(elementsDir, file), "utf8");
    const reads = collectAttributeReads(src);
    if (reads.length === 0) continue;

    // Resolve top-level const string arrays referenced via `...CONST_NAME`.
    const constArrays = new Map();
    for (const m of src.matchAll(/const\s+([A-Z0-9_]+)\s*=\s*\[([\s\S]*?)\]\s*(?:as\s+const)?;/g)) {
      constArrays.set(m[1], collectStringLiterals(m[2]));
    }

    const expandArrayExpr = (expr) => {
      const out = new Set(collectStringLiterals(expr));
      for (const spread of expr.matchAll(/\.\.\.([A-Z0-9_]+)/g)) {
        for (const item of constArrays.get(spread[1]) ?? []) out.add(item);
      }
      return out;
    };

    const classMatches = [...src.matchAll(/export\s+class\s+(\w+)\s+extends\s+(\w+)\s*\{/g)];
    if (classMatches.length > 1) {
      // Multi-class file (e.g. PolyShapeElements.ts): check each concrete class
      // against both base-class attribute reads and its own body reads.
      const firstClassStart = classMatches[0].index;
      const baseClassReads = collectAttributeReads(src.slice(0, firstClassStart));
      for (let i = 0; i < classMatches.length; i += 1) {
        const clsName = classMatches[i][1];
        const start = classMatches[i].index;
        const end = i + 1 < classMatches.length ? classMatches[i + 1].index : src.length;
        const body = src.slice(start, end);
        const obsMatch = body.match(/observedAttributes[\s\S]*?return\s*\[([\s\S]*?)\]/);
        const observed = obsMatch ? expandArrayExpr(obsMatch[1]) : new Set();
        const classReads = [...new Set([...baseClassReads, ...collectAttributeReads(body)])];
        for (const attr of classReads) {
          if (!observed.has(attr)) {
            missing.push(`${file} (${clsName}): reads "${attr}" without observing it`);
          }
        }
      }
      continue;
    }

    const observed = new Set();
    for (const m of src.matchAll(/observedAttributes[\s\S]*?return\s*\[([\s\S]*?)\]/g)) {
      for (const item of expandArrayExpr(m[1])) observed.add(item);
    }
    for (const [name, items] of constArrays) {
      if (name.includes("OBSERVED")) {
        for (const item of items) observed.add(item);
      }
    }
    for (const attr of reads) {
      if (!observed.has(attr)) {
        missing.push(`${file}: reads "${attr}" without observing it`);
      }
    }
  }

  assert.deepEqual(missing, [], `Unobserved custom-element attributes:\n${missing.join("\n")}`);
});

test("packages/core/src/index.ts Part 2 morph-pin comment matches packages/morph/src runtime imports", () => {
  const morphSrcDir = join(repoRoot, "packages/morph/src");
  const morphRuntimeImports = new Set();

  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
        const src = readFileSync(full, "utf8");
        for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']@layoutit\/polycss-core["']/g)) {
          for (const rawSpec of m[1].split(",")) {
            const spec = rawSpec.trim();
            if (!spec || spec.startsWith("type ")) continue;
            const imported = spec.split(/\s+as\s+/)[0].trim();
            if (imported) morphRuntimeImports.add(imported);
          }
        }
      }
    }
  };
  walk(morphSrcDir);

  const coreIndex = readFileSync(join(repoRoot, "packages/core/src/index.ts"), "utf8");
  const pinMatch = coreIndex.match(
    /\/\/ Morph-pinned runtime imports:\n((?:\/\/[^\n]*\n)+)/,
  );
  assert.ok(pinMatch, "packages/core/src/index.ts must list Morph-pinned runtime imports in Part 2");
  const documented = new Set(
    pinMatch[1]
      .replace(/\/\//g, "")
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean),
  );

  assert.deepEqual(
    [...documented].sort(),
    [...morphRuntimeImports].sort(),
    "Part 2 morph-pinned runtime imports comment drifted from packages/morph/src",
  );
});
