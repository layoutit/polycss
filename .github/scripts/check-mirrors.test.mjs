import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  existsSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

import {
  IDENTICAL_GROUPS,
  SYNC_SETS,
  baseFileHash,
  bindWaivers,
  checkCounterparts,
  checkIdenticalGroups,
  checkLaneParity,
  checkSetDeclarations,
  derivePairs,
  listLaneRootFiles,
  loadWaivers,
  partitionLanes,
  resolveBaseRef,
  resolveLane,
  run,
} from "./check-mirrors.mjs";

function makeRepo(files) {
  const root = mkdtempSync(join(tmpdir(), "mirror-check-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = resolve(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
  return root;
}

const LANE_FILES = {
  "packages/polycss/src/render/x.ts": "vanilla v1\n",
  "packages/react/src/scene/x.ts": "react v1\n",
  "packages/vue/src/scene/x.ts": "vue v1\n",
};

const LANE_SETS = [
  {
    name: "s",
    hint: "mirror it",
    files: Object.keys(LANE_FILES),
  },
];

function git(root, args) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

/** Fixture repo with a committed base and a synthetic `origin/main`. */
function makeGitRepo(files = LANE_FILES) {
  const root = makeRepo(files);
  mkdirSync(resolve(root, ".github"), { recursive: true });
  git(root, ["init", "--initial-branch", "main", "--quiet"]);
  git(root, ["config", "user.email", "t@example.com"]);
  git(root, ["config", "user.name", "T"]);
  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "base"]);
  git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
  git(root, ["checkout", "--quiet", "-b", "feature"]);
  return root;
}

function runFixture(root, argv = [], overrides = {}) {
  const out = [];
  const errs = [];
  const code = run(argv, {
    root,
    groups: [],
    sets: LANE_SETS,
    env: {},
    log: (message) => out.push(String(message)),
    error: (message) => errs.push(String(message)),
    ...overrides,
  });
  return { code, out: out.join("\n"), err: errs.join("\n") };
}

const edit = (root, rel, content) => writeFileSync(resolve(root, rel), content);
const cleanup = (root) => rmSync(root, { recursive: true, force: true });

/**
 * A waiver bound to the fixture's base commit. Every waiver must pin the
 * waived files' base content, so tests build it from the real hasher.
 */
function waiverEntry(root, { reason, files, expectedLanes }) {
  const baseHashes = {};
  for (const file of files) {
    baseHashes[file] = baseFileHash(root, "origin/main", file);
  }
  return { reason, files, expectedLanes, baseHashes };
}

const writeWaivers = (root, entries) =>
  writeFileSync(
    resolve(root, ".github", "mirror-waivers.json"),
    `${JSON.stringify(entries, null, 2)}\n`,
  );

test("identical groups pass when all copies match", () => {
  const root = makeRepo({ "a/x.ts": "same", "b/x.ts": "same" });
  const failures = checkIdenticalGroups(root, [
    { name: "x", files: ["a/x.ts", "b/x.ts"] },
  ]);
  assert.deepEqual(failures, []);
  cleanup(root);
});

test("identical groups fail on divergence and name the diverged copy", () => {
  const root = makeRepo({ "a/x.ts": "same", "b/x.ts": "changed" });
  const failures = checkIdenticalGroups(root, [
    { name: "x", files: ["a/x.ts", "b/x.ts"] },
  ]);
  assert.equal(failures.length, 1);
  assert.match(failures[0].reason, /b\/x\.ts/);
  cleanup(root);
});

test("identical groups fail on missing files", () => {
  const root = makeRepo({ "a/x.ts": "same" });
  const failures = checkIdenticalGroups(root, [
    { name: "x", files: ["a/x.ts", "b/x.ts"] },
  ]);
  assert.equal(failures.length, 1);
  assert.match(failures[0].reason, /missing/);
  cleanup(root);
});

test("configured groups and sets reference files that exist in this repo", () => {
  const repoRoot = resolve(import.meta.dirname, "..", "..");
  const missing = [];
  for (const file of [
    ...IDENTICAL_GROUPS.flatMap((g) => g.files),
    ...SYNC_SETS.flatMap((s) => s.files),
  ]) {
    if (!existsSync(resolve(repoRoot, file))) missing.push(file);
  }
  assert.deepEqual(missing, []);
});

test("lanes resolve from the owning renderer package", () => {
  assert.equal(resolveLane("packages/polycss/src/render/atlas/plan.ts"), "polycss");
  assert.equal(resolveLane("packages/react/src/scene/atlas/packing.ts"), "react");
  assert.equal(resolveLane("packages/vue/src/styles/styles.ts"), "vue");
  assert.equal(resolveLane("packages/core/src/index.ts"), null);
  assert.equal(resolveLane("bench/build.mjs"), null);

  const lanes = partitionLanes(LANE_SETS[0].files);
  assert.deepEqual([...lanes.keys()].sort(), ["polycss", "react", "vue"]);
});

test("lane parity fails when only one lane changed", () => {
  const { failures, waived } = checkLaneParity(LANE_SETS, [
    "packages/react/src/scene/x.ts",
  ]);
  assert.deepEqual(waived, []);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].set, "s");
  assert.deepEqual(failures[0].changed, ["react"]);
  assert.deepEqual(failures[0].unchanged.sort(), ["polycss", "vue"]);
});

test("lane parity passes when every lane changed", () => {
  const { failures } = checkLaneParity(LANE_SETS, LANE_SETS[0].files);
  assert.deepEqual(failures, []);
});

test("lane parity passes when nothing in the set changed", () => {
  const { failures, waived } = checkLaneParity(LANE_SETS, [
    "packages/core/src/index.ts",
    "website/src/pages/index.astro",
  ]);
  assert.deepEqual(failures, []);
  assert.deepEqual(waived, []);
});

test("an unscoped waiver no longer excuses the set", () => {
  const { failures, waived } = checkLaneParity(
    LANE_SETS,
    ["packages/react/src/scene/x.ts"],
    { s: { reason: "vanilla has no equivalent", files: null } },
  );
  assert.deepEqual(waived, []);
  assert.equal(failures.length, 1);
  assert.match(failures[0].note, /not scoped to specific files/);
});

test("a waiver without expectedLanes does not apply", () => {
  const { failures, waived } = checkLaneParity(
    LANE_SETS,
    ["packages/react/src/scene/x.ts"],
    { s: { reason: "r", files: ["packages/react/src/scene/x.ts"] } },
  );
  assert.deepEqual(waived, []);
  assert.equal(failures.length, 1);
  assert.match(failures[0].note, /expectedLanes/);
});

test("a file-scoped waiver excuses exactly the files it names", () => {
  const waivers = {
    s: {
      reason: "react caught up",
      files: ["packages/react/src/scene/x.ts"],
      expectedLanes: ["react"],
    },
  };
  const covered = checkLaneParity(
    LANE_SETS,
    ["packages/react/src/scene/x.ts"],
    waivers,
  );
  assert.deepEqual(covered.failures, []);
  assert.equal(covered.waived.length, 1);
  assert.deepEqual(covered.waived[0].expectedLanes, ["react"]);
});

