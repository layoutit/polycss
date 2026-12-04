import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");

const SPECIFIER_BARRELS = {
  "@layoutit/polycss-core": ["packages/core/src/index.ts"],
  "@layoutit/polycss-core/three": ["packages/core/src/three/index.ts"],
  "@layoutit/polycss": ["packages/polycss/src/index.ts", "packages/core/src/index.ts"],
  "@layoutit/polycss/runtime": ["packages/polycss/src/runtime.ts"],
  "@layoutit/polycss/elements": ["packages/polycss/src/elements/index.ts"],
  "@layoutit/polycss/three": ["packages/polycss/src/three.ts", "packages/core/src/three/index.ts"],
  "@layoutit/polycss-react": ["packages/react/src/index.ts"],
  "@layoutit/polycss-react/three": ["packages/react/src/three/index.ts"],
  "@layoutit/polycss-vue": ["packages/vue/src/index.ts"],
  "@layoutit/polycss-vue/three": ["packages/vue/src/three/index.ts"],
  "@layoutit/polycss-fonts": ["packages/fonts/src/index.ts"],
  "@layoutit/polycss-morph": ["packages/morph/src/index.ts"],
  "@layoutit/polycss-morph/prepare": ["packages/morph/src/prepare.ts"],
};

function resolveTsFile(baseFile, specifier) {
  const base = path.resolve(path.dirname(baseFile), specifier.replace(/\.js$/, ""));
  for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function parseExportedNames(filePath, visited = new Set()) {
  if (visited.has(filePath)) return new Set();
  visited.add(filePath);
  const source = fs.readFileSync(filePath, "utf8");
  const names = new Set();
  const stripped = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
  for (const match of stripped.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}/g)) {
    for (const part of match[1].split(",")) {
      const cleaned = part.trim().replace(/^type\s+/, "");
      if (!cleaned) continue;
      const pieces = cleaned.split(/\s+as\s+/);
      names.add((pieces[1] ?? pieces[0]).trim());
    }
  }
  for (const match of stripped.matchAll(
    /export\s+(?:declare\s+)?(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g,
  )) {
    names.add(match[1]);
  }
  for (const match of stripped.matchAll(/export\s+\*\s+from\s+["'](\.[^"']+)["']/g)) {
    const target = resolveTsFile(filePath, match[1]);
    if (target) {
      for (const name of parseExportedNames(target, visited)) names.add(name);
    }
  }
  return names;
}

function collectMarkdownFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectMarkdownFiles(full, out);
    else if (/\.(?:md|mdx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test("every @layoutit/polycss* import in READMEs, docs, and agent skill resolves against live barrels", () => {
  const exportMap = {};
  for (const [spec, relPaths] of Object.entries(SPECIFIER_BARRELS)) {
    const set = new Set();
    for (const rel of relPaths) {
      const abs = path.join(repoRoot, rel);
      assert.ok(fs.existsSync(abs), `missing barrel ${rel} for ${spec}`);
      for (const name of parseExportedNames(abs)) {
        set.add(name);
      }
    }
    exportMap[spec] = set;
  }

  const packagesDir = path.join(repoRoot, "packages");
  const pkgReadmes = fs
    .readdirSync(packagesDir)
    .filter((d) => d !== "domformat")
    .map((d) => path.join(packagesDir, d, "README.md"))
    .filter((f) => fs.existsSync(f));

  const docFiles = [
    path.join(repoRoot, "README.md"),
    ...pkgReadmes,
    ...collectMarkdownFiles(path.join(repoRoot, "packages/skills/skill")),
    ...collectMarkdownFiles(path.join(repoRoot, "website/src/content/docs")),
  ].sort();

  assert.ok(docFiles.length >= 25, `expected at least 25 doc/skill files, found ${docFiles.length}`);

  const errors = [];
  for (const absFile of docFiles) {
    const relFile = path.relative(repoRoot, absFile);
    const src = fs.readFileSync(absFile, "utf8");
    if (src.includes("@layoutit/polycss/internal")) {
      errors.push(`${relFile}: references private subpath "@layoutit/polycss/internal"`);
    }
    for (const match of src.matchAll(
      /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["'](@layoutit\/polycss[^"']*)["']/g,
    )) {
      const spec = match[2];
      const allowed = exportMap[spec];
      if (!allowed) {
        errors.push(`${relFile}: unknown specifier "${spec}"`);
        continue;
      }
      for (const part of match[1].split(",")) {
        const cleaned = part.trim().replace(/^type\s+/, "");
        if (!cleaned) continue;
        const sym = cleaned.split(/\s+as\s+/)[0].trim();
        if (!allowed.has(sym)) {
          errors.push(`${relFile}: "${sym}" is not exported by "${spec}"`);
        }
      }
    }
  }

  assert.deepEqual(errors, []);
});
