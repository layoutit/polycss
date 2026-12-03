import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  DEFAULT_THRESHOLDS,
  evaluatePerfScenario,
  parsePerfCliArgs,
  renderPerfReportHtml,
  summarizeFrameTimes,
} from "./perf-gate.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gateScript = resolve(__dirname, "perf-gate.mjs");

function makeSample(overrides = {}) {
  return {
    fpsP50: 60,
    fpsP95: 55,
    p50Ms: 16.6,
    p95Ms: 18.2,
    p99Ms: 19.0,
    sampleCount: 120,
    sampleCountRaw: 120,
    isBimodal: false,
    domNodes: 1500,
    tags: { b: 900, i: 1, u: 280, s: 0, q: 0 },
    leafCount: 1181,
    buckets: 45,
    inlineStyleChars: 90000,
    childListMutations: 0,
    leafAttrMutations: 0,
    sceneAttrMutations: 120,
    layoutPerFrame: 0.01,
    recalcStylePerFrame: 1.0,
    scriptMsPerFrame: 0.8,
    styleMsPerFrame: 1.2,
    errors: [],
    ...overrides,
  };
}

const SCENARIO = {
  id: "react-dyn-rot",
  title: "saucer react dynamic camera rotate",
  expectZeroChildMutations: true,
  expectZeroLeafAttrMutations: true,
  expectMotion: true,
};

test("parsePerfCliArgs validates flags, skips bare --, and checks numeric bounds", () => {
  const cfg = parsePerfCliArgs([
    "--",
    "--base-ref",
    "main",
    "--scenario",
    "react",
    "--warmup",
    "500",
    "--sample",
    "1500",
    "--software-backend",
    "--no-sandbox",
  ]);
  assert.equal(cfg.baseRef, "main");
  assert.equal(cfg.scenarioFilter, "react");
  assert.equal(cfg.warmupMs, 500);
  assert.equal(cfg.sampleMs, 1500);
  assert.equal(cfg.softwareBackend, true);
  assert.equal(cfg.noSandbox, true);

  assert.throws(() => parsePerfCliArgs(["--bogus"]), /Unknown flag/);
  assert.throws(() => parsePerfCliArgs(["--warmup", "-1"]), /Invalid --warmup/);
  assert.throws(() => parsePerfCliArgs(["--sample", "0"]), /Invalid --sample/);
  assert.throws(() => parsePerfCliArgs(["--base-ref"]), /requires a value/);
});

test("summarizeFrameTimes computes quantiles and detects bimodal stalls", () => {
  const steady = Array.from({ length: 100 }, () => 16.67);
  const s = summarizeFrameTimes(steady);
  assert.equal(s.sampleCount, 100);
  assert.equal(s.isBimodal, false);
  assert.ok(s.p50Ms > 16 && s.p50Ms < 17);

  const stalled = [...Array.from({ length: 98 }, () => 16.0), 120, 140];
  const b = summarizeFrameTimes(stalled);
  assert.equal(b.isBimodal, true);

  const empty = summarizeFrameTimes([]);
  assert.equal(empty.sampleCount, 0);
  assert.equal(empty.p50Ms, 0);
});

test("evaluatePerfScenario passes on matching or improved candidate", () => {
  const base = makeSample();
  const cand = makeSample({ p50Ms: 14.0, domNodes: 1400, inlineStyleChars: 80000 });
  const verdict = evaluatePerfScenario(SCENARIO, base, cand);
  assert.equal(verdict.ok, true);
  assert.deepEqual(verdict.failures, []);
});

