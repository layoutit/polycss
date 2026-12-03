#!/usr/bin/env node
/**
 * Fail-closed pixelmatch static + 360° video triptych gate for PolyCSS.
 *
 * Modes:
 *   --mode strict        Compare base vs candidate static frames across all 4 renderers,
 *                        strategy fallbacks, textured leaves, shadows, translucency, and voxels.
 *   --mode oracle        Compare base and candidate static frames against base `mode=baked`.
 *   --mode parity        HEAD internal equivalence: 4-way renderer parity (vanilla vs html/react/vue),
 *                        strategy parity (default vs all-s), and vanilla dynamic vs baked.
 *   --mode ci            Alias for `strict,parity` in a single browser session (with shared static cache).
 *   --mode both          Alias for `strict,oracle`.
 *   --mode all           Alias for `strict,oracle,parity`.
 *   --mode a,b           Comma-separated combination of static suites (`strict`, `oracle`, `parity`).
 *   --mode video         Frame-locked 360° motion triptych videos (Base | Cand | Diff)
 *                        encoded to MP4 via ffmpeg; gates EVERY frame of every clip.
 *   --mode video-oracle  Frame-locked 360° motion 2×3 videos (Base | Cand | Baked +
 *                        all 3 diffs) encoded to MP4; gates EVERY frame against baked.
 *
 * Usage:
 *   node bench/visual-gate.mjs --mode parity --browsers chromium,firefox
 *   node bench/visual-gate.mjs --mode strict --base-ref main --browsers chromium,firefox
 *   node bench/visual-gate.mjs --mode video --base-ref main --out /tmp/gate
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readdirSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { isDirectRun } from "../.github/scripts/is-direct-run.mjs";
import { findFfmpeg, launchBrowser } from "./browser-discovery.mjs";
import { startStaticServer } from "./http-server.mjs";
import {
  DRIVER_HTML,
  STRICT_CASES,
  PARITY_CASES,
  ORACLE_CASES,
  VIDEO_STRICT_CASES,
  VIDEO_ORACLE_CASES,
} from "./gate/cases.mjs";
import {
  VALID_MODES,
  VALID_BROWSERS,
  resolveModeSuites,
  parseCliArgs,
  runPixelmatch,
  diffPixelmatchTriptych,
  oraclePixelmatchGrid,
  pixelmatchOpts,
  strictPass,
  parityPass,
  oraclePass,
  checkTagShift,
  renderReportHtml,
} from "./gate/report.mjs";

export {
  VALID_MODES,
  VALID_BROWSERS,
  resolveModeSuites,
  parseCliArgs,
  runPixelmatch,
  pixelmatchOpts,
  strictPass,
  parityPass,
  oraclePass,
  checkTagShift,
  renderReportHtml,
};

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");
const galleryDir = resolve(repoRoot, "website/public/gallery");

function requireFfmpeg() {
  const ff = findFfmpeg();
  if (!ff) throw new Error("ffmpeg is required for video / WebKit capture (install ffmpeg or set FFMPEG=)");
  return ff;
}

async function webkitCompositorFlush(page, holdMs) {
  // Playwright WebKit's recordVideo screencast only emits frames when the
  // compositor ticks; on static scenes with many `<s>` mask layers, WebKit's
  // GPU process finishes rasterizing mask tiles asynchronously and would
  // otherwise freeze the recording on a half-painted frame. A brief root
  // opacity nudge keeps the compositor flushing until all tiles land, then
  // restores exact opacity: 1 before the final frames are recorded.
  const totalMs = Math.max(1200, holdMs);
  await page.evaluate((ms) => {
    return new Promise((resolveDone) => {
      let k = 0;
      const timer = setInterval(() => {
        k++;
        document.documentElement.style.opacity = k % 2 ? "0.9999" : "1";
      }, 150);
      setTimeout(() => {
        clearInterval(timer);
        document.documentElement.style.opacity = "1";
        requestAnimationFrame(() => requestAnimationFrame(resolveDone));
      }, ms);
    });
  }, totalMs);
  await page.waitForTimeout(350);
}

async function readPageRenderTags(page) {
  return await page.evaluate(() => {
    const tags = window.__perf__?.renderStats?.dom?.tags;
    if (!tags) return null;
    return {
      b: Number(tags.b || 0),
      i: Number(tags.i || 0),
      u: Number(tags.u || 0),
      s: Number(tags.s || 0),
    };
  }).catch(() => null);
}

async function captureWebKitStatic(browser, viewport, url, cfg) {
  const ff = requireFfmpeg();
  const dir = mkdtempSync(join(tmpdir(), "polycss-webkit-shot-"));
  const context = await browser.newContext({ viewport, recordVideo: { dir, size: viewport } });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err?.message ?? err}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
  });
  try {
    await loadAndSettle(page, url);
    await webkitCompositorFlush(page, Math.max(2000, cfg.webkitHoldMs * 2));
    const tags = await readPageRenderTags(page);
    await context.close();
    const webm = readdirSync(dir).find((f) => f.endsWith(".webm"));
    if (!webm) throw new Error("WebKit recordVideo did not produce a .webm file");
    const file = join(dir, webm);
    const raw = execFileSync(
      ff,
      ["-loglevel", "error", "-i", file, "-vf", "crop=2:2:8:8", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
      { maxBuffer: 1 << 28 },
    );
    const totalFrames = Math.floor(raw.length / 12);
    const target = Math.max(0, totalFrames - 2);
    const buf = execFileSync(
      ff,
      [
        "-loglevel", "error",
        "-i", file,
        "-vf", `select=eq(n\\,${target})`,
        "-frames:v", "1",
        "-f", "image2pipe",
        "-vcodec", "png",
        "-",
      ],
      { maxBuffer: 1 << 28 },
    );
    return { buf, tags, errors };
  } finally {
    await context.close().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Flash-delimited WebKit recordVideo session for stepped video sequences.
 * Each frame k is bracketed by a brief #f0f corner marker before revealing the
 * settled frame; finish() finds each magenta run directly in the recorded .webm
 * and extracts the last settled frame before the next flash, making frame
 * alignment completely immune to wall-clock / FPS drift.
 */
