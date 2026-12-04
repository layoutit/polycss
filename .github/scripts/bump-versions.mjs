#!/usr/bin/env node
/**
 * Bump every publishable package under `packages/*` in lockstep.
 *
 * Usage:
 *   node .github/scripts/bump-versions.mjs <patch|minor|major> [--dry-run]
 *
 * Reads the current version from every non-private package (refusing to bump
 * if they have drifted out of lockstep), fails closed if previously exported
 * public symbols were removed since `v<current>` on a non-breaking bump
 * (`patch` on 0.x, or `patch`/`minor` on >=1.0), applies the requested semver
 * bump, writes the new version back with a regex (preserving formatting), and
 * prints the new version to stdout (also exporting NEXT_VERSION / version when
 * GITHUB_ENV / GITHUB_OUTPUT are set).
 */
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { extractBarrelExports } from "./check-exports.mjs";
import { isDirectRun } from "./is-direct-run.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const defaultRepoRoot = resolve(__dirname, "..", "..");
const defaultPackagesRoot = resolve(defaultRepoRoot, "packages");
const VERSION_RE = /^(\s*"version":\s*")(\d+)\.(\d+)\.(\d+)(")/m;

export const PUBLIC_EXPORT_BARRELS = [
  "packages/core/src/index.ts",
  "packages/core/src/three/index.ts",
  "packages/polycss/src/index.ts",
  "packages/polycss/src/runtime.ts",
  "packages/polycss/src/three.ts",
  "packages/react/src/index.ts",
  "packages/react/src/three/index.ts",
  "packages/vue/src/index.ts",
  "packages/vue/src/three/index.ts",
  "packages/fonts/src/index.ts",
  "packages/morph/src/index.ts",
  "packages/morph/src/prepare/index.ts",
];

