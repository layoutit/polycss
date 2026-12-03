#!/usr/bin/env node
/**
 * PolyCSS fail-closed performance gate (base vs candidate A/B + deterministic
 * architectural invariants).
 *
 * Measures paired base-vs-candidate runs on the same machine/browser so
 * hardware speed cancels out, and enforces two tiers of fail-closed checks:
 *
 *   Tier 1 (0%-variance deterministic invariants):
 *     - Non-zero rAF sample count & zero pageerror / console.error
 *     - Zero per-polygon DOM churn during camera/light motion
 *       (childListMutations === 0, leafAttrMutations === 0)
 *     - No DOM node bloat, leaf count increase, or `<s>` atlas strategy regression
 *     - No inline style byte bloat
 *     - No per-frame layout thrashing (CDP LayoutCount / frame)
 *
 *   Tier 2 (paired A/B timing on the same runner):
 *     - Median frame time (p50), tail frame time (p95), CDP ScriptDuration / frame
 *     - No new bimodal stall regression (p99 >= 5x p50)
 *
 * Usage:
 *   node bench/perf-gate.mjs --base-ref origin/main [options]
 *
 * Options:
 *   --base-ref <ref>      Git ref to compare against (default: origin/main)
 *   --out <dir>           Output dir for report.json & report.html
 *   --scenario <substr>   Filter scenarios by id substring (fails if 0 match)
 *   --warmup <ms>         Warmup window before sampling (default: 1000)
 *   --sample <ms>         Sampling window per scenario (default: 2500)
 *   --software-backend    Force Chromium software GL (SwiftShader, for CI)
 *   --no-sandbox          Pass --no-sandbox to Chromium
 *   --allow-self-base     Allow comparing HEAD against itself (smoke tests)
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startStaticServer } from "./http-server.mjs";
import { findCachedExecutable, launchBrowser } from "./browser-discovery.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");
const galleryDir = resolve(repoRoot, "website/public/gallery");

export const PERF_SCENARIOS = [
  {
    id: "vanilla-dyn-rot",
    title: "saucer vanilla dynamic camera rotate",
    page: "perf-vanilla.html",
    query: "mesh=saucer&mode=dynamic&motion=rot&nohud=1",
    expectZeroChildMutations: true,
    expectZeroLeafAttrMutations: true,
    expectMotion: true,
  },
  {
    id: "vanilla-dyn-light",
    title: "saucer vanilla dynamic light rotate",
    page: "perf-vanilla.html",
    query: "mesh=saucer&mode=dynamic&motion=light&nohud=1",
    expectZeroChildMutations: true,
    expectZeroLeafAttrMutations: true,
    expectMotion: true,
  },
  {
    id: "vanilla-baked-rot",
    title: "saucer vanilla baked camera rotate",
    page: "perf-vanilla.html",
    query: "mesh=saucer&mode=baked&motion=rot&nohud=1",
    expectZeroChildMutations: true,
    expectZeroLeafAttrMutations: true,
    expectMotion: true,
  },
  {
    id: "html-dyn-rot",
    title: "saucer html dynamic camera rotate",
    page: "perf-html.html",
    query: "mesh=saucer&mode=dynamic&motion=rot&nohud=1",
    expectZeroChildMutations: true,
    expectZeroLeafAttrMutations: true,
    expectMotion: true,
  },
  {
    id: "react-dyn-rot",
    title: "saucer react dynamic camera rotate",
    page: "perf-react.html",
    query: "mesh=saucer&mode=dynamic&motion=rot&nohud=1",
    expectZeroChildMutations: true,
    expectZeroLeafAttrMutations: true,
    expectMotion: true,
  },
  {
    id: "react-dyn-light",
    title: "saucer react dynamic light rotate",
    page: "perf-react.html",
    query: "mesh=saucer&mode=dynamic&motion=light&nohud=1",
    expectZeroChildMutations: true,
    expectZeroLeafAttrMutations: true,
    expectMotion: true,
  },
  {
    id: "vue-dyn-rot",
    title: "saucer vue dynamic camera rotate",
    page: "perf-vue.html",
    query: "mesh=saucer&mode=dynamic&motion=rot&nohud=1",
    expectZeroChildMutations: true,
    expectZeroLeafAttrMutations: true,
    expectMotion: true,
  },
  {
    id: "vue-dyn-light",
    title: "saucer vue dynamic light rotate",
    page: "perf-vue.html",
    query: "mesh=saucer&mode=dynamic&motion=light&nohud=1",
    expectZeroChildMutations: true,
    expectZeroLeafAttrMutations: true,
    expectMotion: true,
  },
  {
    id: "vanilla-shadow-rot",
    title: "chicken shadow floor camera rotate",
    page: "perf-vanilla.html",
    query: "mesh=chicken&mode=dynamic&motion=rot&cs=1&fv=1&fr=1&nohud=1",
    expectZeroChildMutations: true,
    expectZeroLeafAttrMutations: true,
    expectMotion: true,
  },
];

export const DEFAULT_THRESHOLDS = {
  minSamples: 5,
  maxDomNodeRatio: 1.05,
  maxDomNodeSlack: 25,
  maxStyleCharsRatio: 1.05,
  maxStyleCharsSlack: 256,
  maxLayoutPerFrameRatio: 1.25,
  maxLayoutPerFrameSlack: 0.15,
  maxLayoutPerFrameFloor: 0.25,
  maxP50Ratio: 1.25,
  maxP50SlackMs: 2.5,
  maxP50FloorMs: 19,
  maxP95Ratio: 1.35,
  maxP95SlackMs: 5.0,
  maxP95FloorMs: 26,
  maxScriptPerFrameRatio: 1.5,
  maxScriptPerFrameSlackMs: 1.5,
  maxScriptPerFrameFloorMs: 1.5,
};

const KNOWN_FLAGS = new Set([
  "--base-ref",
  "--out",
  "--scenario",
  "--warmup",
  "--sample",
  "--software-backend",
  "--no-sandbox",
  "--allow-self-base",
]);

const VALUE_FLAGS = new Set(["--base-ref", "--out", "--scenario", "--warmup", "--sample"]);

export function parsePerfCliArgs(argv) {
  const cfg = {
    baseRef: "origin/main",
    outDir: resolve(repoRoot, "bench/results/perf-gate"),
    scenarioFilter: "",
    warmupMs: 1000,
    sampleMs: 2500,
    softwareBackend: false,
    noSandbox: false,
    allowSelfBase: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (!KNOWN_FLAGS.has(arg)) {
      throw new Error(`Unknown flag: ${arg}`);
    }
    if (VALUE_FLAGS.has(arg)) {
      const val = argv[i + 1];
      if (!val || val.startsWith("--")) {
        throw new Error(`Flag ${arg} requires a value`);
      }
      i += 1;
      if (arg === "--base-ref") cfg.baseRef = val;
      else if (arg === "--out") cfg.outDir = resolve(val);
      else if (arg === "--scenario") cfg.scenarioFilter = val;
      else if (arg === "--warmup") cfg.warmupMs = Number(val);
      else if (arg === "--sample") cfg.sampleMs = Number(val);
    } else if (arg === "--software-backend") cfg.softwareBackend = true;
    else if (arg === "--no-sandbox") cfg.noSandbox = true;
    else if (arg === "--allow-self-base") cfg.allowSelfBase = true;
  }
  if (!Number.isFinite(cfg.warmupMs) || cfg.warmupMs < 0) {
    throw new Error(`Invalid --warmup value: ${cfg.warmupMs}`);
  }
  if (!Number.isFinite(cfg.sampleMs) || cfg.sampleMs <= 0) {
    throw new Error(`Invalid --sample value: ${cfg.sampleMs}`);
  }
  return cfg;
}

function quantile(sorted, q) {
  if (sorted.length === 0) return 0;
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

export function summarizeFrameTimes(dts, rawCount = dts.length) {
  if (dts.length === 0) {
    return {
      fpsP50: 0,
      fpsP95: 0,
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      sampleCount: 0,
      sampleCountRaw: rawCount,
      isBimodal: false,
    };
  }
  const sorted = [...dts].sort((a, b) => a - b);
  const p50Ms = quantile(sorted, 0.5);
  const p95Ms = quantile(sorted, 0.95);
  const p99Ms = quantile(sorted, 0.99);
  const isBimodal = p50Ms < 25 && p99Ms >= p50Ms * 5;
  return {
    fpsP50: +(1000 / p50Ms).toFixed(2),
    fpsP95: +(1000 / p95Ms).toFixed(2),
    p50Ms: +p50Ms.toFixed(2),
    p95Ms: +p95Ms.toFixed(2),
    p99Ms: +p99Ms.toFixed(2),
    sampleCount: dts.length,
    sampleCountRaw: rawCount,
    isBimodal,
  };
}

/**
 * Evaluate all fail-closed deterministic + paired A/B perf gates for one
 * scenario. Pure function so it is exhaustively unit-tested in perf-gate.test.mjs.
 */
