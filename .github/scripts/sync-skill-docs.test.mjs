import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { listFiles, rewriteEntryLinks, syncSkillDocs } from "./sync-skill-docs.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");
const script = join(here, "sync-skill-docs.mjs");

const temps = [];
after(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});
const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), "skill-docs-"));
  temps.push(dir);
  return dir;
};

test("listFiles returns sorted POSIX paths and skips directories", () => {
  const dir = tmp();
  mkdirSync(join(dir, "docs"));
  writeFileSync(join(dir, "SKILL.md"), "a");
  writeFileSync(join(dir, "docs", "b.md"), "b");
  writeFileSync(join(dir, "docs", "a.md"), "a");

  assert.deepEqual(listFiles(dir), ["SKILL.md", "docs/a.md", "docs/b.md"]);
});

test("listFiles tolerates a missing directory", () => {
  assert.deepEqual(listFiles(join(tmp(), "nope")), []);
});

test("rewriteEntryLinks makes doc links site-absolute", () => {
  assert.equal(
    rewriteEntryLinks("see [x](docs/lighting.md) and [y](docs/shadows.md)"),
    "see [x](/skill/docs/lighting.md) and [y](/skill/docs/shadows.md)",
  );
});

test("rewriteEntryLinks leaves other links alone", () => {
  const input = "[a](https://polycss.com) [b](/skill/docs/x.md) [c](./docs/x.md) `docs/x.md`";
  assert.equal(rewriteEntryLinks(input), input);
});

test("--check exits 0 on a synced tree", () => {
  // The committed website copy must already match the package source.
  execFileSync(process.execPath, [script, "--check"], { cwd: repoRoot, stdio: "pipe" });
});

test("--check fails and writes nothing when the website copy drifts", () => {
  const dir = tmp();
  const sourceDir = join(dir, "skill");
  const treeDir = join(dir, "public/skill");
  const entryFile = join(dir, "public/skill.md");
  mkdirSync(join(sourceDir, "docs"), { recursive: true });
  writeFileSync(join(sourceDir, "SKILL.md"), "see [a](docs/a.md)\n");
  writeFileSync(join(sourceDir, "docs/a.md"), "hello\n");

  const synced = syncSkillDocs({ sourceDir, treeDir, entryFile, root: dir, checkOnly: false });
  assert.equal(synced.ok, true);

  const target = join(treeDir, "SKILL.md");
  writeFileSync(target, "drifted\n");
  const checked = syncSkillDocs({ sourceDir, treeDir, entryFile, root: dir, checkOnly: true });
  assert.equal(checked.ok, false);
  assert.ok(checked.drifted.some((p) => p.endsWith("SKILL.md")));
  // --check must never repair what it reports.
  assert.equal(readFileSync(target, "utf8"), "drifted\n");
});

test("--check reports a file the skill no longer ships", () => {
  const dir = tmp();
  const sourceDir = join(dir, "skill");
  const treeDir = join(dir, "public/skill");
  const entryFile = join(dir, "public/skill.md");
  mkdirSync(join(sourceDir, "docs"), { recursive: true });
  writeFileSync(join(sourceDir, "SKILL.md"), "skill\n");
  writeFileSync(join(sourceDir, "docs/a.md"), "a\n");

  syncSkillDocs({ sourceDir, treeDir, entryFile, root: dir, checkOnly: false });
  writeFileSync(join(treeDir, "docs/__stale__.md"), "gone\n");

  const checked = syncSkillDocs({ sourceDir, treeDir, entryFile, root: dir, checkOnly: true });
  assert.equal(checked.ok, false);
  assert.ok(checked.drifted.some((p) => /__stale__\.md \(stale\)$/.test(p)));
});