test("a divergence outside the waived files still fails", () => {
  const sets = [
    {
      name: "s",
      hint: "mirror it",
      files: [
        ...LANE_SETS[0].files,
        "packages/react/src/scene/y.ts",
        "packages/vue/src/scene/y.ts",
      ],
    },
  ];
  const waivers = {
    s: {
      reason: "react caught up",
      files: ["packages/react/src/scene/x.ts"],
      expectedLanes: ["react"],
    },
  };
  const result = checkLaneParity(
    sets,
    ["packages/react/src/scene/x.ts", "packages/react/src/scene/y.ts"],
    waivers,
  );
  assert.deepEqual(result.waived, []);
  assert.equal(result.failures.length, 1);
  assert.deepEqual(result.failures[0].changedFiles, [
    "packages/react/src/scene/y.ts",
  ]);
  assert.match(result.failures[0].note, /does not name these diverging files/);
});

test("a lane pattern the waiver did not record still fails", () => {
  const waivers = {
    s: {
      reason: "react+vue caught up to vanilla",
      files: [
        "packages/react/src/scene/x.ts",
        "packages/vue/src/scene/x.ts",
      ],
      expectedLanes: ["react", "vue"],
    },
  };
  const both = checkLaneParity(
    LANE_SETS,
    ["packages/react/src/scene/x.ts", "packages/vue/src/scene/x.ts"],
    waivers,
  );
  assert.deepEqual(both.failures, []);
  assert.equal(both.waived.length, 1);

  // Same set, same waived files — but only ONE of the two lanes moved this
  // time. The waiver documented a different divergence and must not apply.
  const vueAlone = checkLaneParity(
    LANE_SETS,
    ["packages/vue/src/scene/x.ts"],
    waivers,
  );
  assert.deepEqual(vueAlone.waived, []);
  assert.equal(vueAlone.failures.length, 1);
  assert.match(vueAlone.failures[0].note, /records changed lane\(s\) react, vue/);
  assert.match(vueAlone.failures[0].note, /divergence is in lane\(s\) vue/);
});

test("waivers must be objects scoped to files with expected lanes", () => {
  const scoped = (extra) =>
    JSON.stringify({ s: { reason: "ok", files: ["a"], ...extra } });
  const root = makeRepo({
    "bare.json": JSON.stringify({ s: "whole set, forever" }),
    "empty.json": JSON.stringify({ s: "   " }),
    "noreason.json": JSON.stringify({ s: { files: ["a"], expectedLanes: ["vue"] } }),
    "nofiles.json": JSON.stringify({ s: { reason: "ok", expectedLanes: ["vue"] } }),
    "emptyfiles.json": JSON.stringify({
      s: { reason: "ok", files: [], expectedLanes: ["vue"] },
    }),
    "badfiles.json": JSON.stringify({
      s: { reason: "ok", files: [7], expectedLanes: ["vue"] },
    }),
    "nolanes.json": scoped({}),
    "badlane.json": scoped({ expectedLanes: ["svelte"] }),
    "good.json": JSON.stringify({
      s: { reason: "why", files: ["a"], expectedLanes: ["react", "vue"] },
    }),
  });
  const errorOf = (name) => loadWaivers(resolve(root, name)).errors[0];

  assert.match(errorOf("bare.json"), /unscoped whole-set waiver/);
  assert.match(errorOf("empty.json"), /unscoped whole-set waiver/);
  assert.match(errorOf("noreason.json"), /empty or missing "reason"/);
  assert.match(errorOf("nofiles.json"), /not scoped to specific files/);
  assert.match(errorOf("emptyfiles.json"), /not scoped to specific files/);
  assert.match(errorOf("badfiles.json"), /not scoped to specific files/);
  assert.match(errorOf("nolanes.json"), /no "expectedLanes"/);
  assert.match(errorOf("badlane.json"), /unknown lane\(s\) svelte/);

  const good = loadWaivers(resolve(root, "good.json"));
  assert.deepEqual(good.errors, []);
  assert.equal(good.waivers.s.reason, "why");
  assert.deepEqual(good.waivers.s.files, ["a"]);
  assert.deepEqual(good.waivers.s.expectedLanes, ["react", "vue"]);

  assert.deepEqual(loadWaivers(resolve(root, "absent.json")), {
    waivers: {},
    errors: [],
  });
  cleanup(root);
});

test("a bare-string waiver fails the run with a validation error", () => {
  const root = makeGitRepo();
  edit(root, "packages/react/src/scene/x.ts", "react v2\n");
  writeFileSync(
    resolve(root, ".github", "mirror-waivers.json"),
    `${JSON.stringify({ s: "react is catching up to vanilla" }, null, 2)}\n`,
  );

  const result = runFixture(root);
  assert.equal(result.code, 1);
  assert.match(result.err, /invalid mirror waivers/);
  assert.match(result.err, /unscoped whole-set waiver/);
  cleanup(root);
});

test("base resolution prefers --base, then GITHUB_BASE_REF, then origin/main, then local main", () => {
  const root = makeGitRepo();
  const head = git(root, ["rev-parse", "HEAD"]);

  assert.deepEqual(resolveBaseRef(root, ["--base", "origin/main"], {}), {
    base: head,
    source: "--base origin/main",
  });
  assert.match(
    resolveBaseRef(root, ["--base", "nope/nope"], {}).error,
    /cannot be resolved/,
  );
  assert.match(resolveBaseRef(root, ["--base"], {}).error, /without a ref/);
  assert.deepEqual(resolveBaseRef(root, [], { GITHUB_BASE_REF: "main" }), {
    base: head,
    source: "merge-base(HEAD, origin/main)",
  });
  assert.equal(resolveBaseRef(root, [], {}).source, "merge-base(HEAD, origin/main)");

  // Delete origin/main to exercise local main fallback.
  git(root, ["update-ref", "-d", "refs/remotes/origin/main"]);
  assert.deepEqual(resolveBaseRef(root, [], {}), {
    base: head,
    source: "merge-base(HEAD, main)",
  });
  cleanup(root);
});

test("a local run with no base and no remote skips loudly and exits 0", () => {
  const root = makeRepo(LANE_FILES);
  mkdirSync(resolve(root, ".github"), { recursive: true });

  const resolved = resolveBaseRef(root, [], {});
  assert.equal(resolved.skip, true);
  assert.match(resolved.reason, /no base ref could be resolved/);

  const result = runFixture(root);
  assert.equal(result.code, 0);
  assert.match(result.out, /MIRROR LANE CHECK SKIPPED/);
  assert.match(result.out, /NOT ENFORCED/);
  assert.match(result.out, /fetch-depth: 0/);
  assert.match(result.out, /--require-base/);
  cleanup(root);
});