export function evaluatePerfScenario(scenario, base, cand, thresholds = DEFAULT_THRESHOLDS) {
  const tier1Failures = [];
  const tier2Failures = [];

  if ((base.errors?.length ?? 0) > 0) {
    tier1Failures.push(`base page errors: ${base.errors.join("; ")}`);
  }
  if ((cand.errors?.length ?? 0) > 0) {
    tier1Failures.push(`candidate page errors: ${cand.errors.join("; ")}`);
  }
  if (base.sampleCount < thresholds.minSamples) {
    tier1Failures.push(`base sampleCount ${base.sampleCount} < ${thresholds.minSamples}`);
  }
  if (cand.sampleCount < thresholds.minSamples) {
    tier1Failures.push(`candidate sampleCount ${cand.sampleCount} < ${thresholds.minSamples}`);
  }
  if (typeof cand.sampleCountRaw === "number" && cand.sampleCountRaw > cand.sampleCount) {
    tier1Failures.push(
      `candidate stalled >= 2000ms (${cand.sampleCountRaw - cand.sampleCount} dropped frame sample(s))`,
    );
  }

  // Tier 1: Deterministic architectural invariants (0% machine variance).
  if (scenario.expectZeroChildMutations && cand.childListMutations > 0) {
    tier1Failures.push(`per-frame childList mutations during motion: ${cand.childListMutations} (expected 0)`);
  }
  const candDescendantAttrMutations = cand.descendantAttrMutations ?? cand.leafAttrMutations;
  if (scenario.expectZeroLeafAttrMutations && (cand.leafAttrMutations > 0 || candDescendantAttrMutations > 0)) {
    tier1Failures.push(
      `per-frame descendant attribute mutations during motion: ${candDescendantAttrMutations} (leaf=${cand.leafAttrMutations}, expected 0)`,
    );
  }
  if (scenario.expectMotion && (cand.sceneAttrMutations ?? 0) === 0) {
    tier1Failures.push("no camera/scene attribute mutations observed during motion (stalled or no-op loop)");
  }
  if (!cand.tags || !base.tags) {
    tier1Failures.push("missing renderStats DOM tags");
  } else {
    const baseTotal = (base.tags.b ?? 0) + (base.tags.i ?? 0) + (base.tags.u ?? 0) + (base.tags.s ?? 0);
    const candTotal = (cand.tags.b ?? 0) + (cand.tags.i ?? 0) + (cand.tags.u ?? 0) + (cand.tags.s ?? 0);
    if (candTotal === 0) {
      tier1Failures.push("candidate mounted 0 polygon leaves");
    }
    if (baseTotal > 0 && candTotal !== baseTotal) {
      tier1Failures.push(`mounted leaf count changed: ${baseTotal} -> ${candTotal}`);
    }
    if ((cand.tags.s ?? 0) > (base.tags.s ?? 0)) {
      tier1Failures.push(`atlas <s> fallback increased: ${base.tags.s} -> ${cand.tags.s}`);
    }
  }

  if (typeof base.domNodes === "number" && typeof cand.domNodes === "number") {
    // Exclude intentional `.polycss-bucket` Lambert wrappers (each holds >= 2
    // leaves and cuts CSS calc() work ~2x) so enabling bucketing isn't flagged
    // as DOM bloat, while guarding that bucket count never exceeds leafCount/2.
    const baseNonBucket = Math.max(0, base.domNodes - (base.buckets ?? 0));
    const candNonBucket = Math.max(0, cand.domNodes - (cand.buckets ?? 0));
    const domLimit = Math.ceil(baseNonBucket * thresholds.maxDomNodeRatio + thresholds.maxDomNodeSlack);
    if (candNonBucket > domLimit) {
      tier1Failures.push(
        `non-bucket DOM node count regressed: ${baseNonBucket} -> ${candNonBucket} (limit ${domLimit})`,
      );
    }
    if ((cand.buckets ?? 0) > Math.floor((cand.leafCount ?? 0) / 2)) {
      tier1Failures.push(
        `excessive Lambert buckets: ${cand.buckets} for ${cand.leafCount} leaves`,
      );
    }
  }

  if (typeof base.inlineStyleChars === "number" && typeof cand.inlineStyleChars === "number") {
    const styleLimit = Math.ceil(
      base.inlineStyleChars * thresholds.maxStyleCharsRatio + thresholds.maxStyleCharsSlack,
    );
    if (cand.inlineStyleChars > styleLimit) {
      tier1Failures.push(
        `inlineStyleChars regressed: ${base.inlineStyleChars} -> ${cand.inlineStyleChars} (limit ${styleLimit})`,
      );
    }
  }

  if (typeof base.layoutPerFrame === "number" && typeof cand.layoutPerFrame === "number") {
    const layoutLimit = Math.max(
      base.layoutPerFrame * thresholds.maxLayoutPerFrameRatio + thresholds.maxLayoutPerFrameSlack,
      thresholds.maxLayoutPerFrameFloor,
    );
    if (cand.layoutPerFrame > layoutLimit) {
      tier1Failures.push(
        `layout/frame regressed: ${base.layoutPerFrame.toFixed(3)} -> ${cand.layoutPerFrame.toFixed(3)} (limit ${layoutLimit.toFixed(3)})`,
      );
    }
  }

  // Tier 2: Paired same-runner A/B runtime timing checks.
  if (base.sampleCount >= thresholds.minSamples && cand.sampleCount >= thresholds.minSamples) {
    const p50Limit = Math.max(
      base.p50Ms * thresholds.maxP50Ratio + thresholds.maxP50SlackMs,
      thresholds.maxP50FloorMs,
    );
    if (cand.p50Ms > p50Limit) {
      tier2Failures.push(
        `p50 frame time regressed: ${base.p50Ms.toFixed(2)}ms -> ${cand.p50Ms.toFixed(2)}ms (limit ${p50Limit.toFixed(2)}ms)`,
      );
    }

    const p95Limit = Math.max(
      base.p95Ms * thresholds.maxP95Ratio + thresholds.maxP95SlackMs,
      thresholds.maxP95FloorMs,
    );
    if (cand.p95Ms > p95Limit) {
      tier2Failures.push(
        `p95 frame time regressed: ${base.p95Ms.toFixed(2)}ms -> ${cand.p95Ms.toFixed(2)}ms (limit ${p95Limit.toFixed(2)}ms)`,
      );
    }

    if (typeof base.scriptMsPerFrame === "number" && typeof cand.scriptMsPerFrame === "number") {
      const scriptLimit = Math.max(
        base.scriptMsPerFrame * thresholds.maxScriptPerFrameRatio + thresholds.maxScriptPerFrameSlackMs,
        thresholds.maxScriptPerFrameFloorMs,
      );
      if (cand.scriptMsPerFrame > scriptLimit) {
        tier2Failures.push(
          `script ms/frame regressed: ${base.scriptMsPerFrame.toFixed(2)}ms -> ${cand.scriptMsPerFrame.toFixed(2)}ms (limit ${scriptLimit.toFixed(2)}ms)`,
        );
      }
    }

    if (cand.isBimodal && !base.isBimodal) {
      tier2Failures.push(`new bimodal stall detected: p50=${cand.p50Ms}ms, p99=${cand.p99Ms}ms`);
    }
  }

  const failures = [...tier1Failures, ...tier2Failures];
  return {
    ok: failures.length === 0,
    failures,
    tier1Failures,
    tier2Failures,
  };
}

