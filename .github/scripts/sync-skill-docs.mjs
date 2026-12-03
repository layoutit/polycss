/**
 * Publishes the skill tree owned by `packages/skills` to the website.
 *
 * `packages/skills/skill/` is the single source of truth — it is what
 * `npx @layoutit/polycss-skills` installs. The website serves the same bytes so
 * an agent that cannot run npx can fetch them:
 *
 *   website/public/skill/**   — the tree verbatim, relative links intact
 *   website/public/skill.md   — the long-standing entry-point URL, with
 *                               `docs/x.md` links rewritten to `/skill/docs/x.md`
 *                               because it is served one level up from the tree
 *
 * Run with `--check` in CI to fail on drift instead of writing.
 */
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isDirectRun } from "./is-direct-run.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sourceDir = resolve(repoRoot, "packages/skills/skill");
const treeDir = resolve(repoRoot, "website/public/skill");
const entryFile = resolve(repoRoot, "website/public/skill.md");

const checkOnly = process.argv.includes("--check");

const fail = (message) => {
  console.error(`[sync-skill-docs] ${message}`);
  process.exit(1);
};

export function listFiles(dir, prefix = "") {
  const out = [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const rel = prefix ? posix.join(prefix, entry.name) : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(join(dir, entry.name), rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

/**
 * `website/public/skill.md` sits one directory above `website/public/skill/`,
 * so its relative doc links would 404. Rewrite them to site-absolute paths.
 */
export function rewriteEntryLinks(text) {
  return text.replace(/\]\(docs\//g, "](/skill/docs/");
}

const toNative = (rel) => rel.split("/").join(sep);
const readOrNull = (path) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
};

export function syncSkillDocs({
  sourceDir: src = sourceDir,
  treeDir: tree = treeDir,
  entryFile: entry = entryFile,
  root = repoRoot,
  checkOnly: check = checkOnly,
} = {}) {
  const files = listFiles(src);
  if (!files.includes("SKILL.md")) {
    throw new Error(`${relative(root, src)} has no SKILL.md — refusing to run`);
  }

  const drifted = [];
  let written = 0;

  const write = (path, next) => {
    if (readOrNull(path) === next) return;
    if (check) {
      drifted.push(relative(root, path));
      return;
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, next);
    written += 1;
  };

  for (const rel of files) {
    write(join(tree, toNative(rel)), readFileSync(join(src, toNative(rel)), "utf8"));
  }

  write(entry, rewriteEntryLinks(readFileSync(join(src, "SKILL.md"), "utf8")));

  // Files the skill no longer ships must not linger on the website, or an agent
  // fetching by URL keeps reading a doc the package dropped.
  const shipped = new Set(files);
  for (const rel of listFiles(tree)) {
    if (shipped.has(rel)) continue;
    const path = join(tree, toNative(rel));
    if (check) {
      drifted.push(`${relative(root, path)} (stale)`);
      continue;
    }
    rmSync(path, { force: true });
    written += 1;
  }

  return { ok: drifted.length === 0, drifted, written, files };
}

function main() {
  let result;
  try {
    result = syncSkillDocs();
  } catch (err) {
    fail(err?.message ?? String(err));
  }

  if (checkOnly) {
    if (!result.ok) {
      console.error(
        `[sync-skill-docs] website skill copy is stale:\n  ${result.drifted.join("\n  ")}\n` +
          "Edit packages/skills/skill/, then run `pnpm sync:skill`.",
      );
      process.exit(1);
    }
    console.log("[sync-skill-docs] website skill copy is up to date");
    return;
  }

  console.log(
    `[sync-skill-docs] ${result.written} file${result.written === 1 ? "" : "s"} updated from ${result.files.length} skill file${result.files.length === 1 ? "" : "s"}`,
  );
}

if (isDirectRun(import.meta.url)) main();