test("an explicitly requested base that cannot be resolved is an error", () => {
  const root = makeGitRepo();

  const result = runFixture(root, ["--base", "does-not-exist"]);
  assert.equal(result.code, 1, "an unresolvable --base must never skip");
  assert.match(result.err, /lane check could not run/);
  assert.match(result.err, /does-not-exist/);
  assert.doesNotMatch(result.out, /SKIPPED/);
  cleanup(root);
});

test("--require-base turns an unresolvable base into an error", () => {
  const root = makeRepo(LANE_FILES);
  mkdirSync(resolve(root, ".github"), { recursive: true });

  assert.match(resolveBaseRef(root, ["--require-base"], {}).error, /no base ref/);

  const result = runFixture(root, ["--require-base"]);
  assert.equal(result.code, 1);
  assert.match(result.err, /lane check could not run/);
  assert.doesNotMatch(result.out, /SKIPPED/);
  cleanup(root);
});

test("a git diff failure against a resolved base is an error, not a skip", () => {
  const root = makeGitRepo();
  const head = git(root, ["rev-parse", "HEAD"]);
  const tree = git(root, ["rev-parse", "HEAD^{tree}"]);
  // The commit still resolves, but its tree is gone: `git diff` fails while
  // the base ref verifies. That must fail, not silently pass.
  rmSync(resolve(root, ".git", "objects", tree.slice(0, 2), tree.slice(2)), {
    force: true,
  });

  assert.equal(resolveBaseRef(root, ["--base", head], {}).base, head);
  const result = runFixture(root, ["--base", head]);
  assert.equal(result.code, 1);
  assert.match(result.err, /git diff.*failed/s);
  assert.doesNotMatch(result.out, /SKIPPED/);
  cleanup(root);
});

test("end to end: a single-lane change fails immediately without any hash lock", () => {
  const root = makeGitRepo();
  assert.equal(runFixture(root).code, 0, "clean tree passes");

  edit(root, "packages/react/src/scene/x.ts", "react v2\n");

  const result = runFixture(root);
  assert.equal(result.code, 1);
  assert.match(result.err, /lanes changed unevenly/);
  assert.match(result.err, /changed lane\(s\):\s+react/);
  assert.match(result.err, /unchanged lane\(s\):\s+polycss, vue/);
  cleanup(root);
});

test("end to end: changing every lane passes", () => {
  const root = makeGitRepo();
  edit(root, "packages/polycss/src/render/x.ts", "vanilla v2\n");
  edit(root, "packages/react/src/scene/x.ts", "react v2\n");
  edit(root, "packages/vue/src/scene/x.ts", "vue v2\n");

  const result = runFixture(root);
  assert.equal(result.code, 0);
  assert.match(result.out, /Mirror check passed/);
  cleanup(root);
});

test("end to end: an unchanged set passes without a waiver", () => {
  const root = makeGitRepo();
  const result = runFixture(root);
  assert.equal(result.code, 0);
  assert.doesNotMatch(result.out, /MIRROR WAIVER/);
  cleanup(root);
});

test("end to end: a waived set passes and echoes the reason loudly", () => {
  const root = makeGitRepo();
  edit(root, "packages/react/src/scene/x.ts", "react v2\n");
  writeWaivers(root, {
    s: waiverEntry(root, {
      reason: "react is catching up to vanilla",
      files: ["packages/react/src/scene/x.ts"],
      expectedLanes: ["react"],
    }),
  });

  const result = runFixture(root);
  assert.equal(result.code, 0);
  assert.match(result.out, /MIRROR WAIVER APPLIED: set "s"/);
  assert.match(result.out, /react is catching up to vanilla/);
  assert.match(result.out, /scoped to packages\/react\/src\/scene\/x\.ts/);
  cleanup(root);
});

test("end to end: a waiver does not cover a later, different divergence", () => {
  const root = makeGitRepo();
  writeWaivers(root, {
    s: waiverEntry(root, {
      reason: "react is catching up to vanilla",
      files: ["packages/react/src/scene/x.ts"],
      expectedLanes: ["react"],
    }),
  });
  edit(root, "packages/vue/src/scene/x.ts", "vue v2\n");

  const result = runFixture(root);
  assert.equal(result.code, 1);
  assert.doesNotMatch(result.out, /MIRROR WAIVER APPLIED/);
  assert.match(result.err, /lanes changed unevenly/);
  assert.match(result.err, /records changed lane\(s\) react/);
  cleanup(root);
});

test("end to end: an already-merged waiver warns without breaking main, while an invalid newly-added waiver fails closed", () => {
  const root = makeGitRepo();
  writeWaivers(root, {
    s: waiverEntry(root, {
      reason: "old waiver that already merged",
      files: ["packages/react/src/scene/x.ts"],
      expectedLanes: ["react"],
    }),
  });
  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "merge waiver"]);
  git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);

  // Push-to-main / unrelated PR with no divergence: warns instead of bricking main.
  const mergedResult = runFixture(root, ["--require-base"]);
  assert.equal(mergedResult.code, 0);
  assert.match(mergedResult.err, /MIRROR WAIVER IGNORED \(already merged at base/);

  // Newly modified waiver with mismatched baseHashes still fails closed even without divergence.
  writeWaivers(root, {
    s: {
      reason: "new waiver with wrong hash",
      files: ["packages/react/src/scene/x.ts"],
      expectedLanes: ["react"],
      baseHashes: { "packages/react/src/scene/x.ts": "0".repeat(64) },
    },
  });
  const invalidResult = runFixture(root, ["--require-base"]);
  assert.equal(invalidResult.code, 1);
  assert.match(invalidResult.err, /invalid or mismatched waiver/);
  cleanup(root);
});

test("a waiver naming an unknown set fails", () => {
  const root = makeGitRepo();
  writeFileSync(
    resolve(root, ".github", "mirror-waivers.json"),
    `${JSON.stringify(
      {
        "does-not-exist": {
          reason: "stale",
          files: ["packages/react/src/scene/x.ts"],
          expectedLanes: ["react"],
        },
      },
      null,
      2,
    )}\n`,
  );
  const result = runFixture(root);
  assert.equal(result.code, 1);
  assert.match(result.err, /waivers name sets that do not exist: does-not-exist/);
  cleanup(root);
});

test("committed waivers are valid, scoped, and name real sets", () => {
  const repoRoot = resolve(import.meta.dirname, "..", "..");
  const { waivers, errors } = loadWaivers(
    resolve(repoRoot, ".github", "mirror-waivers.json"),
  );
  assert.deepEqual(errors, []);
  const setsByName = new Map(SYNC_SETS.map((set) => [set.name, set]));
  for (const [name, waiver] of Object.entries(waivers)) {
    const set = setsByName.get(name);
    assert.notEqual(set, undefined, `unknown waived set: ${name}`);
    assert.equal(waiver.reason.length > 0, true);
    assert.equal(waiver.files.length > 0, true, `waiver "${name}" is unscoped`);
    for (const file of waiver.files) {
      assert.equal(
        set.files.includes(file),
        true,
        `waiver "${name}" names ${file}, which is not in the set`,
      );
    }
    for (const lane of waiver.expectedLanes) {
      assert.equal(
        set.files.some((file) => resolveLane(file) === lane),
        true,
        `waiver "${name}" expects lane ${lane}, which the set has no files in`,
      );
    }
  }
});