function metricMap(metrics) {
  const out = new Map();
  for (const m of metrics?.metrics ?? []) out.set(m.name, m.value);
  return out;
}

async function sampleScenario(browser, port, scenario, warmupMs, sampleMs) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err?.message ?? err}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
  });
  try {
    const url = `http://127.0.0.1:${port}/${scenario.page}?${scenario.query}`;
    await page.goto(url, { waitUntil: "load" });
    await page.waitForFunction(() => window.__perf__?.ready === true, null, { timeout: 30000 });
    await page.waitForTimeout(warmupMs);

    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Performance.enable");

    // Install MutationObservers on `.polycss-scene` (subtree) and `.polycss-camera`
    // (attributes only) for the exact sample window to mechanically verify both
    // active camera/light motion AND zero descendant DOM churn.
    await page.evaluate(() => {
      const scene = document.querySelector(".polycss-scene");
      const camera = document.querySelector(".polycss-camera");
      const stats = {
        childListMutations: 0,
        leafAttrMutations: 0,
        descendantAttrMutations: 0,
        sceneAttrMutations: 0,
      };
      window.__perfGateMutStats = stats;
      if (!scene) return;
      const LEAF_TAGS = new Set(["B", "I", "S", "U", "Q"]);
      const observer = new MutationObserver((records) => {
        for (const rec of records) {
          if (rec.type === "childList") {
            stats.childListMutations += rec.addedNodes.length + rec.removedNodes.length;
          } else if (rec.type === "attributes") {
            const target = rec.target;
            if (target === scene || target === camera) {
              stats.sceneAttrMutations += 1;
            } else if (target instanceof Element) {
              stats.descendantAttrMutations += 1;
              if (LEAF_TAGS.has(target.tagName)) {
                stats.leafAttrMutations += 1;
              }
            }
          }
        }
      });
      observer.observe(scene, { childList: true, attributes: true, subtree: true });
      if (camera && camera !== scene) {
        observer.observe(camera, { attributes: true, subtree: false });
      }
      window.__perfGateObserver = observer;
    });

    const metricsBefore = await cdp.send("Performance.getMetrics");
    const startIdx = await page.evaluate(() => window.__perf__.samples.length);
    await page.waitForTimeout(sampleMs);
    const metricsAfter = await cdp.send("Performance.getMetrics");

    const pageData = await page.evaluate((from) => {
      if (window.__perfGateObserver) {
        window.__perfGateObserver.disconnect();
        delete window.__perfGateObserver;
      }
      const samples = window.__perf__.samples.slice(from);
      const renderStats = window.__perf__.renderStats ?? null;
      const muts = window.__perfGateMutStats ?? {
        childListMutations: 0,
        leafAttrMutations: 0,
        descendantAttrMutations: 0,
        sceneAttrMutations: 0,
      };
      return { samples, renderStats, muts };
    }, startIdx);

    const rawDts = pageData.samples.map((s) => s.dt).filter((dt) => dt > 0);
    const dts = rawDts.filter((dt) => dt < 2000);
    const frameSummary = summarizeFrameTimes(dts, rawDts.length);

    const beforeMap = metricMap(metricsBefore);
    const afterMap = metricMap(metricsAfter);
    const frames = Math.max(1, frameSummary.sampleCount);
    const layoutDelta = Math.max(0, (afterMap.get("LayoutCount") ?? 0) - (beforeMap.get("LayoutCount") ?? 0));
    const recalcDelta = Math.max(0, (afterMap.get("RecalcStyleCount") ?? 0) - (beforeMap.get("RecalcStyleCount") ?? 0));
    const scriptSec = Math.max(0, (afterMap.get("ScriptDuration") ?? 0) - (beforeMap.get("ScriptDuration") ?? 0));
    const styleSec = Math.max(0, (afterMap.get("RecalcStyleDuration") ?? 0) - (beforeMap.get("RecalcStyleDuration") ?? 0));
    const domNodes = afterMap.get("Nodes") ?? 0;

    return {
      ...frameSummary,
      domNodes,
      tags: pageData.renderStats?.dom?.tags ?? null,
      leafCount: pageData.renderStats?.dom?.leafCount ?? 0,
      buckets: pageData.renderStats?.dom?.buckets ?? 0,
      inlineStyleChars: pageData.renderStats?.dom?.inlineStyleChars ?? 0,
      childListMutations: pageData.muts.childListMutations,
      leafAttrMutations: pageData.muts.leafAttrMutations,
      descendantAttrMutations: pageData.muts.descendantAttrMutations,
      sceneAttrMutations: pageData.muts.sceneAttrMutations,
      layoutPerFrame: +(layoutDelta / frames).toFixed(4),
      recalcStylePerFrame: +(recalcDelta / frames).toFixed(4),
      scriptMsPerFrame: +((scriptSec * 1000) / frames).toFixed(3),
      styleMsPerFrame: +((styleSec * 1000) / frames).toFixed(3),
      errors,
    };
  } finally {
    await ctx.close();
  }
}

