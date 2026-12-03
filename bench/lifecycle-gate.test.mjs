import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  ALL_LIFECYCLE_CASES,
  evaluateLifecycleResult,
  parseLifecycleCliArgs,
  renderLifecycleReportHtml,
} from "./lifecycle-gate.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gateScript = resolve(__dirname, "lifecycle-gate.mjs");

test("parseLifecycleCliArgs validates flags and skips bare --", () => {
  const cfg = parseLifecycleCliArgs([
    "--",
    "--case",
    "vox",
    "--out",
    "bench/results/tmp-lifecycle",
    "--software-backend",
    "--no-sandbox",
    "--no-build",
  ]);
  assert.equal(cfg.caseFilter, "vox");
  assert.equal(cfg.softwareBackend, true);
  assert.equal(cfg.noSandbox, true);
  assert.equal(cfg.noBuild, true);

  assert.throws(() => parseLifecycleCliArgs(["--bogus"]), /Unknown flag/);
  assert.throws(() => parseLifecycleCliArgs(["--case"]), /requires a value/);
  assert.throws(() => parseLifecycleCliArgs(["--out"]), /requires a value/);
});

test("evaluateLifecycleResult fails closed on failed case, missing result, or console/page errors", () => {
  assert.equal(evaluateLifecycleResult({ ok: true, detail: "clean" }, []).ok, true);

  const failedCase = evaluateLifecycleResult({ ok: false, detail: "rebake stalled" }, []);
  assert.equal(failedCase.ok, false);
  assert.match(failedCase.failures[0], /rebake stalled/);

  const pageErr = evaluateLifecycleResult({ ok: true, detail: "clean" }, ["pageerror: boom"]);
  assert.equal(pageErr.ok, false);
  assert.match(pageErr.failures[0], /pageerror: boom/);

  const missing = evaluateLifecycleResult(null, []);
  assert.equal(missing.ok, false);
  assert.match(missing.failures[0], /missing lifecycle case result/);
});

test("ALL_LIFECYCLE_CASES has unique ids covering both SSR and browser lifecycles", () => {
  const ids = ALL_LIFECYCLE_CASES.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ALL_LIFECYCLE_CASES.some((c) => c.kind === "ssr"));
  assert.ok(ALL_LIFECYCLE_CASES.some((c) => c.kind === "browser"));
});

test("renderLifecycleReportHtml puts FAIL rows before PASS rows", () => {
  const html = renderLifecycleReportHtml({
    pass: false,
    totalExecuted: 2,
    passed: 1,
    failed: 1,
    results: [
      { id: "pass-case", kind: "browser", title: "ok", ok: true, detail: "fine", failures: [], durationMs: 10 },
      { id: "fail-case", kind: "browser", title: "bad", ok: false, detail: "", failures: ["boom"], durationMs: 12 },
    ],
  });
  assert.ok(html.indexOf("fail-case") < html.indexOf("pass-case"));
});

test("lifecycle-gate CLI fails closed on unknown flag or 0-case filter", () => {
  const badFlag = spawnSync(process.execPath, [gateScript, "--nope"], { encoding: "utf8" });
  assert.notEqual(badFlag.status, 0);

  const emptyFilter = spawnSync(process.execPath, [gateScript, "--case", "does-not-exist-xyz"], {
    encoding: "utf8",
  });
  assert.notEqual(emptyFilter.status, 0);
  assert.match(emptyFilter.stderr, /matched 0 lifecycle cases/);
});