test("mesh-modules covers every react↔vue scene/mesh pair on both lanes", () => {
  const set = SYNC_SETS.find((entry) => entry.name === "mesh-modules");
  assert.notEqual(set, undefined, "the mesh-modules sync set must exist");

  const lanes = partitionLanes(set.files);
  assert.deepEqual([...lanes.keys()].sort(), ["react", "vue"]);

  const basename = (file) => file.split("/").pop().replace(/\.tsx?$/, "");
  assert.deepEqual(
    lanes.get("react").map(basename).sort(),
    lanes.get("vue").map(basename).sort(),
    "every react hook under scene/mesh must have its vue counterpart listed",
  );
  assert.equal(
    lanes.get("react").some((file) => file.endsWith("useReceiverShadows.tsx")),
    true,
  );
});

test("mesh-modules: a one-lane edit fails", () => {
  const meshSet = SYNC_SETS.find((entry) => entry.name === "mesh-modules");
  const root = makeGitRepo(
    Object.fromEntries(meshSet.files.map((file) => [file, `${file} v1\n`])),
  );
  const sets = [meshSet];
  const withMeshSet = { sets };

  assert.equal(runFixture(root, [], withMeshSet).code, 0, "clean tree passes");

  const reactFile = "packages/react/src/scene/mesh/useReceiverShadows.tsx";
  edit(root, reactFile, "react receiver shadows v2\n");

  const result = runFixture(root, [], withMeshSet);
  assert.equal(result.code, 1, "a vue-less react mesh change must fail");
  assert.match(result.err, /set: mesh-modules/);
  assert.match(result.err, /changed lane\(s\):\s+react/);
  assert.match(result.err, /unchanged lane\(s\):\s+vue/);
  assert.match(result.err, new RegExp(reactFile.replace(/\//g, "\\/")));
  cleanup(root);
});

test("every sync set declares pairLanes or crossLaneGroups", () => {
  for (const set of SYNC_SETS) {
    const hasPairs = Array.isArray(set.pairLanes) && set.pairLanes.length > 0;
    const hasGroups = Array.isArray(set.crossLaneGroups) && set.crossLaneGroups.length > 0;
    assert.equal(
      hasPairs || hasGroups,
      true,
      `set "${set.name}" must declare pairLanes or crossLaneGroups`,
    );
  }
  const atlas = SYNC_SETS.find((entry) => entry.name === "atlas-pipeline");
  assert.deepEqual(atlas.pairLanes, ["react", "vue"]);
  for (const pair of derivePairs(atlas.files, atlas.pairLanes)) {
    assert.deepEqual([...pair.lanes.keys()].sort(), ["react", "vue"]);
  }
});

test("atlas-pipeline does not pair the vanilla lane by file name", () => {
  // Real change from this PR: React/Vue mirrored the projective-quad guard
  // default into paintDefaults.ts, while vanilla carries the same semantics in
  // plan.ts. Pairing that lane by basename reports mirrored work as diverged.
  const atlas = SYNC_SETS.find((entry) => entry.name === "atlas-pipeline");
  const { failures } = checkLaneParity(
    [atlas],
    [
      "packages/react/src/scene/atlas/paintDefaults.ts",
      "packages/vue/src/scene/atlas/paintDefaults.ts",
      "packages/polycss/src/render/atlas/plan.ts",
    ],
  );
  assert.deepEqual(failures, []);
});

test("mesh-modules: unrelated one-lane edits in each lane do not cancel out", () => {
  // The reported bypass: set-wide lane parity sees both lanes "touched" and
  // passes, though neither edit was mirrored.
  const meshSet = SYNC_SETS.find((entry) => entry.name === "mesh-modules");
  const { failures } = checkLaneParity(
    [meshSet],
    [
      "packages/react/src/scene/mesh/useReceiverShadows.tsx",
      "packages/vue/src/scene/mesh/useMeshEvents.ts",
    ],
  );
  assert.equal(failures.length, 2);
  assert.deepEqual(
    failures.map((failure) => failure.pair).sort(),
    ["useMeshEvents", "useReceiverShadows"],
  );
});

test("mesh-modules: a correctly mirrored pair passes", () => {
  const meshSet = SYNC_SETS.find((entry) => entry.name === "mesh-modules");
  const { failures, waived } = checkLaneParity(
    [meshSet],
    [
      "packages/react/src/scene/mesh/useReceiverShadows.tsx",
      "packages/vue/src/scene/mesh/useReceiverShadows.ts",
    ],
  );
  assert.deepEqual(failures, []);
  assert.deepEqual(waived, []);
});

test("mesh-modules: a one-lane edit fails even once both lanes are touched", () => {
  // useMeshAtlas is mirrored properly, so both lanes are already "touched";
  // the useStableDom straggler must still be caught.
  const meshSet = SYNC_SETS.find((entry) => entry.name === "mesh-modules");
  const { failures } = checkLaneParity(
    [meshSet],
    [
      "packages/react/src/scene/mesh/useMeshAtlas.ts",
      "packages/vue/src/scene/mesh/useMeshAtlas.ts",
      "packages/react/src/scene/mesh/useStableDom.ts",
    ],
  );
  assert.equal(failures.length, 1);
  assert.equal(failures[0].pair, "useStableDom");
  assert.deepEqual(failures[0].changed, ["react"]);
  assert.deepEqual(failures[0].unchanged, ["vue"]);
});

test("baseHashes must be a hash map covering only the waived files", () => {
  const entry = (baseHashes) =>
    JSON.stringify({
      s: { reason: "r", files: ["a"], expectedLanes: ["vue"], baseHashes },
    });
  const root = makeRepo({
    "notobj.json": entry("nope"),
    "badhash.json": entry({ a: "zz" }),
    "extra.json": entry({ a: "0".repeat(64), b: "1".repeat(64) }),
    "ok.json": entry({ a: "<absent>" }),
  });
  const errorOf = (name) => loadWaivers(resolve(root, name)).errors[0];

  assert.match(errorOf("notobj.json"), /not an object mapping/);
  assert.match(errorOf("badhash.json"), /malformed "baseHashes"/);
  assert.match(errorOf("extra.json"), /not in its "files" list/);
  assert.deepEqual(loadWaivers(resolve(root, "ok.json")).errors, []);
  cleanup(root);
});

test("a waiver already merged at the base ref no longer applies", () => {
  const root = makeGitRepo();
  const entry = waiverEntry(root, {
    reason: "reviewed once, last month",
    files: ["packages/react/src/scene/x.ts"],
    expectedLanes: ["react"],
  });
  writeWaivers(root, { s: entry });
  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "merge the waiver"]);
  git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);

  const base = git(root, ["rev-parse", "origin/main"]);
  const { applicable, rejections } = bindWaivers(root, base, { s: entry });
  assert.deepEqual(applicable, {});
  assert.match(rejections.get("s").reason, /identical to the one already at the base ref/);
  assert.match(rejections.get("s").reason, /does not carry over to later work/);
  cleanup(root);
});

