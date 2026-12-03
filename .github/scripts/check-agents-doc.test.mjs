import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..", "..");
const archDir = resolve(repoRoot, ".github", "architecture");
const MAX_AGENTS_BYTES = 20_000;

const STALE_REFERENCES = [
  "examples/fontcss",
  "mirror-lock.json",
  "check:mirrors --update",
  "bench/shadow-rubric.mjs",
  "bench/shadow-parametric.html",
  "bench/shadow-trace.html",
  'see "The agent skill" below',
  'see "Package READMEs" below',
  "recorded in this file",
];

function checkRelativeLinks(filePath) {
  const content = readFileSync(filePath, "utf8");
  const baseDir = dirname(filePath);
  const linkRe = /\[[^\]]+\]\(([^)#]*)(?:#[^)]*)?\)/g;
  const checked = [];
  let m;
  while ((m = linkRe.exec(content))) {
    const target = m[1].trim();
    if (!target || /^(https?:\/\/|mailto:)/.test(target)) continue;
    const abs = resolve(baseDir, target);
    assert.ok(existsSync(abs), `Broken relative link in ${filePath}: ${target}`);
    checked.push(target);
  }
  return { content, checked };
}

test("AGENTS.md stays under 20 KB so agent rule loaders do not truncate operational rules", () => {
  const content = readFileSync(resolve(repoRoot, "AGENTS.md"), "utf8");
  const bytes = Buffer.byteLength(content, "utf8");
  assert.ok(
    bytes <= MAX_AGENTS_BYTES,
    `AGENTS.md is ${bytes} bytes (budget <= ${MAX_AGENTS_BYTES} bytes). Move deep subsystem prose into .github/architecture/*.md.`,
  );
  for (const requiredHeading of [
    "## What this repo is",
    "## Cross-package discipline",
    "## Commits & PRs",
    "## Tests, visual gates & build",
  ]) {
    assert.ok(content.includes(requiredHeading), `AGENTS.md missing required section: ${requiredHeading}`);
  }
});

test("every relative markdown link in AGENTS.md and .github/architecture/*.md exists and contains no stale references", () => {
  const agents = checkRelativeLinks(resolve(repoRoot, "AGENTS.md"));
  assert.ok(agents.checked.length >= 4, `Expected >= 4 linked architecture files in AGENTS.md, found ${agents.checked.length}`);

  const archFiles = readdirSync(archDir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => resolve(archDir, f));
  assert.ok(archFiles.length >= 4, `Expected >= 4 architecture docs in .github/architecture, found ${archFiles.length}`);

  const allDocs = [
    { path: resolve(repoRoot, "AGENTS.md"), content: agents.content },
    ...archFiles.map((p) => ({ path: p, content: checkRelativeLinks(p).content })),
  ];

  for (const doc of allDocs) {
    for (const stale of STALE_REFERENCES) {
      assert.ok(
        !doc.content.includes(stale),
        `${doc.path} contains stale reference "${stale}"`,
      );
    }
  }
});
