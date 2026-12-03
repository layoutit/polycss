import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import {
  VALID_MODES,
  VALID_BROWSERS,
  resolveModeSuites,
  parseCliArgs,
  pixelmatchOpts,
  strictPass,
  parityPass,
  oraclePass,
  checkTagShift,
  renderReportHtml,
  runPixelmatch,
} from "./visual-gate.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gateScript = resolve(__dirname, "visual-gate.mjs");

function solidPng(w, h, [r, g, b, a = 255], mutate = null) {
  const png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      png.data[idx] = r;
      png.data[idx + 1] = g;
      png.data[idx + 2] = b;
      png.data[idx + 3] = a;
    }
  }
  if (mutate) mutate(png);
  return PNG.sync.write(png);
}

test("parseCliArgs rejects unknown flags, modes, browsers, and invalid numbers", () => {
  assert.throws(() => parseCliArgs(["--unknown-flag", "1"]), /Unknown flag/);
  assert.throws(() => parseCliArgs(["--mode", "bogus"]), /Invalid --mode/);
  assert.throws(() => parseCliArgs(["--browsers", "chrome"]), /Invalid --browsers/);
  assert.throws(() => parseCliArgs(["--browsers", ""]), /at least one engine/);
  assert.throws(() => parseCliArgs(["--threshold", "-0.1"]), /Invalid numeric/);
  assert.throws(() => parseCliArgs(["--mode"]), /requires a value/);
  assert.throws(() => parseCliArgs(["positional"]), /Unexpected positional/);
});

test("parseCliArgs parses valid modes, comma-separated static suites, browsers, and boolean flags", () => {
  const cfg = parseCliArgs([
    "--mode", "parity",
    "--browsers", "chromium,firefox",
    "--software-backend",
    "--no-sandbox",
    "--allow-self",
    "--no-build",
  ]);
  assert.equal(cfg.mode, "parity");
  assert.deepEqual(cfg.suites, ["parity"]);
  assert.deepEqual(cfg.browsers, ["chromium", "firefox"]);
  assert.equal(cfg.softwareBackend, true);
  assert.equal(cfg.noSandbox, true);
  assert.equal(cfg.allowSelf, true);
  assert.equal(cfg.noBuild, true);
  assert.ok(VALID_MODES.includes("parity"));
  assert.ok(VALID_MODES.includes("ci"));
  assert.ok(VALID_BROWSERS.includes("webkit"));

  const ciPlan = resolveModeSuites("ci");
  assert.deepEqual(ciPlan.suites, ["strict", "parity"]);
  assert.equal(ciPlan.runStrict, true);
  assert.equal(ciPlan.runParity, true);
  assert.equal(ciPlan.needsBase, true);

  const combo = parseCliArgs(["--mode", "strict,parity"]);
  assert.deepEqual(combo.suites, ["strict", "parity"]);
  assert.throws(() => resolveModeSuites("strict,video"), /video modes cannot be combined/);
  assert.throws(() => resolveModeSuites("video,video-oracle"), /video modes cannot be combined/);
});

test("pixelmatchOpts uses threshold 0 + includeAA for Chromium/Firefox strict and 0.1 without AA for WebKit", () => {
  const cfg = parseCliArgs([]);
  assert.deepEqual(pixelmatchOpts("chromium", "strict", cfg), { threshold: 0, includeAA: true });
  assert.deepEqual(pixelmatchOpts("firefox", "video", cfg), { threshold: 0, includeAA: true });
  assert.deepEqual(pixelmatchOpts("chromium", "oracle", cfg), { threshold: 0.05, includeAA: false });
  assert.deepEqual(pixelmatchOpts("chromium", "parity", cfg), { threshold: 0.05, includeAA: false });
  assert.deepEqual(pixelmatchOpts("webkit", "strict", cfg), { threshold: 0.1, includeAA: false });
});

test("strictPass and parityPass fail closed on mismatches above threshold", () => {
  const cfg = parseCliArgs([]);
  assert.equal(strictPass("chromium", { mismatchedPx: 0 }, cfg), true);
  assert.equal(strictPass("chromium", { mismatchedPx: 1 }, cfg), false);
  assert.equal(strictPass("webkit", { mismatchedPx: 10 }, cfg), true);
  assert.equal(strictPass("webkit", { mismatchedPx: 11 }, cfg), false);
  assert.equal(parityPass("chromium", { mismatchedPx: 0 }, cfg, null), true);
  assert.equal(parityPass("chromium", { mismatchedPx: 1 }, cfg, null), false);
  assert.equal(parityPass("chromium", { mismatchedPx: 25 }, cfg, 40), true);
  assert.equal(parityPass("chromium", { mismatchedPx: 41 }, cfg, 40), false);
});

test("oraclePass rejects both regressions and broken-candidate self-ties", () => {
  const cfg = parseCliArgs([]);
  // Improvement over broken base passes
  assert.equal(oraclePass("chromium", { mismatchedPx: 36000 }, { mismatchedPx: 0 }, cfg), true);
  // Regression fails
  assert.equal(oraclePass("chromium", { mismatchedPx: 0 }, { mismatchedPx: 5 }, cfg), false);
  // Broken/blank candidate tying a broken base still fails absolute cap
  assert.equal(oraclePass("chromium", { mismatchedPx: 50000 }, { mismatchedPx: 50000 }, cfg), false);
});