test("a waiver binds to the base content it names", () => {
  const root = makeGitRepo();
  const base = git(root, ["rev-parse", "origin/main"]);
  const file = "packages/react/src/scene/x.ts";
  const fresh = waiverEntry(root, {
    reason: "declared for this diff",
    files: [file],
    expectedLanes: ["react"],
  });

  const bound = bindWaivers(root, base, { s: fresh });
  assert.deepEqual(Object.keys(bound.applicable), ["s"]);
  assert.equal(bound.rejections.size, 0);

  const { baseHashes, ...withoutHashes } = fresh;
  const missing = bindWaivers(root, base, { s: withoutHashes });
  assert.deepEqual(missing.applicable, {});
  assert.match(missing.rejections.get("s").reason, /no "baseHashes"/);
  assert.equal(missing.rejections.get("s").expectedHashes[file], baseHashes[file]);

  const wrong = bindWaivers(root, base, {
    s: { ...fresh, baseHashes: { [file]: "0".repeat(64) } },
  });
  assert.deepEqual(wrong.applicable, {});
  assert.match(wrong.rejections.get("s").reason, /no longer match the waived files/);

  assert.equal(baseFileHash(root, base, "packages/nope/gone.ts"), "<absent>");
  cleanup(root);
});

test("end to end: a merged waiver does not authorize the next PR's divergence", () => {
  const root = makeGitRepo();
  const files = ["packages/react/src/scene/x.ts", "packages/vue/src/scene/x.ts"];

  // The divergence and its waiver are reviewed, merged, and now sit on main.
  edit(root, files[0], "react v2\n");
  edit(root, files[1], "vue v2\n");
  writeWaivers(root, {
    s: waiverEntry(root, {
      reason: "react+vue caught up to vanilla",
      files,
      expectedLanes: ["react", "vue"],
    }),
  });
  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "merged divergence + waiver"]);
  git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);

  // A follow-up PR changes the same files in the same lane pattern and never
  // opens mirror-waivers.json. That is new, unreviewed divergence.
  edit(root, files[0], "react v3\n");
  edit(root, files[1], "vue v3\n");

  const result = runFixture(root, ["--require-base"]);
  assert.equal(result.code, 1, "a merged waiver must not excuse later work");
  assert.doesNotMatch(result.out, /MIRROR WAIVER APPLIED/);
  assert.match(result.err, /WAIVER REJECTED/);
  assert.match(result.err, /does not carry over to later work/);
  assert.match(result.err, /Re-justify it with a FRESH entry/);
  assert.match(result.err, /"baseHashes"/);
  cleanup(root);
});

test("committed waivers pin the base content of every file they name", () => {
  const repoRoot = resolve(import.meta.dirname, "..", "..");
  const { waivers } = loadWaivers(
    resolve(repoRoot, ".github", "mirror-waivers.json"),
  );
  for (const [name, waiver] of Object.entries(waivers)) {
    assert.notEqual(waiver.baseHashes, undefined, `waiver "${name}" has no baseHashes`);
    for (const file of waiver.files) {
      assert.match(
        waiver.baseHashes[file] ?? "",
        /^([0-9a-f]{64}|<absent>)$/,
        `waiver "${name}" does not pin ${file}`,
      );
    }
  }
});

/* --- set structure: declaration, discovery, counterparts ----------------- */

const MESH_FILES = {
  "packages/react/src/scene/mesh/useA.tsx": "react a v1\n",
  "packages/react/src/scene/mesh/useB.ts": "react b v1\n",
  "packages/react/src/scene/mesh/useA.test.tsx": "react a test\n",
  "packages/vue/src/scene/mesh/useA.ts": "vue a v1\n",
  "packages/vue/src/scene/mesh/useB.ts": "vue b v1\n",
};

const meshSet = (overrides = {}) => ({
  name: "mesh",
  hint: "mirror it",
  pairLanes: ["react", "vue"],
  laneRoots: ["packages/react/src/scene/mesh", "packages/vue/src/scene/mesh"],
  files: [
    "packages/react/src/scene/mesh/useA.tsx",
    "packages/react/src/scene/mesh/useB.ts",
    "packages/vue/src/scene/mesh/useA.ts",
    "packages/vue/src/scene/mesh/useB.ts",
  ],
  ...overrides,
});

const runMesh = (root, argv, sets) =>
  runFixture(root, argv, { sets: sets ?? [meshSet()] });

const reasonsOf = (failures) => failures.map((failure) => failure.reason).join("\n");

test("lane roots discover non-test sources and honour rootMatch", () => {
  const root = makeRepo(MESH_FILES);
  const { found, missingRoots } = listLaneRootFiles(root, meshSet());
  assert.deepEqual(missingRoots, []);
  assert.deepEqual(found, [
    "packages/react/src/scene/mesh/useA.tsx",
    "packages/react/src/scene/mesh/useB.ts",
    "packages/vue/src/scene/mesh/useA.ts",
    "packages/vue/src/scene/mesh/useB.ts",
  ]);

  const filtered = listLaneRootFiles(root, meshSet({ rootMatch: /^useA/ }));
  assert.deepEqual(filtered.found, [
    "packages/react/src/scene/mesh/useA.tsx",
    "packages/vue/src/scene/mesh/useA.ts",
  ]);
  cleanup(root);
});

test("a missing lane root is a declaration error", () => {
  const root = makeRepo(MESH_FILES);
  const failures = checkSetDeclarations(root, [
    meshSet({ laneRoots: ["packages/react/src/scene/nope"] }),
  ]);
  assert.match(reasonsOf(failures), /is not a directory/);
  cleanup(root);
});

