#!/usr/bin/env node
/**
 * Bundle and run TypeScript unit tests under `website/tests/*.test.ts`
 * using the workspace's `esbuild` + `node --test` (zero extra deps).
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { createWorkspaceSourceAliases } from "../../packages/workspace-aliases.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const websiteRoot = resolve(__dirname, "..");
const testsDir = join(websiteRoot, "tests");

function collectTestFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectTestFiles(full, out);
    else if (entry.name.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

const entryPoints = collectTestFiles(testsDir).sort();

if (entryPoints.length === 0) {
  console.error("[website:test:unit] No *.test.ts files found under website/tests/");
  process.exit(1);
}

const outDir = mkdtempSync(join(tmpdir(), "polycss-website-unit-"));
try {
  await build({
    entryPoints,
    outdir: outDir,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    outExtension: { ".js": ".mjs" },
    alias: createWorkspaceSourceAliases(),
    external: ["node:*"],
    logLevel: "warning",
  });
  const built = readdirSync(outDir)
    .filter((name) => name.endsWith(".mjs"))
    .sort()
    .map((name) => join(outDir, name));
  execFileSync(process.execPath, ["--test", ...built], { stdio: "inherit" });
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