function gitShow(repoRoot, refSpec) {
  try {
    return execFileSync("git", ["show", refSpec], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

function gitTagExists(repoRoot, tag) {
  try {
    execFileSync("git", ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`], {
      cwd: repoRoot,
      stdio: ["ignore", "ignore", "ignore"],
    });
    return true;
  } catch {
    return false;
  }
}

export function findRemovedExportsSinceTag({
  repoRoot = defaultRepoRoot,
  baseTag,
  barrels = PUBLIC_EXPORT_BARRELS,
  readAtTag = (relPath) => gitShow(repoRoot, `${baseTag}:${relPath}`),
  readCurrent = (relPath) => {
    const abs = resolve(repoRoot, relPath);
    return existsSync(abs) ? readFileSync(abs, "utf8") : null;
  },
} = {}) {
  const removals = [];
  for (const barrel of barrels) {
    const baseSrc = readAtTag(barrel);
    if (baseSrc === null) continue;
    const baseExp = extractBarrelExports(baseSrc);
    const curSrc = readCurrent(barrel);
    const curExp = curSrc !== null
      ? extractBarrelExports(curSrc)
      : { values: new Set(), types: new Set() };
    const removedValues = [...baseExp.values].filter((v) => !curExp.values.has(v)).sort();
    const removedTypes = [...baseExp.types].filter((t) => !curExp.types.has(t)).sort();
    if (removedValues.length > 0 || removedTypes.length > 0) {
      removals.push({ barrel, removedValues, removedTypes });
    }
  }
  return removals;
}

export function assertSemverCompatibleWithExports({
  repoRoot = defaultRepoRoot,
  previousVersion,
  bump,
  baseTag = `v${previousVersion}`,
  barrels = PUBLIC_EXPORT_BARRELS,
  readAtTag,
  readCurrent,
} = {}) {
  const major = Number(String(previousVersion).split(".")[0]);
  const allowsBreaking = major === 0 ? bump !== "patch" : bump === "major";
  if (allowsBreaking) return [];
  if (!readAtTag && !gitTagExists(repoRoot, baseTag)) return [];

  const removals = findRemovedExportsSinceTag({
    repoRoot,
    baseTag,
    barrels,
    ...(readAtTag ? { readAtTag } : {}),
    ...(readCurrent ? { readCurrent } : {}),
  });
  if (removals.length > 0) {
    const requiredBump = major === 0 ? "minor" : "major";
    const summary = removals
      .map((r) => {
        const parts = [];
        if (r.removedValues.length > 0) {
          parts.push(`values(${r.removedValues.length}): ${r.removedValues.slice(0, 6).join(", ")}${r.removedValues.length > 6 ? ", ..." : ""}`);
        }
        if (r.removedTypes.length > 0) {
          parts.push(`types(${r.removedTypes.length}): ${r.removedTypes.slice(0, 6).join(", ")}${r.removedTypes.length > 6 ? ", ..." : ""}`);
        }
        return `  - ${r.barrel}: ${parts.join("; ")}`;
      })
      .join("\n");
    throw new Error(
      `Cannot run "${bump}" release from ${previousVersion}: public exports were removed since ${baseTag} (requires "${requiredBump}" bump):\n${summary}`,
    );
  }
  return [];
}

export function bumpVersions({
  packagesRoot = defaultPackagesRoot,
  repoRoot = defaultRepoRoot,
  bump,
  env = process.env,
  dryRun = false,
  checkExports = packagesRoot === defaultPackagesRoot,
} = {}) {
  if (!["patch", "minor", "major"].includes(bump)) {
    throw new Error(`Invalid bump "${bump}" (expected patch, minor, or major)`);
  }

  const packages = readdirSync(packagesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => resolve(packagesRoot, entry.name, "package.json"))
    .filter(existsSync)
    .filter((file) => JSON.parse(readFileSync(file, "utf8")).private !== true)
    .sort();

  if (packages.length === 0) {
    throw new Error(`Could not find any publishable packages under ${packagesRoot}`);
  }

  const parsed = packages.map((file) => {
    const src = readFileSync(file, "utf8");
    const m = src.match(VERSION_RE);
    if (!m) throw new Error(`Could not find a "version" field in ${file}`);
    return {
      file,
      src,
      version: `${m[2]}.${m[3]}.${m[4]}`,
      maj: Number(m[2]),
      min: Number(m[3]),
      pat: Number(m[4]),
    };
  });

  const base = parsed[0];
  const drifted = parsed.filter((p) => p.version !== base.version);
  if (drifted.length > 0) {
    const details = drifted.map((p) => `${p.file} (${p.version})`).join(", ");
    throw new Error(
      `Publishable packages are out of lockstep: expected ${base.version} (from ${base.file}), found ${details}`,
    );
  }

  if (checkExports) {
    assertSemverCompatibleWithExports({
      repoRoot,
      previousVersion: base.version,
      bump,
    });
  }

  const next =
    bump === "major" ? `${base.maj + 1}.0.0`
    : bump === "minor" ? `${base.maj}.${base.min + 1}.0`
    : `${base.maj}.${base.min}.${base.pat + 1}`;

  if (!dryRun) {
    for (const p of parsed) {
      writeFileSync(p.file, p.src.replace(VERSION_RE, `$1${next}$5`));
    }

    if (env.GITHUB_ENV) {
      appendFileSync(env.GITHUB_ENV, `NEXT_VERSION=${next}\n`);
    }
    if (env.GITHUB_OUTPUT) {
      appendFileSync(env.GITHUB_OUTPUT, `version=${next}\n`);
    }
  }

  return { previous: base.version, next, updated: packages, dryRun };
}

if (isDirectRun(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const dryRun = args.includes("--dry-run");
    const bump = args.find((a) => !a.startsWith("--"));
    const res = bumpVersions({ bump, dryRun });
    console.log(`${dryRun ? "[dry-run] " : ""}bumped ${res.previous} -> ${res.next}`);
  } catch (err) {
    console.error(err?.message ?? err);
    process.exit(1);
  }
}