test("a file under a mirrored root that is declared nowhere fails", () => {
  const root = makeRepo({
    ...MESH_FILES,
    "packages/react/src/scene/mesh/useNew.ts": "react only\n",
  });
  const failures = checkSetDeclarations(root, [meshSet()]);
  assert.equal(failures.length, 1);
  assert.match(failures[0].reason, /useNew\.ts" lives under a mirrored root/);

  // Declaring it as unmirrored (with a reason) is the reviewed escape hatch.
  const exempted = checkSetDeclarations(root, [
    meshSet({
      unmirrored: {
        "packages/react/src/scene/mesh/useNew.ts": "react-only for now",
      },
    }),
  ]);
  assert.deepEqual(exempted, []);
  cleanup(root);
});

test("an unmirrored exemption must be honest: reason, existence, exclusivity", () => {
  const root = makeRepo(MESH_FILES);
  const failures = checkSetDeclarations(root, [
    meshSet({
      unmirrored: {
        "packages/react/src/scene/mesh/useA.tsx": "also a mirrored member",
        "packages/vue/src/scene/mesh/gone.ts": "deleted long ago",
        "packages/react/src/scene/mesh/useB.ts": "   ",
      },
    }),
  ]);
  const reasons = reasonsOf(failures);
  assert.match(reasons, /declared both as a mirrored member and as unmirrored/);
  assert.match(reasons, /no longer exists; delete the stale entry/);
  assert.match(reasons, /has no reason/);
  cleanup(root);
});

test("a declared member that no longer exists fails before the lock is read", () => {
  const root = makeRepo(MESH_FILES);
  rmSync(resolve(root, "packages/vue/src/scene/mesh/useA.ts"));
  const failures = checkSetDeclarations(root, [meshSet()]);
  assert.equal(failures.length, 1);
  assert.match(failures[0].reason, /may not be deleted from one lane alone/);
  cleanup(root);
});

test("pairLanes is validated against the files actually in the set", () => {
  const root = makeRepo(MESH_FILES);
  const unknown = checkSetDeclarations(root, [
    meshSet({ pairLanes: ["react", "svelte"] }),
  ]);
  assert.match(reasonsOf(unknown), /unknown pair lane\(s\) svelte/);

  const empty = checkSetDeclarations(root, [
    meshSet({ pairLanes: ["react", "vue", "polycss"] }),
  ]);
  assert.match(
    reasonsOf(empty),
    /declares pair lane "polycss" but no file in the set belongs to it/,
  );

  const single = checkSetDeclarations(root, [meshSet({ pairLanes: ["react"] })]);
  assert.match(reasonsOf(single), /fewer than two "pairLanes"/);
  cleanup(root);
});

test("a pair key present in one lane only has no counterpart and fails", () => {
  const root = makeRepo({
    ...MESH_FILES,
    "packages/react/src/scene/mesh/useNew.ts": "react only\n",
  });
  const failures = checkCounterparts(root, [
    meshSet({
      files: [...meshSet().files, "packages/react/src/scene/mesh/useNew.ts"],
    }),
  ]);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].key, "useNew");
  assert.deepEqual(failures[0].present, ["react"]);
  assert.deepEqual(failures[0].missing, ["vue"]);
  assert.match(failures[0].reason, /has no counterpart in vue/);
  cleanup(root);
});

test("counterparts pair across extensions and pass when both lanes carry them", () => {
  const root = makeRepo(MESH_FILES);
  assert.deepEqual(checkCounterparts(root, [meshSet()]), []);
  cleanup(root);
});