test("evaluatePerfScenario fails closed on deterministic DOM/render-loop regressions", () => {
  const base = makeSample();

  const childMut = evaluatePerfScenario(SCENARIO, base, makeSample({ childListMutations: 4 }));
  assert.equal(childMut.ok, false);
  assert.match(childMut.failures[0], /childList mutations/);

  const leafMut = evaluatePerfScenario(SCENARIO, base, makeSample({ leafAttrMutations: 12 }));
  assert.equal(leafMut.ok, false);
  assert.equal(leafMut.tier1Failures.length, 1);
  assert.match(leafMut.failures[0], /descendant attribute mutations/);

  const bucketMut = evaluatePerfScenario(
    SCENARIO,
    base,
    makeSample({ leafAttrMutations: 0, descendantAttrMutations: 8 }),
  );
  assert.equal(bucketMut.ok, false);
  assert.match(bucketMut.failures[0], /descendant attribute mutations/);

  const noMotion = evaluatePerfScenario(SCENARIO, base, makeSample({ sceneAttrMutations: 0 }));
  assert.equal(noMotion.ok, false);
  assert.match(noMotion.failures[0], /no camera\/scene attribute mutations/);

  const droppedLeaves = evaluatePerfScenario(
    SCENARIO,
    base,
    makeSample({ tags: { b: 1, i: 0, u: 0, s: 0, q: 0 } }),
  );
  assert.equal(droppedLeaves.ok, false);
  assert.match(droppedLeaves.failures[0], /mounted leaf count changed/);

  const freezeDrop = evaluatePerfScenario(
    SCENARIO,
    base,
    makeSample({ sampleCount: 119, sampleCountRaw: 120 }),
  );
  assert.equal(freezeDrop.ok, false);
  assert.match(freezeDrop.failures[0], /stalled >= 2000ms/);

  const atlasReg = evaluatePerfScenario(
    SCENARIO,
    base,
    makeSample({ tags: { b: 890, i: 1, u: 280, s: 10, q: 0 } }),
  );
  assert.equal(atlasReg.ok, false);
  assert.match(atlasReg.failures[0], /atlas <s>/);

  const domBloat = evaluatePerfScenario(SCENARIO, base, makeSample({ domNodes: 2000 }));
  assert.equal(domBloat.ok, false);
  assert.match(domBloat.failures[0], /non-bucket DOM node count/);

  // Enabling Lambert bucketing adds 1 wrapper per >=2 leaves; non-bucket node count stays flat.
  const bucketWin = evaluatePerfScenario(
    SCENARIO,
    makeSample({ domNodes: 1208, buckets: 0 }),
    makeSample({ domNodes: 1444, buckets: 236 }),
  );
  assert.equal(bucketWin.ok, true);

  const bogusBuckets = evaluatePerfScenario(
    SCENARIO,
    base,
    makeSample({ domNodes: 2400, buckets: 900, leafCount: 1181 }),
  );
  assert.equal(bogusBuckets.ok, false);
  assert.match(bogusBuckets.failures[0], /excessive Lambert buckets/);

  const styleBloat = evaluatePerfScenario(SCENARIO, base, makeSample({ inlineStyleChars: 120000 }));
  assert.equal(styleBloat.ok, false);
  assert.match(styleBloat.failures[0], /inlineStyleChars/);

  const layoutThrash = evaluatePerfScenario(SCENARIO, base, makeSample({ layoutPerFrame: 1.0 }));
  assert.equal(layoutThrash.ok, false);
  assert.match(layoutThrash.failures[0], /layout\/frame/);
});

test("evaluatePerfScenario fails closed on timing, script, bimodal, and empty-sample regressions", () => {
  const base = makeSample({ p50Ms: 20, p95Ms: 24, scriptMsPerFrame: 2.0 });

  const slowP50 = evaluatePerfScenario(SCENARIO, base, makeSample({ p50Ms: 35, p95Ms: 24 }));
  assert.equal(slowP50.ok, false);
  assert.match(slowP50.failures[0], /p50 frame time/);

  const slowP95 = evaluatePerfScenario(SCENARIO, base, makeSample({ p50Ms: 20, p95Ms: 45 }));
  assert.equal(slowP95.ok, false);
  assert.match(slowP95.failures[0], /p95 frame time/);

  const slowScript = evaluatePerfScenario(SCENARIO, base, makeSample({ scriptMsPerFrame: 8.0 }));
  assert.equal(slowScript.ok, false);
  assert.match(slowScript.failures[0], /script ms\/frame/);

  const bimodal = evaluatePerfScenario(SCENARIO, base, makeSample({ isBimodal: true, p99Ms: 150 }));
  assert.equal(bimodal.ok, false);
  assert.match(bimodal.failures[0], /bimodal stall/);

  const starved = evaluatePerfScenario(
    SCENARIO,
    base,
    makeSample({ sampleCount: DEFAULT_THRESHOLDS.minSamples - 1 }),
  );
  assert.equal(starved.ok, false);
  assert.match(starved.failures[0], /sampleCount/);
});

test("renderPerfReportHtml puts FAIL rows before PASS rows", () => {
  const html = renderPerfReportHtml({
    pass: false,
    baseRef: "origin/main",
    baseSha: "12345678",
    results: [
      { id: "pass-case", ok: true, failures: [], base: makeSample(), cand: makeSample() },
      { id: "fail-case", ok: false, failures: ["boom"], base: makeSample(), cand: makeSample() },
    ],
  });
  assert.ok(html.indexOf("fail-case") < html.indexOf("pass-case"));
});

test("perf-gate CLI fails closed on unknown flag or 0-scenario filter", () => {
  const badFlag = spawnSync(process.execPath, [gateScript, "--nope"], { encoding: "utf8" });
  assert.notEqual(badFlag.status, 0);

  const emptyFilter = spawnSync(process.execPath, [gateScript, "--scenario", "does-not-exist-xyz"], {
    encoding: "utf8",
  });
  assert.notEqual(emptyFilter.status, 0);
  assert.match(emptyFilter.stderr, /matched 0 perf scenarios/);
});
