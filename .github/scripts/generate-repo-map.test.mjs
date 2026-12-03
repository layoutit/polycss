import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  generateRepoMapMarkdown,
  runRepoMap,
  validateCodeAnchors,
  validateWorkspaceAliases,
} from "./generate-repo-map.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..", "..");

function makeFakeRepo(files) {
  const root = mkdtempSync(resolve(tmpdir(), "polycss-repo-map-test-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = resolve(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
  }
  return root;
}

test("validateWorkspaceAliases passes on the real repository", () => {
  assert.deepEqual(validateWorkspaceAliases(repoRoot), []);
});

test("validateWorkspaceAliases fails closed on missing export, missing file, bad order, and tsconfig drift", () => {
  const root = makeFakeRepo({
    "packages/core/package.json": JSON.stringify({
      name: "@layoutit/polycss-core",
      exports: {
        ".": { import: "./dist/index.js" },
        "./three": { import: "./dist/three.js" },
      },
    }),
    "packages/core/src/index.ts": "export const a = 1;\n",
    "website/tsconfig.json": JSON.stringify({
      compilerOptions: {
        paths: {
          "@layoutit/polycss-core": ["packages/core/src/wrong.ts"],
        },
      },
    }),
  });

  try {
    // 1. Missing subpath export + tsconfig drift
    const missing = validateWorkspaceAliases(root, {
      "@layoutit/polycss-core": "core/src/index.ts",
    });
    assert.ok(missing.some((v) => v.includes('missing exported subpath "@layoutit/polycss-core/three"')));
    assert.ok(missing.some((v) => v.includes('website/tsconfig.json: paths["@layoutit/polycss-core"]')));

    // 2. Bad ordering (root before subpath) + missing source file
    const badOrder = validateWorkspaceAliases(root, {
      "@layoutit/polycss-core": "core/src/index.ts",
      "@layoutit/polycss-core/three": "core/src/three/index.ts",
    });
    assert.ok(badOrder.some((v) => v.includes("must be listed before root")));
    assert.ok(badOrder.some((v) => v.includes("points to missing source")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("validateCodeAnchors passes on the real repository and catches missing files/symbols", () => {
  assert.deepEqual(validateCodeAnchors(repoRoot), []);

  const emptyRoot = makeFakeRepo({});
  try {
    const missing = validateCodeAnchors(emptyRoot);
    assert.ok(missing.length > 0);
    assert.ok(missing.every((v) => v.includes("repo-map anchor missing file")));
  } finally {
    rmSync(emptyRoot, { recursive: true, force: true });
  }
});

test("generateRepoMapMarkdown is deterministic and check mode passes when in sync", () => {
  const first = generateRepoMapMarkdown(repoRoot);
  const second = generateRepoMapMarkdown(repoRoot);
  assert.equal(first, second);
  assert.ok(first.includes("## 1. Packages & Entry Points"));
  assert.ok(first.includes("## 5. Mutable Runtime State Containers & Invariants"));
  assert.ok(first.includes("## 6. Verification Gate Coverage Matrix"));

  const check = runRepoMap({ root: repoRoot, check: true });
  assert.equal(check.ok, true, check.violations.join("\n"));
});