test("end to end: a new module added to one lane only fails", () => {
  const root = makeGitRepo(MESH_FILES);

  // A legitimately mirrored pair edit, so BOTH lanes read as touched and the
  // lane-parity check is satisfied...
  edit(root, "packages/react/src/scene/mesh/useA.tsx", "react a v2\n");
  edit(root, "packages/vue/src/scene/mesh/useA.ts", "vue a v2\n");
  // ...while an unmirrored new module rides along in the React lane.
  writeFileSync(
    resolve(root, "packages/react/src/scene/mesh/useNew.ts"),
    "react only\n",
  );

  const result = runMesh(root, ["--require-base"]);
  assert.equal(result.code, 1);
  assert.match(result.err, /mirrored set structure is broken/);
  assert.match(result.err, /useNew\.ts" lives under a mirrored root/);
  cleanup(root);
});

test("end to end: deleting a counterpart while editing the other lane fails", () => {
  const root = makeGitRepo(MESH_FILES);

  // A deletion is a "change" in `git diff --name-only`, so both lanes look
  // touched and lane parity alone passes.
  edit(root, "packages/react/src/scene/mesh/useA.tsx", "react a v2\n");
  rmSync(resolve(root, "packages/vue/src/scene/mesh/useA.ts"));

  const result = runMesh(root, ["--require-base"]);
  assert.equal(result.code, 1);
  assert.match(result.err, /may not be deleted from one lane alone/);
  cleanup(root);
});

test("end to end: a counterpart deleted from disk AND declaration still fails", () => {
  const root = makeGitRepo(MESH_FILES);
  const trimmed = meshSet({
    files: meshSet().files.filter(
      (file) => file !== "packages/vue/src/scene/mesh/useA.ts",
    ),
  });
  rmSync(resolve(root, "packages/vue/src/scene/mesh/useA.ts"));
  edit(root, "packages/react/src/scene/mesh/useA.tsx", "react a v2\n");

  const result = runMesh(root, ["--require-base"], [trimmed]);
  assert.equal(result.code, 1);
  assert.match(result.err, /has no counterpart in vue/);
  cleanup(root);
});

test("end to end: a one-lane rename fails even when both lanes were touched", () => {
  const root = makeGitRepo(MESH_FILES);

  const renamed = meshSet({
    files: [
      "packages/react/src/scene/mesh/useA.tsx",
      "packages/react/src/scene/mesh/useBRenamed.ts",
      "packages/vue/src/scene/mesh/useA.ts",
      "packages/vue/src/scene/mesh/useB.ts",
    ],
  });
  writeFileSync(
    resolve(root, "packages/react/src/scene/mesh/useBRenamed.ts"),
    "react b v1\n",
  );
  rmSync(resolve(root, "packages/react/src/scene/mesh/useB.ts"));
  edit(root, "packages/react/src/scene/mesh/useA.tsx", "react a v2\n");
  edit(root, "packages/vue/src/scene/mesh/useA.ts", "vue a v2\n");

  const result = runMesh(root, ["--require-base"], [renamed]);
  assert.equal(result.code, 1);
  assert.match(result.err, /useBRenamed/);
  cleanup(root);
});

test("end to end: a correctly mirrored addition passes", () => {
  const root = makeGitRepo(MESH_FILES);

  const grown = meshSet({
    files: [
      ...meshSet().files,
      "packages/react/src/scene/mesh/useNew.tsx",
      "packages/vue/src/scene/mesh/useNew.ts",
    ],
  });
  writeFileSync(
    resolve(root, "packages/react/src/scene/mesh/useNew.tsx"),
    "react new\n",
  );
  writeFileSync(resolve(root, "packages/vue/src/scene/mesh/useNew.ts"), "vue new\n");
  assert.equal(runMesh(root, ["--require-base"], [grown]).code, 0);
  cleanup(root);
});

test("atlas-pipeline coreDelegations satisfies polycss when core solidTrianglePlan changes with react+vue without flagging pure core edits", () => {
  const atlas = SYNC_SETS.find((entry) => entry.name === "atlas-pipeline");
  const mirrored = checkLaneParity(
    [atlas],
    [
      "packages/core/src/atlas/solidTrianglePlan.ts",
      "packages/react/src/scene/atlas/solidTriangleStyle.ts",
      "packages/vue/src/scene/atlas/solidTriangleStyle.ts",
    ],
  );
  assert.deepEqual(mirrored.failures, []);

  // Pure core edits affect all consumers equally and must not trigger a false divergence.
  const coreOnly = checkLaneParity(
    [atlas],
    ["packages/core/src/atlas/solidTrianglePlan.ts"],
  );
  assert.deepEqual(coreOnly.failures, []);
});

test("the committed sync sets are structurally valid against this repo", () => {
  const repoRoot = resolve(import.meta.dirname, "..", "..");
  assert.deepEqual(checkSetDeclarations(repoRoot, SYNC_SETS), []);
  assert.deepEqual(checkCounterparts(repoRoot, SYNC_SETS), []);
});

const CROSS_FILES = {
  "packages/polycss/src/render/x/mono.ts": "vanilla mono v1\n",
  "packages/polycss/src/render/x/solo.ts": "vanilla solo v1\n",
  "packages/react/src/scene/x/left.ts": "react left v1\n",
  "packages/react/src/scene/x/right.ts": "react right v1\n",
  "packages/vue/src/scene/x/left.ts": "vue left v1\n",
  "packages/vue/src/scene/x/right.ts": "vue right v1\n",
};

/** One vanilla file mirrored by TWO framework files — a 1:many correspondence. */
const crossSet = (overrides = {}) => ({
  name: "cross",
  hint: "mirror it",
  laneRoots: [
    "packages/polycss/src/render/x",
    "packages/react/src/scene/x",
    "packages/vue/src/scene/x",
  ],
  files: [
    "packages/polycss/src/render/x/mono.ts",
    "packages/react/src/scene/x/left.ts",
    "packages/react/src/scene/x/right.ts",
    "packages/vue/src/scene/x/left.ts",
    "packages/vue/src/scene/x/right.ts",
  ],
  crossLaneGroups: [
    {
      name: "mono",
      files: [
        "packages/polycss/src/render/x/mono.ts",
        "packages/react/src/scene/x/left.ts",
        "packages/react/src/scene/x/right.ts",
        "packages/vue/src/scene/x/left.ts",
        "packages/vue/src/scene/x/right.ts",
      ],
    },
  ],
  unmirrored: {
    "packages/polycss/src/render/x/solo.ts": "vanilla-only, no counterpart",
  },
  ...overrides,
});

test("a complete cross-lane table validates against the tree", () => {
  const root = makeRepo(CROSS_FILES);
  assert.deepEqual(checkSetDeclarations(root, [crossSet()]), []);
  cleanup(root);
});

test("a member left out of every cross-lane group fails", () => {
  const root = makeRepo(CROSS_FILES);
  const failures = checkSetDeclarations(root, [
    crossSet({
      crossLaneGroups: [
        {
          name: "mono",
          files: [
            "packages/polycss/src/render/x/mono.ts",
            "packages/react/src/scene/x/left.ts",
            "packages/vue/src/scene/x/left.ts",
          ],
        },
      ],
    }),
  ]);
  const reasons = reasonsOf(failures);
  assert.match(reasons, /right\.ts" is a member of a set that declares/);
  assert.match(reasons, /belongs to none of them/);
  cleanup(root);
});

test("a cross-lane group may only relate files the set declares", () => {
  const root = makeRepo(CROSS_FILES);
  const failures = checkSetDeclarations(root, [
    crossSet({
      crossLaneGroups: [
        {
          name: "mono",
          files: [
            ...crossSet().crossLaneGroups[0].files,
            "packages/polycss/src/render/x/solo.ts",
          ],
        },
      ],
    }),
  ]);
  assert.match(reasonsOf(failures), /names "[^"]*solo\.ts", which is not a declared member/);
  cleanup(root);
});

test("a file may not sit in two cross-lane groups", () => {
  const root = makeRepo(CROSS_FILES);
  const failures = checkSetDeclarations(root, [
    crossSet({
      crossLaneGroups: [
        ...crossSet().crossLaneGroups,
        {
          name: "second",
          files: [
            "packages/polycss/src/render/x/mono.ts",
            "packages/react/src/scene/x/left.ts",
            "packages/vue/src/scene/x/left.ts",
          ],
        },
      ],
    }),
  ]);
  assert.match(reasonsOf(failures), /is in cross-lane groups "mono" and "second"/);
  cleanup(root);
});

test("a cross-lane group that does not cross lanes enforces nothing and fails", () => {
  const root = makeRepo(CROSS_FILES);
  const failures = checkSetDeclarations(root, [
    crossSet({
      files: [...crossSet().files, "packages/polycss/src/render/x/solo.ts"],
      unmirrored: {},
      crossLaneGroups: [
        ...crossSet().crossLaneGroups,
        { name: "solo", files: ["packages/polycss/src/render/x/solo.ts"] },
      ],
    }),
  ]);
  assert.match(reasonsOf(failures), /group "solo" spans lane\(s\) polycss/);
  cleanup(root);
});

test("cross-lane groups enforce 1:many correspondence in both directions", () => {
  const set = crossSet();
  const vanillaAlone = checkLaneParity(
    [set],
    ["packages/polycss/src/render/x/mono.ts"],
  );
  assert.equal(vanillaAlone.failures.length, 1);
  assert.equal(vanillaAlone.failures[0].pair, "mono");
  assert.deepEqual(vanillaAlone.failures[0].changed, ["polycss"]);

  const frameworkAlone = checkLaneParity(
    [set],
    [
      "packages/react/src/scene/x/right.ts",
      "packages/vue/src/scene/x/right.ts",
    ],
  );
  assert.equal(frameworkAlone.failures.length, 1);
  assert.deepEqual(frameworkAlone.failures[0].unchanged, ["polycss"]);

  // Any file per lane satisfies the group: it is one semantic unit, and which
  // of the framework files carries the mirror is a per-change detail.
  const mirrored = checkLaneParity(
    [set],
    [
      "packages/polycss/src/render/x/mono.ts",
      "packages/react/src/scene/x/right.ts",
      "packages/vue/src/scene/x/right.ts",
    ],
  );
  assert.deepEqual(mirrored.failures, []);
});

test("atlas-pipeline maps every member into exactly one cross-lane group", () => {
  const atlas = SYNC_SETS.find((entry) => entry.name === "atlas-pipeline");
  const seen = new Map();
  for (const group of atlas.crossLaneGroups) {
    const lanes = new Set();
    for (const file of group.files) {
      assert.ok(!seen.has(file), `${file} is in two groups`);
      seen.set(file, group.name);
      assert.ok(atlas.files.includes(file), `${file} is not a set member`);
      lanes.add(resolveLane(file));
    }
    assert.deepEqual([...lanes].sort(), ["polycss", "react", "vue"], group.name);
  }
  assert.deepEqual(
    atlas.files.filter((file) => !seen.has(file)),
    [],
    "every atlas member must be grouped",
  );
});

test("atlas-pipeline: a vanilla-only change is not excused by an unrelated framework pair", () => {
  // The exact bypass a fourth review round demonstrated: editing vanilla
  // strategy.ts alone passed as long as SOME other vanilla-lane file moved —
  // here the correctly-paired React+Vue rasterisation edit supplies it. With
  // the mapping declared, both halves fail on their own group.
  const atlas = SYNC_SETS.find((entry) => entry.name === "atlas-pipeline");
  const { failures } = checkLaneParity(
    [atlas],
    [
      "packages/polycss/src/render/atlas/strategy.ts",
      "packages/react/src/scene/atlas/buildAtlasPages.ts",
      "packages/vue/src/scene/atlas/buildAtlasPages.ts",
    ],
  );
  assert.deepEqual(
    failures.map((failure) => failure.pair).sort(),
    ["capability-detection-and-plan-filtering", "rasterisation"],
  );
  for (const failure of failures) assert.equal(failure.group, true);
});

test("atlas-pipeline: the same vanilla change mirrored into its real counterparts passes", () => {
  const atlas = SYNC_SETS.find((entry) => entry.name === "atlas-pipeline");
  const { failures } = checkLaneParity(
    [atlas],
    [
      "packages/polycss/src/render/atlas/strategy.ts",
      "packages/react/src/scene/atlas/detection.ts",
      "packages/vue/src/scene/atlas/detection.ts",
    ],
  );
  assert.deepEqual(failures, []);
});

test("a waiver matches the lanes of the diverging GROUP, not of the whole set", () => {
  const set = crossSet();
  const changed = [
    // The set's other lane work: mono + left are mirrored three ways, so at
    // set scope all three lanes are touched. Only the `right` pair diverges.
    "packages/polycss/src/render/x/mono.ts",
    "packages/react/src/scene/x/left.ts",
    "packages/vue/src/scene/x/left.ts",
  ];
  const split = crossSet({
    crossLaneGroups: [
      {
        name: "mono",
        files: [
          "packages/polycss/src/render/x/mono.ts",
          "packages/react/src/scene/x/left.ts",
          "packages/vue/src/scene/x/left.ts",
        ],
      },
      {
        name: "right",
        files: [
          "packages/polycss/src/render/x/solo.ts",
          "packages/react/src/scene/x/right.ts",
          "packages/vue/src/scene/x/right.ts",
        ],
      },
    ],
    files: [...crossSet().files, "packages/polycss/src/render/x/solo.ts"],
    unmirrored: {},
  });
  const diverging = [
    ...changed,
    "packages/react/src/scene/x/right.ts",
    "packages/vue/src/scene/x/right.ts",
  ];
  const unwaived = checkLaneParity([split], diverging);
  assert.equal(unwaived.failures.length, 1);
  assert.equal(unwaived.failures[0].pair, "right");

  const waived = checkLaneParity([split], diverging, {
    cross: {
      reason: "react/vue caught up to vanilla",
      files: [
        "packages/react/src/scene/x/right.ts",
        "packages/vue/src/scene/x/right.ts",
      ],
      expectedLanes: ["react", "vue"],
    },
  });
  assert.deepEqual(waived.failures, []);
  assert.deepEqual(waived.waived[0].expectedLanes, ["react", "vue"]);
});

test("coreDelegations: pure packages/core edit never initiates a false renderer divergence", () => {
  const atlas = SYNC_SETS.find((entry) => entry.name === "atlas-pipeline");
  // Editing ONLY the shared core helper must not flag polycss changed vs react/vue unchanged.
  const pureCore = checkLaneParity(
    [atlas],
    ["packages/core/src/atlas/solidTrianglePlan.ts"],
  );
  assert.deepEqual(pureCore.failures, []);

  // Editing react + vue + core helper satisfies polycss via coreDelegations.
  const mirroredWithCore = checkLaneParity(
    [atlas],
    [
      "packages/react/src/scene/atlas/stableTriangleDom.ts",
      "packages/vue/src/scene/atlas/stableTriangleDom.ts",
      "packages/core/src/atlas/solidTrianglePlan.ts",
    ],
  );
  assert.deepEqual(mirroredWithCore.failures, []);

  // Editing react + vue WITHOUT touching polycss or the delegated core helper still fails.
  const missingPolycss = checkLaneParity(
    [atlas],
    [
      "packages/react/src/scene/atlas/stableTriangleDom.ts",
      "packages/vue/src/scene/atlas/stableTriangleDom.ts",
    ],
  );
  assert.equal(missingPolycss.failures.length, 1);
  assert.deepEqual(missingPolycss.failures[0].unchanged, ["polycss"]);
});

test("GITHUB_BASE_REF resolves merge-base(HEAD, origin/<ref>) so advancing main does not poison PRs", () => {
  const root = makeGitRepo();
  // Create PR branch before main advances.
  git(root, ["checkout", "--quiet", "-b", "pr-doc-only"]);
  writeFileSync(resolve(root, "docs.md"), "pr change\n");
  git(root, ["add", "docs.md"]);
  git(root, ["commit", "--quiet", "-m", "pr doc change"]);

  // Advance origin/main on one renderer file (simulating another commit landing on main).
  const featureSha = git(root, ["rev-parse", "HEAD"]).trim();
  git(root, ["checkout", "--quiet", "main"]);
  writeFileSync(resolve(root, "packages/react/src/scene/x.ts"), "export const x = 'main-advance';\n");
  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "advance main"]);
  git(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);

  // Return to feature branch: GITHUB_BASE_REF=main must diff against merge-base, not new origin/main.
  git(root, ["checkout", "--quiet", featureSha]);
  const result = runFixture(root, ["--require-base"], {
    env: { GITHUB_BASE_REF: "main" },
  });
  assert.equal(result.code, 0, result.err);
  cleanup(root);
});

test("shallow mirror roots fail closed when an uncovered source subdirectory is added", () => {
  const root = makeRepo(LANE_FILES);
  const subDir = resolve(root, "packages/react/src/scene/untracked-sub");
  mkdirSync(subDir, { recursive: true });
  writeFileSync(resolve(subDir, "foo.ts"), "export const foo = 1;\n");
  const shallowSet = {
    name: "s",
    files: Object.keys(LANE_FILES),
    laneRoots: ["packages/react/src/scene", "packages/vue/src/scene"],
    pairLanes: ["react", "vue"],
    shallow: true,
  };
  const failures = checkSetDeclarations(root, [shallowSet]);
  assert.ok(
    failures.some((entry) => {
      const text = typeof entry === "string" ? entry : String(entry.reason ?? entry.message ?? entry.detail ?? "");
      return text.includes("uncovered source subdirectory") && text.includes("untracked-sub");
    }),
    `expected uncovered subdirectory failure, got: ${JSON.stringify(failures)}`,
  );
  cleanup(root);
});