function buildBenchBundles(packagesRoot, outDir) {
  execFileSync(
    process.execPath,
    [resolve(__dirname, "build.mjs"), "--packages-root", packagesRoot, "--out-dir", outDir],
    { cwd: repoRoot, stdio: "inherit" },
  );
}

function resolveGitSha(ref) {
  return execFileSync("git", ["rev-parse", "--verify", ref], { cwd: repoRoot, encoding: "utf8" }).trim();
}

export function renderPerfReportHtml(summary) {
  const esc = (s) =>
    String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const sorted = [...summary.results].sort((a, b) => Number(a.ok) - Number(b.ok));
  const rows = sorted
    .map((r) => {
      const status = r.ok ? "PASS" : "FAIL";
      const cls = r.ok ? "pass" : "fail";
      const reason = r.failures.length > 0 ? esc(r.failures.join(" | ")) : "—";
      return `<tr class="${cls}">
        <td><strong>${status}</strong></td>
        <td>${esc(r.id)}</td>
        <td>${r.base.p50Ms} ms</td>
        <td>${r.cand.p50Ms} ms</td>
        <td>${r.base.p95Ms} ms</td>
        <td>${r.cand.p95Ms} ms</td>
        <td>${r.base.scriptMsPerFrame} ms</td>
        <td>${r.cand.scriptMsPerFrame} ms</td>
        <td>${r.base.domNodes}</td>
        <td>${r.cand.domNodes}</td>
        <td>${r.cand.childListMutations}/${r.cand.leafAttrMutations}</td>
        <td>${reason}</td>
      </tr>`;
    })
    .join("\n");

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>PolyCSS Perf Gate — ${summary.pass ? "PASS" : "FAIL"}</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0d1117; color: #e6edf3; padding: 24px; }
    table { border-collapse: collapse; width: 100%; font-size: 13px; }
    th, td { border: 1px solid #30363d; padding: 6px 10px; text-align: left; }
    th { background: #161b22; }
    tr.fail { background: #3d1418; }
    tr.pass { background: #0f2419; }
  </style>
</head>
<body>
  <h1>PolyCSS Perf Gate: ${summary.pass ? "PASS" : "FAIL"}</h1>
  <p>Base: <code>${esc(summary.baseRef)}</code> (${esc(summary.baseSha)}) &middot; Executed: ${summary.results.length}</p>
  <table>
    <thead>
      <tr>
        <th>Status</th><th>Scenario</th><th>Base p50</th><th>Cand p50</th>
        <th>Base p95</th><th>Cand p95</th><th>Base JS/f</th><th>Cand JS/f</th>
        <th>Base Nodes</th><th>Cand Nodes</th><th>Mut (child/leaf)</th><th>Failures</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
</body>
</html>\n`;
}

export async function runPerfGate(argv) {
  const cfg = parsePerfCliArgs(argv);
  const scenarios = PERF_SCENARIOS.filter(
    (s) => !cfg.scenarioFilter || s.id.includes(cfg.scenarioFilter),
  );
  if (scenarios.length === 0) {
    throw new Error(`--scenario "${cfg.scenarioFilter}" matched 0 perf scenarios`);
  }

  const baseSha = resolveGitSha(cfg.baseRef);
  const headSha = resolveGitSha("HEAD");
  if (!cfg.allowSelfBase && baseSha === headSha) {
    // Allow dirty working tree against HEAD (common local workflow), only guard clean self-compare.
    const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: repoRoot, encoding: "utf8" }).trim();
    if (!dirty) {
      throw new Error(
        `Refusing to compare clean HEAD (${headSha.slice(0, 8)}) against itself; pass --base-ref <other> or --allow-self-base`,
      );
    }
  }

  await mkdir(cfg.outDir, { recursive: true });

  // Build candidate bundles once.
  const candGenDir = resolve(__dirname, ".generated");
  buildBenchBundles(resolve(repoRoot, "packages"), candGenDir);

  // Prepare isolated base worktree + base bundles.
  const worktreeDir = await mkdtemp(resolve(tmpdir(), "polycss-perf-base-"));
  const baseGenDir = await mkdtemp(resolve(tmpdir(), "polycss-perf-base-gen-"));
  let baseSrv = null;
  let candSrv = null;

  try {
    process.stderr.write(`[perf-gate] preparing base worktree for ${cfg.baseRef} (${baseSha.slice(0, 8)})...\n`);
    execFileSync("git", ["worktree", "add", "--detach", worktreeDir, cfg.baseRef], {
      cwd: repoRoot,
      stdio: "inherit",
    });
    buildBenchBundles(resolve(worktreeDir, "packages"), baseGenDir);

    baseSrv = await startStaticServer({
      rootDir: __dirname,
      defaultFile: "perf-vanilla.html",
      mounts: {
        "/.generated": baseGenDir,
        "/gallery": galleryDir,
      },
    });
    candSrv = await startStaticServer({
      rootDir: __dirname,
      defaultFile: "perf-vanilla.html",
      mounts: {
        "/.generated": candGenDir,
        "/gallery": galleryDir,
      },
    });

    const executablePath = (await findCachedExecutable("chromium", { headed: false })) || "";
    const results = [];
    let allPass = true;

    for (const sc of scenarios) {
      // Fresh browser per A/B pair avoids Chromium rAF exhaustion across heavy scenes
      // while keeping base and candidate on the exact same browser binary and machine state.
      const browser = await launchBrowser("chromium", {
        headed: false,
        executablePath,
        softwareBackend: cfg.softwareBackend,
        noSandbox: cfg.noSandbox,
      });
      try {
        let base = await sampleScenario(browser, baseSrv.port, sc, cfg.warmupMs, cfg.sampleMs);
        let cand = await sampleScenario(browser, candSrv.port, sc, cfg.warmupMs, cfg.sampleMs);
        let verdict = evaluatePerfScenario(sc, base, cand);
        let retried = false;
        // Retry once in reversed order (cand then base) ONLY when every deterministic
        // Tier-1 invariant passed and a noisy Tier-2 timing budget tripped on shared runners.
        if (!verdict.ok && verdict.tier1Failures.length === 0 && verdict.tier2Failures.length > 0) {
          retried = true;
          process.stderr.write(`[perf-gate] ${sc.id}: Tier-2 timing miss (${verdict.tier2Failures.join("; ")}), retrying once in reversed order...\n`);
          cand = await sampleScenario(browser, candSrv.port, sc, cfg.warmupMs, cfg.sampleMs);
          base = await sampleScenario(browser, baseSrv.port, sc, cfg.warmupMs, cfg.sampleMs);
          verdict = evaluatePerfScenario(sc, base, cand);
        }
        if (!verdict.ok) allPass = false;
        results.push({
          id: sc.id,
          title: sc.title,
          ok: verdict.ok,
          retried,
          failures: verdict.failures,
          base,
          cand,
        });
        process.stderr.write(
          `[perf-gate] ${sc.id}: ${verdict.ok ? "PASS" : "FAIL"}${retried ? " (retried)" : ""} ` +
          `p50=${base.p50Ms}->${cand.p50Ms}ms p95=${base.p95Ms}->${cand.p95Ms}ms ` +
          `js/f=${base.scriptMsPerFrame}->${cand.scriptMsPerFrame}ms ` +
          `nodes=${base.domNodes}->${cand.domNodes} mut=${cand.childListMutations}/${cand.descendantAttrMutations} motion=${cand.sceneAttrMutations}` +
          `${verdict.failures.length ? ` [${verdict.failures.join("; ")}]` : ""}\n`,
        );
      } finally {
        await browser.close();
      }
    }

    const summary = {
      pass: allPass,
      baseRef: cfg.baseRef,
      baseSha,
      headSha,
      softwareBackend: cfg.softwareBackend,
      warmupMs: cfg.warmupMs,
      sampleMs: cfg.sampleMs,
      totalExecuted: results.length,
      results,
      reportHtml: resolve(cfg.outDir, "report.html"),
    };

    await writeFile(resolve(cfg.outDir, "report.json"), JSON.stringify(summary, null, 2) + "\n");
    await writeFile(summary.reportHtml, renderPerfReportHtml(summary));
    process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
    return summary;
  } finally {
    if (baseSrv) await baseSrv.close();
    if (candSrv) await candSrv.close();
    if (existsSync(worktreeDir)) {
      try {
        execFileSync("git", ["worktree", "remove", "--force", worktreeDir], {
          cwd: repoRoot,
          stdio: "ignore",
        });
      } catch {
        await rm(worktreeDir, { recursive: true, force: true });
      }
    }
    await rm(baseGenDir, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  runPerfGate(process.argv.slice(2))
    .then((summary) => {
      process.exit(summary.pass ? 0 : 1);
    })
    .catch((err) => {
      process.stderr.write(`[perf-gate] ERROR: ${err?.message ?? err}\n`);
      process.exit(1);
    });
}
