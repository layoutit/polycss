#!/usr/bin/env node
/**
 * Bump every publishable package under `packages/*` in lockstep.
 *
 * Usage:
 *   node .github/scripts/bump-versions.mjs <patch|minor|major>
 *
 * Reads the current version from every non-private package (refusing to bump
 * if they have drifted out of lockstep), applies the requested semver bump,
 * writes the new version back with a regex (preserving formatting), and prints
 * the new version to stdout (also exporting NEXT_VERSION / version when
 * GITHUB_ENV / GITHUB_OUTPUT are set).
 */
import {
  appendFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const defaultPackagesRoot = resolve(__dirname, "..", "..", "packages");
const VERSION_RE = /^(\s*"version":\s*")(\d+)\.(\d+)\.(\d+)(")/m;

export function bumpVersions({
  packagesRoot = defaultPackagesRoot,
  bump,
  env = process.env,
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

  const next =
    bump === "major" ? `${base.maj + 1}.0.0`
    : bump === "minor" ? `${base.maj}.${base.min + 1}.0`
    : `${base.maj}.${base.min}.${base.pat + 1}`;

  for (const p of parsed) {
    writeFileSync(p.file, p.src.replace(VERSION_RE, `$1${next}$5`));
  }

  if (env.GITHUB_ENV) {
    appendFileSync(env.GITHUB_ENV, `NEXT_VERSION=${next}\n`);
  }
  if (env.GITHUB_OUTPUT) {
    appendFileSync(env.GITHUB_OUTPUT, `version=${next}\n`);
  }

  return { previous: base.version, next, updated: packages };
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
  try {
    const res = bumpVersions({ bump: process.argv[2] });
    console.log(`bumped ${res.previous} -> ${res.next}`);
  } catch (err) {
    console.error(err?.message ?? err);
    process.exit(1);
  }
}