test("checkTagShift detects silent strategy fallbacks and fails closed when tags are missing", () => {
  assert.deepEqual(
    checkTagShift({ b: 10, i: 5, u: 20, s: 2 }, { b: 10, i: 5, u: 20, s: 2 }),
    { ok: true, missing: false, shifts: {} },
  );
  const res = checkTagShift({ b: 10, i: 5, u: 20, s: 2 }, { b: 10, i: 0, u: 20, s: 7 });
  assert.equal(res.ok, false);
  assert.equal(res.missing, false);
  assert.deepEqual(res.shifts, {
    i: { base: 5, cand: 0 },
    s: { base: 2, cand: 7 },
  });
  assert.deepEqual(checkTagShift(null, { b: 1, i: 0, u: 0, s: 0 }), {
    ok: false,
    missing: true,
    shifts: {},
  });
  assert.deepEqual(checkTagShift({ b: 1, i: 0, u: 0, s: 0 }, undefined), {
    ok: false,
    missing: true,
    shifts: {},
  });
});

test("renderReportHtml puts FAIL cases before PASS cases and links relative filenames", () => {
  const html = renderReportHtml({
    mode: "ci",
    baseRef: "abc1234",
    browsers: ["chromium"],
    pass: false,
    strict: [
      { browser: "chromium", id: "pass-case", ok: true, mismatchedPx: 0, mismatchPct: 0, maxCode: 0, errors: [], triptych: "/tmp/out/chromium-pass-case.png" },
    ],
    parity: [
      { browser: "chromium", id: "fail-case<x>", ok: false, mismatchedPx: 12, mismatchPct: 0.01, maxCode: 88, errors: ["pageerror: boom"], tagShifts: { i: { base: 4, cand: 0 } }, triptych: "/tmp/out/chromium-fail-case.png" },
    ],
    oracle: [],
    video: [],
    videoOracle: [],
  });
  assert.ok(html.includes("chromium-fail-case.png"));
  assert.ok(html.includes("fail-case&lt;x&gt;"));
  assert.ok(html.indexOf("fail-case&lt;x&gt;") < html.indexOf("pass-case"));
  assert.ok(!html.includes("/tmp/out/"));
});

test("runPixelmatch catches a 1-pixel 1-code diff at threshold 0 and larger diffs at threshold 0.05", () => {
  const a = solidPng(8, 8, [100, 120, 140]);
  const bSame = solidPng(8, 8, [100, 120, 140]);
  const b1Code = solidPng(8, 8, [100, 120, 140], (png) => {
    png.data[0] = 101;
  });
  const bBig = solidPng(8, 8, [100, 120, 140], (png) => {
    png.data[0] = 220;
    png.data[1] = 20;
  });

  const rSame = runPixelmatch(a, bSame, { threshold: 0, includeAA: true });
  assert.equal(rSame.mismatchedPx, 0);
  assert.equal(rSame.maxCode, 0);

  const r1 = runPixelmatch(a, b1Code, { threshold: 0, includeAA: true });
  assert.equal(r1.mismatchedPx, 1);
  assert.equal(r1.maxCode, 1);

  const rBig = runPixelmatch(a, bBig, { threshold: 0.05, includeAA: false });
  assert.equal(rBig.mismatchedPx, 1);
  assert.equal(rBig.maxCode, 120);
});

test("CLI fails closed on invalid mode, invalid browser, and 0-case filter", () => {
  const badBrowser = spawnSync(process.execPath, [gateScript, "--mode", "strict", "--browsers", "chrome"], {
    encoding: "utf8",
  });
  assert.notEqual(badBrowser.status, 0);

  const badMode = spawnSync(process.execPath, [gateScript, "--mode", "bogus", "--browsers", "chromium"], {
    encoding: "utf8",
  });
  assert.notEqual(badMode.status, 0);

  const zeroCases = spawnSync(
    process.execPath,
    [gateScript, "--mode", "parity", "--browsers", "chromium", "--filter", "__definitely_no_such_case__", "--no-build"],
    { encoding: "utf8" },
  );
  assert.notEqual(zeroCases.status, 0);
  assert.match(zeroCases.stderr, /No cases matched/);

  // pnpm forwards a bare `--` separator literally; parseCliArgs must ignore it.
  const cfgWithDashDash = parseCliArgs(["--mode", "strict", "--", "--base-ref", "origin/main"]);
  assert.equal(cfgWithDashDash.mode, "strict");
  assert.equal(cfgWithDashDash.baseRef, "origin/main");

  // Blank 0-leaf renders must fail closed in checkTagShift even when both sides match 0===0.
  const blankShift = checkTagShift({ b: 0, i: 0, u: 0, s: 0 }, { b: 0, i: 0, u: 0, s: 0 });
  assert.equal(blankShift.ok, false);
  assert.equal(blankShift.empty, true);
});