async function openWebKitFilm(browser, viewport, cfg) {
  const ff = requireFfmpeg();
  const dir = mkdtempSync(join(tmpdir(), "polycss-webkit-film-"));
  const context = await browser.newContext({ viewport, recordVideo: { dir, size: viewport } });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err?.message ?? err}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
  });
  let markedCount = 0;

  const setFlash = async (visible) => {
    await page.evaluate((show) => {
      let ov = document.getElementById("__gate_flash");
      if (!ov) {
        ov = document.createElement("div");
        ov.id = "__gate_flash";
        ov.style.cssText = "position:fixed;top:0;left:0;width:16px;height:16px;z-index:2147483647;background:#f0f;pointer-events:none;display:none;";
        document.body.appendChild(ov);
      }
      ov.style.display = show ? "block" : "none";
    }, visible);
  };

  return {
    page,
    errors,
    async captureStep(applyFn, holdMs = cfg.webkitVideoHoldMs) {
      await setFlash(true);
      await page.waitForTimeout(160);
      await setFlash(false);
      await applyFn();
      await page.waitForTimeout(holdMs);
      return markedCount++;
    },
    async finish() {
      await context.close();
      try {
        const webm = readdirSync(dir).find((f) => f.endsWith(".webm"));
        if (!webm) throw new Error("WebKit recordVideo did not produce a .webm file");
        const file = join(dir, webm);
        const raw = execFileSync(
          ff,
          ["-loglevel", "error", "-i", file, "-vf", "crop=2:2:8:8", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
          { maxBuffer: 1 << 28 },
        );
        const totalFrames = Math.floor(raw.length / 12);
        const isMagenta = (f) => raw[f * 12 + 1] < 90 && raw[f * 12] > 150 && raw[f * 12 + 2] > 150;
        const runs = [];
        let inRun = false;
        let start = 0;
        for (let f = 0; f < totalFrames; f++) {
          if (isMagenta(f)) {
            if (!inRun) { inRun = true; start = f; }
          } else if (inRun) {
            runs.push({ start, end: f - 1 });
            inRun = false;
          }
        }
        if (inRun) runs.push({ start, end: totalFrames - 1 });
        if (runs.length < markedCount) {
          throw new Error(`WebKit film flash sync mismatch: expected ${markedCount} flashes, found ${runs.length}`);
        }
        // Use the last markedCount flashes; frame k ends just before flash k+1.
        const activeRuns = runs.slice(-markedCount);
        const targets = activeRuns.map((r, i) => {
          const nextStart = i + 1 < activeRuns.length ? activeRuns[i + 1].start : totalFrames;
          const settled = Math.max(r.end + 1, nextStart - 2);
          return Math.min(totalFrames - 1, settled);
        });
        const unique = [...new Set(targets)].sort((a, b) => a - b);
        const framesDir = join(dir, "frames");
        mkdirSync(framesDir, { recursive: true });
        if (unique.length > 0) {
          const expr = unique.map((n) => `eq(n\\,${n})`).join("+");
          execFileSync(
            ff,
            [
              "-loglevel", "error",
              "-i", file,
              "-vf", `select='${expr}'`,
              "-fps_mode", "passthrough",
              join(framesDir, "f-%06d.png"),
            ],
            { maxBuffer: 1 << 28 },
          );
        }
        const byFrame = new Map();
        for (let i = 0; i < unique.length; i++) {
          const p = join(framesDir, `f-${String(i + 1).padStart(6, "0")}.png`);
          byFrame.set(unique[i], await readFile(p));
        }
        return targets.map((n) => byFrame.get(n));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

function tryResolveAutoBaseRef() {
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
  const candidates = [];
  if (process.env.GITHUB_BASE_REF) candidates.push(`origin/${process.env.GITHUB_BASE_REF}`);
  candidates.push("origin/main", "main");
  for (const ref of candidates) {
    try {
      const mb = execFileSync("git", ["merge-base", "HEAD", ref], {
        cwd: repoRoot,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      if (mb && mb !== head) return mb.slice(0, 8);
    } catch {}
  }
  return "";
}

function buildGateBundles(packagesRoot, outDir) {
  execFileSync(
    process.execPath,
    [resolve(__dirname, "build.mjs"), "--group", "gate", "--packages-root", packagesRoot, "--out-dir", outDir],
    { cwd: repoRoot, stdio: "inherit" },
  );
}

function prepareBaseBench(cfg, modePlan) {
  const needsBase = modePlan.needsBase;
  if (!cfg.noBuild) {
    buildGateBundles(resolve(repoRoot, "packages"), resolve(cfg.candBench, ".generated"));
  }
  if (!needsBase) {
    return {
      baseRef: null,
      baseBench: cfg.candBench,
      baseGeneratedDir: null,
      baseLabel: cfg.baseLabelArg || "HEAD",
      isSelf: true,
      cleanup: () => {},
    };
  }
  if (cfg.baseBenchArg) {
    return {
      baseRef: null,
      baseBench: resolve(cfg.baseBenchArg),
      baseGeneratedDir: null,
      baseLabel: cfg.baseLabelArg || "Base",
      isSelf: false,
      cleanup: () => {},
    };
  }
  const effectiveBaseRef = cfg.baseRef || (cfg.allowSelf ? "" : tryResolveAutoBaseRef());
  if (effectiveBaseRef) {
    if (!cfg.allowSelf) {
      let resolvedBase = "";
      let resolvedHead = "";
      try {
        resolvedBase = execFileSync("git", ["rev-parse", "--verify", `${effectiveBaseRef}^{commit}`], {
          cwd: repoRoot,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }).trim();
        resolvedHead = execFileSync("git", ["rev-parse", "HEAD"], {
          cwd: repoRoot,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }).trim();
      } catch {}
      if (resolvedBase && resolvedHead && resolvedBase === resolvedHead) {
        const dirty = execFileSync("git", ["status", "--porcelain"], {
          cwd: repoRoot,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }).trim();
        if (!dirty) {
          throw new Error(
            `Refusing to silently self-diff clean HEAD against ${effectiveBaseRef} in --mode ${cfg.mode}: pass a different --base-ref or --allow-self`,
          );
        }
      }
    }
    const wtDir = mkdtempSync(join(tmpdir(), "polycss-gate-base-"));
    const baseGenDir = join(wtDir, ".gate-generated");
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      try {
        execFileSync("git", ["worktree", "remove", "--force", wtDir], { cwd: repoRoot, stdio: "ignore" });
      } catch {}
      rmSync(wtDir, { recursive: true, force: true });
    };
    const onSignal = (sig) => {
      cleanup();
      process.exit(sig === "SIGINT" ? 130 : 143);
    };
    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);
    try {
      process.stderr.write(`[gate] preparing base worktree for ${effectiveBaseRef} in ${wtDir}...\n`);
      execFileSync("git", ["worktree", "add", "--detach", wtDir, effectiveBaseRef], { cwd: repoRoot, stdio: "inherit" });
      // Bundle ONLY BASE_REF's packages/*/src using candidate's bench/build.mjs
      // and serve them under candidate's bench HTML/shared harness so harness
      // fixes never poison renderer diffs.
      buildGateBundles(resolve(wtDir, "packages"), baseGenDir);
    } catch (err) {
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      cleanup();
      throw err;
    }
    return {
      baseRef: effectiveBaseRef,
      baseBench: cfg.candBench,
      baseGeneratedDir: baseGenDir,
      baseLabel: cfg.baseLabelArg || effectiveBaseRef,
      isSelf: false,
      cleanup: () => {
        process.off("SIGINT", onSignal);
        process.off("SIGTERM", onSignal);
        cleanup();
      },
    };
  }
  if (!cfg.allowSelf) {
    throw new Error(
      `Refusing to silently self-diff in --mode ${cfg.mode}: pass --base-ref <git-ref>, --base-bench <dir>, or --allow-self`,
    );
  }
  return {
    baseRef: null,
    baseBench: cfg.candBench,
    baseGeneratedDir: null,
    baseLabel: cfg.baseLabelArg || "Self-A",
    isSelf: true,
    cleanup: () => {},
  };
}

function startServer(benchDir, { generatedDir = null } = {}) {
  return startStaticServer({
    rootDir: benchDir,
    defaultFile: "perf-vanilla.html",
    mounts: {
      "/gallery": galleryDir,
      ...(generatedDir ? { "/.generated": generatedDir } : {}),
    },
    inlineRoutes: { "/__driver__.html": DRIVER_HTML },
  });
}

async function loadAndSettle(page, url) {
  await page.goto(url, { waitUntil: "load" });
  await page.waitForFunction(() => window.__perf__?.ready === true, null, { timeout: 30000 });
  await page.waitForFunction(() => {
    const leaves = document.querySelectorAll(".polycss-scene [data-polycss-texture-backend]");
    if (leaves.length === 0) return true;
    for (const el of leaves) {
      if (el.getAttribute("data-polycss-texture-ready") !== "true") return false;
    }
    return true;
  }, null, { timeout: 10000 });
  await page.evaluate(async () => {
    const urls = new Set();
    const re = /url\((?:"|')?([^"')]+)(?:"|')?\)/g;
    for (const el of document.querySelectorAll(".polycss-scene [data-polycss-texture-backend]")) {
      const style = el.getAttribute("style") || "";
      let m;
      while ((m = re.exec(style))) urls.add(m[1]);
    }
    await Promise.race([
      Promise.all(
        [...urls].map(
          (u) =>
            new Promise((resolveDecode) => {
              const img = new Image();
              const done = () => resolveDecode();
              img.onload = () => img.decode().catch(() => {}).finally(done);
              img.onerror = done;
              img.src = u;
              if (img.complete) img.decode().catch(() => {}).finally(done);
            }),
        ),
      ),
      new Promise((r) => setTimeout(r, 3000)),
    ]);
    await Promise.race([
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
      new Promise((r) => setTimeout(r, 1500)),
    ]);
  });
}

async function captureFrame(page, url) {
  const errors = [];
  const onPageError = (err) => errors.push(`pageerror: ${err?.message ?? err}`);
  const onConsole = (msg) => {
    if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
  };
  page.on("pageerror", onPageError);
  page.on("console", onConsole);
  try {
    await loadAndSettle(page, url);
    const tags = await readPageRenderTags(page);
    const buf = await page.screenshot({ fullPage: false });
    return { buf, tags, errors };
  } finally {
    page.off("pageerror", onPageError);
    page.off("console", onConsole);
  }
}

async function loadDriver(page, port, perfPage, query) {
  const target = `/${perfPage}?${query}&sync=1`;
  await page.goto(`http://127.0.0.1:${port}/__driver__.html?target=${encodeURIComponent(target)}`, {
    waitUntil: "load",
  });
  await page.waitForFunction(() => {
    const f = document.getElementById("scene");
    return window.__driverReady === true && f?.contentWindow?.__perf__?.ready === true;
  }, null, { timeout: 30000 });
  await waitDriverSettled(page);
}

async function waitDriverSettled(page) {
  await page.waitForFunction(() => {
    const doc = document.getElementById("scene")?.contentDocument;
    if (!doc) return false;
    const leaves = doc.querySelectorAll(".polycss-scene [data-polycss-texture-backend]");
    for (const el of leaves) {
      if (el.getAttribute("data-polycss-texture-ready") !== "true") return false;
    }
    return true;
  }, null, { timeout: 15000 });
  await page.evaluate(async () => {
    const f = document.getElementById("scene");
    const win = f.contentWindow;
    const doc = f.contentDocument;
    if (!win.__gateDecodedUrls) win.__gateDecodedUrls = new Set();
    const urls = new Set();
    const re = /url\((?:"|')?([^"')]+)(?:"|')?\)/g;
    for (const el of doc.querySelectorAll(".polycss-scene [data-polycss-texture-backend]")) {
      const style = el.getAttribute("style") || "";
      let m;
      while ((m = re.exec(style))) {
        if (!win.__gateDecodedUrls.has(m[1])) urls.add(m[1]);
      }
    }
    if (urls.size > 0) {
      await Promise.race([
        Promise.all(
          [...urls].map(
            (u) =>
              new Promise((resolveDecode) => {
                const img = new win.Image();
                const done = () => {
                  win.__gateDecodedUrls.add(u);
                  resolveDecode();
                };
                img.onload = () => img.decode().catch(() => {}).finally(done);
                img.onerror = done;
                img.src = u;
                if (img.complete) img.decode().catch(() => {}).finally(done);
              }),
          ),
        ),
        new Promise((r) => win.setTimeout(r, 3000)),
      ]);
    }
    await new Promise((r) => win.setTimeout(r, 0));
    await Promise.race([
      new Promise((r) => win.requestAnimationFrame(() => win.requestAnimationFrame(() => win.requestAnimationFrame(r)))),
      new Promise((r) => win.setTimeout(r, 1500)),
    ]);
  });
}

async function stepDriverAndCapture(page, msgs) {
  await page.evaluate((steps) => window.__sendStep(steps), msgs);
  await waitDriverSettled(page);
  return await page.screenshot({ fullPage: false });
}

function openMp4Encoder(outPath, fps) {
  const ff = requireFfmpeg();
  const proc = spawn(
    ff,
    [
      "-y",
      "-loglevel", "error",
      "-f", "image2pipe",
      "-vcodec", "png",
      "-framerate", String(fps),
      "-i", "-",
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      "-crf", "16",
      "-movflags", "+faststart",
      outPath,
    ],
    { stdio: ["pipe", "ignore", "pipe"] },
  );
  let stderr = "";
  let stdinErr = null;
  proc.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
  proc.stdin.on("error", (err) => { stdinErr = err; });
  const done = new Promise((res, rej) => {
    proc.on("error", rej);
    proc.on("close", (code) => {
      if (code === 0) res();
      else rej(new Error(`ffmpeg exited ${code}: ${stderr.trim()}`));
    });
  });
  return {
    write(buf) {
      if (stdinErr) return Promise.reject(stdinErr);
      return new Promise((res, rej) => {
        if (proc.stdin.write(buf)) {
          if (stdinErr) rej(stdinErr);
          else res();
        } else {
          proc.stdin.once("drain", () => (stdinErr ? rej(stdinErr) : res()));
        }
      });
    },
    async close() {
      proc.stdin.end();
      await done;
    },
  };
}

async function launchEngine(engine, cfg) {
  return launchBrowser(engine, {
    softwareBackend: cfg.softwareBackend,
    noSandbox: cfg.noSandbox,
    extraArgs: ["--force-color-profile=srgb"],
  });
}

export async function runVisualGate(cfg) {
  const modePlan = resolveModeSuites(cfg.mode);
  const { runStrict, runOracle, runParity, runVideo, runVideoOracle, isVideoMode } = modePlan;

  // Fail closed BEFORE building worktrees or launching browsers if the filter
  // selects zero cases across the requested mode and engines.
  let plannedCases = 0;
  for (const engine of cfg.browsers) {
    if (runStrict) {
      plannedCases += STRICT_CASES.filter(
        (c) => (!c.engines || c.engines.includes(engine)) && (!cfg.caseFilter || c.id.includes(cfg.caseFilter)),
      ).length;
    }
    if (runOracle) {
      plannedCases += ORACLE_CASES.filter((c) => !cfg.caseFilter || c.id.includes(cfg.caseFilter)).length;
    }
    if (runParity) {
      plannedCases += PARITY_CASES.filter(
        (c) => (!c.engines || c.engines.includes(engine)) && (!cfg.caseFilter || c.id.includes(cfg.caseFilter)),
      ).length;
    }
    if (runVideo) {
      plannedCases += VIDEO_STRICT_CASES.filter(
        (c) => (!c.engines || c.engines.includes(engine)) && (!cfg.caseFilter || c.id.includes(cfg.caseFilter)),
      ).length;
    }
    if (runVideoOracle) {
      plannedCases += VIDEO_ORACLE_CASES.filter(
        (c) => (!c.engines || c.engines.includes(engine)) && (!cfg.caseFilter || c.id.includes(cfg.caseFilter)),
      ).length;
    }
  }
  if (plannedCases === 0) {
    throw new Error("No cases matched (--mode / --browsers / --filter); refusing to pass with 0 cases");
  }

  mkdirSync(cfg.outDir, { recursive: true });
  const baseInfo = prepareBaseBench(cfg, modePlan);
  const BASE_BENCH = baseInfo.baseBench;
  const BASE_LABEL = baseInfo.baseLabel;
  const CAND_LABEL = cfg.candLabelArg || (baseInfo.isSelf ? "Self-B" : "Patched");
  const summary = {
    mode: cfg.mode,
    suites: modePlan.suites,
    baseRef: baseInfo.baseRef,
    baseBench: BASE_BENCH,
    baseGeneratedDir: baseInfo.baseGeneratedDir,
    candBench: cfg.candBench,
    browsers: cfg.browsers,
    thresholds: {
      strict: cfg.strictThreshold,
      strictMaxMismatchPx: cfg.strictMaxMismatchPx,
      oracle: cfg.oracleThreshold,
      oracleMaxMismatchPx: cfg.oracleMaxMismatchPx,
      parity: cfg.parityThreshold,
      parityMaxMismatchPx: cfg.parityMaxMismatchPx,
      webkit: cfg.webkitThreshold,
      webkitMaxMismatchPx: cfg.webkitMaxMismatchPx,
    },
    pass: true,
    strict: [],
    oracle: [],
    parity: [],
    video: [],
    videoOracle: [],
  };

  const viewport = isVideoMode
    ? { width: cfg.videoW, height: cfg.videoH }
    : { width: 640, height: 420 };

  let baseSrv = null;
  let candSrv = null;
  let runError = null;
  try {
    baseSrv = await startServer(BASE_BENCH, { generatedDir: baseInfo.baseGeneratedDir });
    candSrv =
      baseInfo.isSelf && !baseInfo.baseGeneratedDir
        ? baseSrv
        : await startServer(cfg.candBench);
    for (const engine of cfg.browsers) {
      const browser = await launchEngine(engine, cfg);
      const isWebKit = engine === "webkit";
      const staticCache = new Map();
      try {
        const ctx = await browser.newContext({ viewport });
        const page = await ctx.newPage();
        const diffPage = await ctx.newPage();
        const captureStaticCached = async (port, perfPage, query) => {
          const key = `${port}|${perfPage}|${query}`;
          if (staticCache.has(key)) return staticCache.get(key);
          const url = `http://127.0.0.1:${port}/${perfPage}?${query}`;
          const cap = isWebKit
            ? await captureWebKitStatic(browser, viewport, url, cfg)
            : await captureFrame(page, url);
          staticCache.set(key, cap);
          return cap;
        };

        if (runStrict) {
          const cases = STRICT_CASES.filter(
            (c) => (!c.engines || c.engines.includes(engine)) && (!cfg.caseFilter || c.id.includes(cfg.caseFilter)),
          );
          const pmOpts = pixelmatchOpts(engine, "strict", cfg);
          for (const c of cases) {
            const t0 = Date.now();
            const capA = await captureStaticCached(baseSrv.port, c.page, c.query);
            const capB = await captureStaticCached(candSrv.port, c.page, c.query);
            const diff = await diffPixelmatchTriptych(diffPage, `[${engine}] ${c.title}`, BASE_LABEL, capA.buf, CAND_LABEL, capB.buf, pmOpts);
            const pngPath = resolve(cfg.outDir, `${engine}-${c.id}.png`);
            await writeFile(pngPath, diff.pngBuf);
            const errors = [...capA.errors, ...capB.errors];
            const tagCheck = checkTagShift(capA.tags, capB.tags);
            const tagsOk = !tagCheck.missing && !tagCheck.empty && (cfg.allowTagShift || tagCheck.ok);
            const ok =
              strictPass(engine, diff, cfg) &&
              errors.length === 0 &&
              tagsOk;
            if (!ok) summary.pass = false;
            const extra = [
              errors.length ? `errors=${errors.length}` : "",
              tagCheck.missing ? "tagsMissing=true" : "",
              tagCheck.empty ? "tagsEmpty=true" : "",
              !cfg.allowTagShift && !tagCheck.ok && !tagCheck.missing && !tagCheck.empty ? `tagShift=${JSON.stringify(tagCheck.shifts)}` : "",
            ].filter(Boolean).join(" ");
            process.stderr.write(
              `[gate] ${engine} strict ${c.id}: ${ok ? "PASS" : "FAIL"} pm(t=${diff.threshold})=${diff.mismatchedPx}px (${diff.mismatchPct}%) max=${diff.maxCode} changed=${diff.changedPx}px${extra ? " " + extra : ""} (${Date.now() - t0}ms)\n`,
            );
            summary.strict.push({
              browser: engine,
              id: c.id,
              ok,
              threshold: diff.threshold,
              includeAA: diff.includeAA,
              mismatchedPx: diff.mismatchedPx,
              mismatchPct: diff.mismatchPct,
              meanDelta: diff.meanDelta,
              maxCode: diff.maxCode,
              changedPx: diff.changedPx,
              tagsBase: capA.tags,
              tagsCand: capB.tags,
              tagShiftMissing: tagCheck.missing,
              tagShifts: tagCheck.shifts,
              errors,
              triptych: pngPath,
            });
          }
        }

        if (runOracle) {
          const cases = ORACLE_CASES.filter((c) => !cfg.caseFilter || c.id.includes(cfg.caseFilter));
          const pmOpts = pixelmatchOpts(engine, "oracle", cfg);
          const oraclePort = cfg.oracleFromCand ? candSrv.port : baseSrv.port;
          for (const c of cases) {
            const t0 = Date.now();
            const capBase = await captureStaticCached(baseSrv.port, c.page, c.dynQuery);
            const capCand = await captureStaticCached(candSrv.port, c.page, c.dynQuery);
            const capBaked = await captureStaticCached(oraclePort, c.page, c.bakedQuery);
            const res = await oraclePixelmatchGrid(
              diffPage,
              `[${engine}] ${c.title}`,
              BASE_LABEL,
              capBase.buf,
              CAND_LABEL,
              capCand.buf,
              capBaked.buf,
              pmOpts,
            );
            const pngPath = resolve(cfg.outDir, `${engine}-${c.id}.png`);
            await writeFile(pngPath, res.pngBuf);
            const errors = [...capBase.errors, ...capCand.errors, ...capBaked.errors];
            const tagCheckBase = checkTagShift(capBase.tags, capCand.tags);
            const tagCheckBaked = checkTagShift(capCand.tags, capBaked.tags);
            const oracleTagsValid =
              !tagCheckBase.missing && !tagCheckBase.empty &&
              !tagCheckBaked.missing && !tagCheckBaked.empty;
            const ok =
              oraclePass(engine, res.baseVsBaked, res.candVsBaked, cfg) &&
              errors.length === 0 &&
              oracleTagsValid;
            if (!ok) summary.pass = false;
            process.stderr.write(
              `[gate] ${engine} oracle ${c.id}: ${ok ? "PASS" : "FAIL"} pm(t=${pmOpts.threshold}) base=${res.baseVsBaked.mismatchedPx}px (max=${res.baseVsBaked.maxCode}) cand=${res.candVsBaked.mismatchedPx}px (max=${res.candVsBaked.maxCode})${errors.length ? ` errors=${errors.length}` : ""}${oracleTagsValid ? "" : " tagsMissingOrEmpty=true"} (${Date.now() - t0}ms)\n`,
            );
            summary.oracle.push({
              browser: engine,
              id: c.id,
              ok,
              threshold: pmOpts.threshold,
              includeAA: pmOpts.includeAA,
              oracleAnchoredOn: cfg.oracleFromCand ? "cand" : "base",
              baseVsBaked: res.baseVsBaked,
              candVsBaked: res.candVsBaked,
              baseVsCand: res.baseVsCand,
              tagShiftMissing: !oracleTagsValid,
              errors,
              triptych: pngPath,
            });
          }
        }

        if (runParity) {
          const cases = PARITY_CASES.filter(
            (c) => (!c.engines || c.engines.includes(engine)) && (!cfg.caseFilter || c.id.includes(cfg.caseFilter)),
          );
          const pmOpts = pixelmatchOpts(engine, "parity", cfg);
          const strictPmOpts = pixelmatchOpts(engine, "strict", cfg);
          for (const c of cases) {
            const t0 = Date.now();
            const capA = await captureStaticCached(candSrv.port, c.pageA, c.queryA);
            const capB = await captureStaticCached(candSrv.port, c.pageB, c.queryB);
            const casePmOpts = c.strict ? strictPmOpts : pmOpts;
            const diff = await diffPixelmatchTriptych(diffPage, `[${engine}] ${c.title}`, c.labelA, capA.buf, c.labelB, capB.buf, casePmOpts);
            const pngPath = resolve(cfg.outDir, `${engine}-${c.id}.png`);
            await writeFile(pngPath, diff.pngBuf);
            const errors = [...capA.errors, ...capB.errors];
            const tagCheck = checkTagShift(capA.tags, capB.tags);
            const enforceTags = !cfg.allowTagShift && !c.allowTagShift;
            const tagsOk = !tagCheck.missing && !tagCheck.empty && (!enforceTags || tagCheck.ok);
            const ok =
              parityPass(engine, diff, cfg, c.maxMismatchPx ?? null) &&
              errors.length === 0 &&
              tagsOk;
            if (!ok) summary.pass = false;
            const extra = [
              errors.length ? `errors=${errors.length}` : "",
              tagCheck.missing ? "tagsMissing=true" : "",
              tagCheck.empty ? "tagsEmpty=true" : "",
              enforceTags && !tagCheck.ok && !tagCheck.missing && !tagCheck.empty ? `tagShift=${JSON.stringify(tagCheck.shifts)}` : "",
            ].filter(Boolean).join(" ");
            process.stderr.write(
              `[gate] ${engine} parity ${c.id}: ${ok ? "PASS" : "FAIL"} pm(t=${diff.threshold})=${diff.mismatchedPx}px (${diff.mismatchPct}%) max=${diff.maxCode}${extra ? " " + extra : ""} (${Date.now() - t0}ms)\n`,
            );
            summary.parity.push({
              browser: engine,
              id: c.id,
              ok,
              threshold: diff.threshold,
              includeAA: diff.includeAA,
              mismatchedPx: diff.mismatchedPx,
              mismatchPct: diff.mismatchPct,
              meanDelta: diff.meanDelta,
              maxCode: diff.maxCode,
              changedPx: diff.changedPx,
              tagsA: capA.tags,
              tagsB: capB.tags,
              tagShiftMissing: tagCheck.missing || Boolean(tagCheck.empty),
              tagShifts: enforceTags ? tagCheck.shifts : {},
              errors,
              triptych: pngPath,
            });
          }
        }

        if (runVideo) {
          const basePage = isWebKit ? null : await ctx.newPage();
          const candPage = isWebKit ? null : await ctx.newPage();
          const pmOpts = pixelmatchOpts(engine, "video", cfg);
          const videoErrors = [];
          const attachErrs = (p) => {
            if (!p) return;
            p.on("pageerror", (err) => videoErrors.push(`pageerror: ${err?.message ?? err}`));
            p.on("console", (msg) => {
              if (msg.type() === "error") videoErrors.push(`console.error: ${msg.text()}`);
            });
          };
          attachErrs(basePage);
          attachErrs(candPage);
          try {
            for (const c of VIDEO_STRICT_CASES) {
              if (c.engines && !c.engines.includes(engine)) continue;
              if (cfg.caseFilter && !c.id.includes(cfg.caseFilter)) continue;
              const t0 = Date.now();
              videoErrors.length = 0;
              let shotsA = null, shotsB = null;
              if (isWebKit) {
                const recordSeq = async (port) => {
                  const film = await openWebKitFilm(browser, viewport, cfg);
                  await loadDriver(film.page, port, c.page, c.query);
                  await webkitCompositorFlush(film.page, Math.max(1800, cfg.webkitHoldMs * 2));
                  for (let k = 0; k < cfg.videoFrames; k++) {
                    const { msgs } = c.frame(k, cfg.videoFrames);
                    await film.captureStep(async () => {
                      await film.page.evaluate((steps) => window.__sendStep(steps), msgs);
                      await waitDriverSettled(film.page);
                    });
                  }
                  const out = await film.finish();
                  videoErrors.push(...film.errors);
                  return out;
                };
                shotsA = await recordSeq(baseSrv.port);
                shotsB = await recordSeq(candSrv.port);
              } else {
                await Promise.all([
                  loadDriver(basePage, baseSrv.port, c.page, c.query),
                  loadDriver(candPage, candSrv.port, c.page, c.query),
                ]);
              }
              const mp4Path = resolve(cfg.outDir, `${engine}-${c.id}.mp4`);
              const worstPngPath = resolve(cfg.outDir, `${engine}-${c.id}-worst.png`);
              const encoder = openMp4Encoder(mp4Path, cfg.videoFps);
              let encoderClosed = false;
              let worstMismatchPx = -1, worstMax = -1, worstChanged = 0, worstFrame = 0;
              let worstPngBuf = null;
              let framesWithMismatch = 0;
              let failedFrames = 0;
              const frameStats = [];
              try {
                for (let k = 0; k < cfg.videoFrames; k++) {
                  const { tag, msgs } = c.frame(k, cfg.videoFrames);
                  const shotA = isWebKit ? shotsA[k] : await stepDriverAndCapture(basePage, msgs);
                  const shotB = isWebKit ? shotsB[k] : await stepDriverAndCapture(candPage, msgs);
                  const frameTitle = `[${engine}] ${c.title} f=${k + 1}/${cfg.videoFrames} ${tag}`;
                  const diff = await diffPixelmatchTriptych(diffPage, frameTitle, BASE_LABEL, shotA, CAND_LABEL, shotB, pmOpts);
                  await encoder.write(diff.pngBuf);
                  if (diff.mismatchedPx > 0) framesWithMismatch++;
                  if (!strictPass(engine, diff, cfg)) failedFrames++;
                  if (
                    diff.mismatchedPx > worstMismatchPx ||
                    (diff.mismatchedPx === worstMismatchPx && diff.maxCode > worstMax) ||
                    (diff.mismatchedPx === worstMismatchPx && diff.maxCode === worstMax && diff.changedPx > worstChanged)
                  ) {
                    worstMismatchPx = diff.mismatchedPx;
                    worstMax = diff.maxCode;
                    worstChanged = diff.changedPx;
                    worstFrame = k;
                    worstPngBuf = diff.pngBuf;
                  }
                  frameStats.push({
                    frame: k,
                    tag,
                    mismatchedPx: diff.mismatchedPx,
                    mismatchPct: diff.mismatchPct,
                    maxCode: diff.maxCode,
                    changedPx: diff.changedPx,
                  });
                }
                encoderClosed = true;
                await encoder.close();
              } finally {
                if (!encoderClosed) await encoder.close().catch(() => {});
              }
              if (worstPngBuf) await writeFile(worstPngPath, worstPngBuf);
              const ok = failedFrames === 0 && videoErrors.length === 0;
              if (!ok) summary.pass = false;
              process.stderr.write(
                `[gate] ${engine} video ${c.id} (${cfg.videoFrames}f): ${ok ? "PASS" : "FAIL"} pm(t=${pmOpts.threshold}) worst=${worstMismatchPx}px max=${worstMax} mismatchFrames=${framesWithMismatch}/${cfg.videoFrames}${videoErrors.length ? ` errors=${videoErrors.length}` : ""} (${Date.now() - t0}ms)\n`,
              );
              summary.video.push({
                browser: engine,
                id: c.id,
                ok,
                threshold: pmOpts.threshold,
                includeAA: pmOpts.includeAA,
                frames: cfg.videoFrames,
                fps: cfg.videoFps,
                framesWithMismatch,
                failedFrames,
                worstFrame,
                worstMismatchPx,
                worstMaxCode: worstMax,
                worstChangedPx: worstChanged,
                errors: [...videoErrors],
                mp4: mp4Path,
                worstPng: worstPngPath,
                frameStats,
              });
            }
          } finally {
            if (basePage) await basePage.close();
            if (candPage) await candPage.close();
          }
        }

        if (runVideoOracle) {
          const basePage = isWebKit ? null : await ctx.newPage();
          const candPage = isWebKit ? null : await ctx.newPage();
          const bakedPage = isWebKit ? null : await ctx.newPage();
          const pmOpts = pixelmatchOpts(engine, "video-oracle", cfg);
          const oraclePort = cfg.oracleFromCand ? candSrv.port : baseSrv.port;
          const videoErrors = [];
          const attachErrs = (p) => {
            if (!p) return;
            p.on("pageerror", (err) => videoErrors.push(`pageerror: ${err?.message ?? err}`));
            p.on("console", (msg) => {
              if (msg.type() === "error") videoErrors.push(`console.error: ${msg.text()}`);
            });
          };
          attachErrs(basePage);
          attachErrs(candPage);
          try {
            for (const c of VIDEO_ORACLE_CASES) {
              if (c.engines && !c.engines.includes(engine)) continue;
              if (cfg.caseFilter && !c.id.includes(cfg.caseFilter)) continue;
              const t0 = Date.now();
              videoErrors.length = 0;
              let shotsBase = null, shotsCand = null, shotsBaked = null;
              if (isWebKit) {
                const recordDyn = async (port) => {
                  const film = await openWebKitFilm(browser, viewport, cfg);
                  await loadDriver(film.page, port, c.page, c.dynQuery);
                  await webkitCompositorFlush(film.page, Math.max(1800, cfg.webkitHoldMs * 2));
                  for (let k = 0; k < cfg.videoFrames; k++) {
                    const { msgs } = c.frame(k, cfg.videoFrames);
                    await film.captureStep(async () => {
                      await film.page.evaluate((steps) => window.__sendStep(steps), msgs);
                      await waitDriverSettled(film.page);
                    });
                  }
                  const out = await film.finish();
                  videoErrors.push(...film.errors);
                  return out;
                };
                const recordBaked = async (port) => {
                  const out = [];
                  for (let k = 0; k < cfg.videoFrames; k++) {
                    const { bakedExtra } = c.frame(k, cfg.videoFrames);
                    const bakedUrl = `http://127.0.0.1:${port}/${c.bakedPage}?${c.bakedBaseQuery}&${bakedExtra}`;
                    const cap = await captureWebKitStatic(browser, viewport, bakedUrl, cfg);
                    videoErrors.push(...cap.errors);
                    out.push(cap.buf);
                  }
                  return out;
                };
                shotsBase = await recordDyn(baseSrv.port);
                shotsCand = await recordDyn(candSrv.port);
                shotsBaked = await recordBaked(oraclePort);
              } else {
                await Promise.all([
                  loadDriver(basePage, baseSrv.port, c.page, c.dynQuery),
                  loadDriver(candPage, candSrv.port, c.page, c.dynQuery),
                ]);
              }
              const mp4Path = resolve(cfg.outDir, `${engine}-${c.id}.mp4`);
              const worstPngPath = resolve(cfg.outDir, `${engine}-${c.id}-worst.png`);
              const encoder = openMp4Encoder(mp4Path, cfg.videoFps);
              let encoderClosed = false;
              let baseWorstMax = 0, baseWorstMismatch = 0, baseSumMismatch = 0;
              let candWorstMax = 0, candWorstMismatch = 0, candSumMismatch = 0;
              let worstCandFrame = 0, worstCandScore = -1, worstPngBuf = null;
              let regressedFrames = 0;
              const frameStats = [];
              try {
                for (let k = 0; k < cfg.videoFrames; k++) {
                  const { tag, msgs, bakedExtra } = c.frame(k, cfg.videoFrames);
                  const bakedUrl = `http://127.0.0.1:${oraclePort}/${c.bakedPage}?${c.bakedBaseQuery}&${bakedExtra}`;
                  const shotBase = isWebKit ? shotsBase[k] : await stepDriverAndCapture(basePage, msgs);
                  const shotCand = isWebKit ? shotsCand[k] : await stepDriverAndCapture(candPage, msgs);
                  let shotBaked;
                  if (isWebKit) {
                    shotBaked = shotsBaked[k];
                  } else {
                    const capBaked = await captureFrame(bakedPage, bakedUrl);
                    videoErrors.push(...capBaked.errors);
                    shotBaked = capBaked.buf;
                  }
                  const frameTitle = `[${engine}] ${c.title} f=${k + 1}/${cfg.videoFrames} ${tag}`;
                  const res = await oraclePixelmatchGrid(
                    diffPage,
                    frameTitle,
                    BASE_LABEL,
                    shotBase,
                    CAND_LABEL,
                    shotCand,
                    shotBaked,
                    pmOpts,
                  );
                  await encoder.write(res.pngBuf);
                  const bv = res.baseVsBaked;
                  const cv = res.candVsBaked;
                  baseWorstMax = Math.max(baseWorstMax, bv.maxCode);
                  baseWorstMismatch = Math.max(baseWorstMismatch, bv.mismatchedPx);
                  baseSumMismatch += bv.mismatchedPx;
                  candWorstMax = Math.max(candWorstMax, cv.maxCode);
                  candWorstMismatch = Math.max(candWorstMismatch, cv.mismatchedPx);
                  candSumMismatch += cv.mismatchedPx;
                  const frameOk = oraclePass(engine, bv, cv, cfg);
                  if (!frameOk) regressedFrames++;
                  const score = cv.mismatchedPx * 1000 + cv.maxCode;
                  if (score > worstCandScore) {
                    worstCandScore = score;
                    worstCandFrame = k;
                    worstPngBuf = res.pngBuf;
                  }
                  frameStats.push({
                    frame: k,
                    tag,
                    ok: frameOk,
                    baseMismatchPx: bv.mismatchedPx,
                    baseMax: bv.maxCode,
                    candMismatchPx: cv.mismatchedPx,
                    candMax: cv.maxCode,
                  });
                }
                encoderClosed = true;
                await encoder.close();
              } finally {
                if (!encoderClosed) await encoder.close().catch(() => {});
              }
              if (worstPngBuf) await writeFile(worstPngPath, worstPngBuf);
              const ok = regressedFrames === 0 && videoErrors.length === 0;
              if (!ok) summary.pass = false;
              process.stderr.write(
                `[gate] ${engine} video-oracle ${c.id} (${cfg.videoFrames}f): ${ok ? "PASS" : "FAIL"} pm(t=${pmOpts.threshold}) baseWorst=${baseWorstMismatch}px candWorst=${candWorstMismatch}px regressed=${regressedFrames}/${cfg.videoFrames}${videoErrors.length ? ` errors=${videoErrors.length}` : ""} (${Date.now() - t0}ms)\n`,
              );
              summary.videoOracle.push({
                browser: engine,
                id: c.id,
                ok,
                threshold: pmOpts.threshold,
                includeAA: pmOpts.includeAA,
                oracleAnchoredOn: cfg.oracleFromCand ? "cand" : "base",
                frames: cfg.videoFrames,
                fps: cfg.videoFps,
                regressedFrames,
                baseWorstMismatchPx: baseWorstMismatch,
                baseAvgMismatchPx: +(baseSumMismatch / cfg.videoFrames).toFixed(1),
                baseWorstMaxCode: baseWorstMax,
                candWorstMismatchPx: candWorstMismatch,
                candAvgMismatchPx: +(candSumMismatch / cfg.videoFrames).toFixed(1),
                candWorstMaxCode: candWorstMax,
                worstCandFrame,
                errors: [...videoErrors],
                mp4: mp4Path,
                worstPng: worstPngPath,
                frameStats,
              });
            }
          } finally {
            if (basePage) await basePage.close();
            if (candPage) await candPage.close();
            if (bakedPage) await bakedPage.close();
          }
        }

        await ctx.close();
      } finally {
        await browser.close();
      }
    }
  } catch (err) {
    runError = err;
    summary.pass = false;
    summary.error = String(err?.message ?? err);
  } finally {
    if (baseSrv) await baseSrv.close();
    if (candSrv && candSrv !== baseSrv) await candSrv.close();
    baseInfo.cleanup();
  }

  const totalExecuted =
    summary.strict.length +
    summary.oracle.length +
    summary.parity.length +
    summary.video.length +
    summary.videoOracle.length;
  summary.totalExecuted = totalExecuted;
  if (!runError && totalExecuted === 0) {
    summary.pass = false;
    summary.error = "No cases executed (check --mode, --browsers, and --filter)";
    process.stderr.write(`[gate] FAIL: ${summary.error}\n`);
  }

  const reportPath = resolve(cfg.outDir, "report.json");
  const reportHtmlPath = resolve(cfg.outDir, "report.html");
  summary.reportHtml = reportHtmlPath;
  writeFileSync(reportPath, JSON.stringify(summary, null, 2) + "\n");
  writeFileSync(reportHtmlPath, renderReportHtml(summary));
  if (runError) throw runError;
  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

if (isDirectRun(import.meta.url)) {
  (async () => {
    const cfg = parseCliArgs(process.argv.slice(2));
    const summary = await runVisualGate(cfg);
    process.exit(summary.pass ? 0 : 1);
  })().catch((err) => {
    console.error(`[gate] ERROR: ${err?.message ?? err}`);
    process.exit(1);
  });
}
