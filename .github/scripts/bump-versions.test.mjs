import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertSemverCompatibleWithExports, bumpVersions } from "./bump-versions.mjs";

function makeWorkspace(pkgs) {
  const dir = mkdtempSync(join(tmpdir(), "polycss-bump-test-"));
  for (const [name, content] of Object.entries(pkgs)) {
    const p = join(dir, name);
    mkdirSync(p, { recursive: true });
    writeFileSync(join(p, "package.json"), content);
  }
  return dir;
}

test("bumpVersions bumps publishable packages in lockstep, skips private, preserves formatting, and writes GitHub env/output", () => {
  const dir = makeWorkspace({
    core: '{\n  "name": "@layoutit/core",\n  "version": "0.2.11",\n  "keywords": ["a", "b"]\n}\n',
    react: '{\n  "name": "@layoutit/react",\n  "version": "0.2.11"\n}\n',
    domformat: '{\n  "name": "@layoutit/domformat",\n  "version": "0.0.0",\n  "private": true\n}\n',
  });
  const ghEnv = join(dir, "gh.env");
  const ghOut = join(dir, "gh.out");
  try {
    const res = bumpVersions({
      packagesRoot: dir,
      bump: "patch",
      env: { GITHUB_ENV: ghEnv, GITHUB_OUTPUT: ghOut },
    });
    assert.equal(res.previous, "0.2.11");
    assert.equal(res.next, "0.2.12");
    assert.equal(res.updated.length, 2);

    const coreJson = readFileSync(join(dir, "core/package.json"), "utf8");
    assert.match(coreJson, /"version": "0\.2\.12"/);
    assert.match(coreJson, /"keywords": \["a", "b"\]/);
    assert.match(readFileSync(join(dir, "react/package.json"), "utf8"), /"version": "0\.2\.12"/);
    assert.match(readFileSync(join(dir, "domformat/package.json"), "utf8"), /"version": "0\.0\.0"/);
    assert.equal(readFileSync(ghEnv, "utf8"), "NEXT_VERSION=0.2.12\n");
    assert.equal(readFileSync(ghOut, "utf8"), "version=0.2.12\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bumpVersions supports minor and major bumps", () => {
  const dir = makeWorkspace({
    a: '{\n  "name": "a",\n  "version": "1.2.3"\n}\n',
  });
  try {
    assert.equal(bumpVersions({ packagesRoot: dir, bump: "minor", env: {} }).next, "1.3.0");
    assert.equal(bumpVersions({ packagesRoot: dir, bump: "major", env: {} }).next, "2.0.0");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bumpVersions fails closed on invalid bump or drifted package versions", () => {
  const dir = makeWorkspace({
    a: '{\n  "name": "a",\n  "version": "0.2.11"\n}\n',
    b: '{\n  "name": "b",\n  "version": "0.2.10"\n}\n',
  });
  try {
    assert.throws(() => bumpVersions({ packagesRoot: dir, bump: "prerelease", env: {} }), /Invalid bump/);
    assert.throws(() => bumpVersions({ packagesRoot: dir, bump: "patch", env: {} }), /out of lockstep/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("assertSemverCompatibleWithExports fails closed on removed exports for patch on 0.x and minor on 1.x+", () => {
  const barrels = ["packages/core/src/index.ts"];
  const readAtTag = () => 'export { keep, removedFn } from "./a";\nexport type { RemovedType } from "./a";\n';
  const readCurrent = () => 'export { keep } from "./a";\n';

  assert.throws(
    () =>
      assertSemverCompatibleWithExports({
        previousVersion: "0.2.11",
        bump: "patch",
        barrels,
        readAtTag,
        readCurrent,
      }),
    /requires "minor" bump[\s\S]*removedFn[\s\S]*RemovedType/,
  );

  // 0.x minor bump allows breaking export removals.
  assert.deepEqual(
    assertSemverCompatibleWithExports({
      previousVersion: "0.2.11",
      bump: "minor",
      barrels,
      readAtTag,
      readCurrent,
    }),
    [],
  );

  // 1.x+ requires major bump for removed exports.
  assert.throws(
    () =>
      assertSemverCompatibleWithExports({
        previousVersion: "1.2.0",
        bump: "minor",
        barrels,
        readAtTag,
        readCurrent,
      }),
    /requires "major" bump/,
  );

  assert.deepEqual(
    assertSemverCompatibleWithExports({
      previousVersion: "1.2.0",
      bump: "major",
      barrels,
      readAtTag,
      readCurrent,
    }),
    [],
  );
});
