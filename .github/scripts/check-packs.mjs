#!/usr/bin/env node
/**
 * Verify packed npm tarballs for every publishable package under `packages/*`.
 *
 * Runs read-only (`--config.ignore-scripts=true` so `prepack` never mutates
 * tracked READMEs during a verification check) and in parallel across packages:
 *   1. Every declared `main`, `module`, `types`, `bin`, `exports`, and
 *      `typesVersions` target exists in the tarball (`package/<path>`), plus
 *      `README.md`.
 *   2. The packed `package.json` contains no leftover `workspace:` specifiers
 *      in `dependencies`, `optionalDependencies`, or `peerDependencies`.
 *   3. No test files (`*.test.*`, `*.spec.*`) leaked into the tarball.
 *
 * Usage:
 *   node .github/scripts/check-packs.mjs
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..", "..");

function normalizeRelPath(p) {
  return p.replace(/^\.\//, "").replace(/^\/+/, "");
}

export function collectDeclaredEntryPaths(manifest) {
  const paths = new Set();
  for (const field of ["main", "module", "types"]) {
    if (typeof manifest[field] === "string" && manifest[field].trim()) {
      paths.add(normalizeRelPath(manifest[field].trim()));
    }
  }
  if (typeof manifest.bin === "string" && manifest.bin.trim()) {
    paths.add(normalizeRelPath(manifest.bin.trim()));
  } else if (manifest.bin && typeof manifest.bin === "object") {
    for (const v of Object.values(manifest.bin)) {
      if (typeof v === "string" && v.trim()) paths.add(normalizeRelPath(v.trim()));
    }
  }
  const walkExports = (node) => {
    if (typeof node === "string") {
      if (node.trim() && !node.includes("*")) {
        paths.add(normalizeRelPath(node.trim()));
      }
      return;
    }
    if (node && typeof node === "object") {
      for (const v of Object.values(node)) walkExports(v);
    }
  };
  if (manifest.exports) walkExports(manifest.exports);
  if (manifest.typesVersions && typeof manifest.typesVersions === "object") {
    for (const map of Object.values(manifest.typesVersions)) {
      if (!map || typeof map !== "object") continue;
      for (const targets of Object.values(map)) {
        if (!Array.isArray(targets)) continue;
        for (const t of targets) {
          if (typeof t === "string" && t.trim() && !t.includes("*")) {
            paths.add(normalizeRelPath(t.trim()));
          }
        }
      }
    }
  }
  return [...paths].sort();
}

export function validateTarballInventory(pkgName, packedManifest, tarEntries) {
  const errors = [];
  const normalizedEntries = new Set(
    tarEntries
      .map((e) => e.replace(/^\.\//, ""))
      .filter(Boolean),
  );

  for (const rel of collectDeclaredEntryPaths(packedManifest)) {
    const expected = `package/${rel}`;
    if (!normalizedEntries.has(expected)) {
      errors.push(`${pkgName}: missing declared entry "${rel}" in packed tarball`);
    }
  }

  if (!normalizedEntries.has("package/README.md")) {
    errors.push(`${pkgName}: missing README.md in packed tarball`);
  }

  for (const depField of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    const deps = packedManifest[depField];
    if (!deps || typeof deps !== "object") continue;
    for (const [dep, spec] of Object.entries(deps)) {
      if (typeof spec === "string" && spec.startsWith("workspace:")) {
        errors.push(`${pkgName}: unresolved workspace specifier in ${depField} "${dep}": "${spec}"`);
      }
    }
  }

  for (const entry of normalizedEntries) {
    if (/\.(test|spec)\.(?:d\.)?[cm]?[jt]sx?$/.test(entry)) {
      errors.push(`${pkgName}: test file leaked into tarball: ${entry}`);
    }
  }

  return errors;
}

export async function checkAllPublishablePacks({ root = repoRoot } = {}) {
  const packagesRoot = resolve(root, "packages");
  const pkgDirs = readdirSync(packagesRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => ({ slug: d.name, dir: resolve(packagesRoot, d.name) }))
    .filter(({ dir }) => existsSync(join(dir, "package.json")))
    .filter(({ dir }) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).private !== true)
    .sort((a, b) => a.slug.localeCompare(b.slug));

  const tempDir = mkdtempSync(join(tmpdir(), "polycss-check-packs-"));
  const allErrors = [];

  try {
    const checked = await Promise.all(
      pkgDirs.map(async ({ slug, dir }) => {
        const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
        const pkgName = manifest.name || dir;
        const pkgOut = join(tempDir, slug);
        mkdirSync(pkgOut, { recursive: true });
        await execFileAsync(
          "pnpm",
          ["--config.ignore-scripts=true", "--dir", dir, "pack", "--pack-destination", pkgOut],
          { cwd: root, maxBuffer: 16 * 1024 * 1024 },
        );
        const created = readdirSync(pkgOut).filter((f) => f.endsWith(".tgz"));
        if (created.length !== 1) {
          const msg = `${pkgName}: expected 1 tarball, created ${created.length}`;
          return { name: pkgName, files: 0, entries: 0, ok: false, errors: [msg] };
        }
        const tarball = join(pkgOut, created[0]);
        const [{ stdout: tarListOut }, { stdout: packedPkgJson }] = await Promise.all([
          execFileAsync("tar", ["-tzf", tarball], { maxBuffer: 16 * 1024 * 1024 }),
          execFileAsync("tar", ["-xOzf", tarball, "package/package.json"], { maxBuffer: 16 * 1024 * 1024 }),
        ]);
        const tarList = tarListOut.split("\n").filter(Boolean);
        const packedManifest = JSON.parse(packedPkgJson);
        const errors = validateTarballInventory(pkgName, packedManifest, tarList);
        return {
          name: pkgName,
          files: tarList.length,
          entries: collectDeclaredEntryPaths(packedManifest).length,
          ok: errors.length === 0,
          errors,
        };
      }),
    );

    for (const item of checked) allErrors.push(...item.errors);
    return {
      ok: allErrors.length === 0,
      checked: checked.map(({ errors: _e, ...rest }) => rest),
      errors: allErrors,
    };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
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
  const result = await checkAllPublishablePacks();
  for (const pkg of result.checked) {
    console.log(`[check:packs] ${pkg.ok ? "OK" : "FAIL"} ${pkg.name} (${pkg.entries} entries, ${pkg.files} files)`);
  }
  if (!result.ok) {
    for (const err of result.errors) console.error(`[check:packs] ERROR: ${err}`);
    process.exit(1);
  }
  console.log(`Pack check passed (${result.checked.length} publishable packages).`);
}
