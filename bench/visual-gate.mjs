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
import { createServer } from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, realpathSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { chromiumArgsWithGpuDefault } from "./chromium-defaults.mjs";
import { findCachedExecutable, findFfmpeg, loadPlaywright } from "./browser-discovery.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");
const galleryDir = resolve(repoRoot, "website/public/gallery");

export const VALID_MODES = ["strict", "oracle", "parity", "ci", "both", "all", "video", "video-oracle"];
export const VALID_BROWSERS = ["chromium", "firefox", "webkit"];

const STATIC_SUITE_TOKENS = new Set(["strict", "oracle", "parity"]);
const VIDEO_SUITE_TOKENS = new Set(["video", "video-oracle"]);
const MODE_ALIASES = {
  ci: ["strict", "parity"],
  both: ["strict", "oracle"],
  all: ["strict", "oracle", "parity"],
};

export function resolveModeSuites(modeStr) {
  const rawTokens = String(modeStr || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (rawTokens.length === 0) {
    throw new Error(`Invalid --mode "${modeStr}" (expected one of: ${VALID_MODES.join(", ")}, or comma-separated static suites)`);
  }
  const expanded = [];
  for (const tok of rawTokens) {
    if (MODE_ALIASES[tok]) {
      expanded.push(...MODE_ALIASES[tok]);
    } else if (STATIC_SUITE_TOKENS.has(tok) || VIDEO_SUITE_TOKENS.has(tok)) {
      expanded.push(tok);
    } else {
      throw new Error(`Invalid --mode "${modeStr}" (unknown token "${tok}"; expected one of: ${VALID_MODES.join(", ")})`);
    }
  }
  const suites = [...new Set(expanded)];
  const hasVideo = suites.some((s) => VIDEO_SUITE_TOKENS.has(s));
  const hasStatic = suites.some((s) => STATIC_SUITE_TOKENS.has(s));
  if (hasVideo && (hasStatic || suites.length > 1)) {
    throw new Error(`Invalid --mode "${modeStr}": video modes cannot be combined with other suites`);
  }
  return {
    suites,
    runStrict: suites.includes("strict"),
    runOracle: suites.includes("oracle"),
    runParity: suites.includes("parity"),
    runVideo: suites.includes("video"),
    runVideoOracle: suites.includes("video-oracle"),
    needsBase: suites.some((s) => s !== "parity"),
    isVideoMode: hasVideo,
  };
}

const VALUE_FLAGS = new Set([
  "mode",
  "base-ref",
  "base-bench",
  "cand-bench",
  "base-label",
  "cand-label",
  "out",
  "browsers",
  "threshold",
  "max-mismatch-px",
  "oracle-threshold",
  "oracle-max-mismatch-px",
  "parity-threshold",
  "parity-max-mismatch-px",
  "webkit-threshold",
  "webkit-max-mismatch-px",
  "webkit-hold-ms",
  "webkit-video-hold-ms",
  "filter",
  "frames",
  "fps",
  "vw",
  "vh",
]);

const BOOL_FLAGS = new Set([
  "software-backend",
  "no-sandbox",
  "allow-self",
  "no-build",
  "allow-tag-shift",
  "oracle-from-cand",
]);

export function parseCliArgs(argv) {
  const vals = new Map();
  const bools = new Set();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (!arg.startsWith("--")) {
      throw new Error(`Unexpected positional argument: ${arg}`);
    }
    const name = arg.slice(2);
    if (BOOL_FLAGS.has(name)) {
      bools.add(name);
      continue;
    }
    if (VALUE_FLAGS.has(name)) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) {
        throw new Error(`Flag --${name} requires a value`);
      }
      vals.set(name, next);
      i++;
      continue;
    }
    throw new Error(`Unknown flag: --${name}`);
  }

  const getStr = (k, dflt = "") => (vals.has(k) ? vals.get(k) : dflt);
  const getNum = (k, dflt, { min = 0 } = {}) => {
    if (!vals.has(k)) return dflt;
    const n = Number(vals.get(k));
    if (!Number.isFinite(n) || n < min) {
      throw new Error(`Invalid numeric value for --${k}: "${vals.get(k)}" (must be >= ${min})`);
    }
    return n;
  };

  const mode = getStr("mode", "strict");
  const modePlan = resolveModeSuites(mode);

  const rawBrowsers = getStr("browsers", "chromium,firefox")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (rawBrowsers.length === 0) {
    throw new Error(`--browsers must list at least one engine (${VALID_BROWSERS.join(", ")})`);
  }
  const invalidBrowsers = rawBrowsers.filter((b) => !VALID_BROWSERS.includes(b));
  if (invalidBrowsers.length > 0) {
    throw new Error(
      `Invalid --browsers value(s): ${invalidBrowsers.join(", ")} (expected subset of: ${VALID_BROWSERS.join(", ")})`,
    );
  }
  const browsers = [...new Set(rawBrowsers)];

  return {
    mode,
    suites: modePlan.suites,
    baseRef: getStr("base-ref", ""),
    baseBenchArg: getStr("base-bench", ""),
    candBench: resolve(getStr("cand-bench", __dirname)),
    baseLabelArg: getStr("base-label", ""),
    candLabelArg: getStr("cand-label", ""),
    outDir: resolve(getStr("out", resolve(repoRoot, "bench/results/visual-gate"))),
    browsers,
    strictThreshold: getNum("threshold", 0, { min: 0 }),
    strictMaxMismatchPx: getNum("max-mismatch-px", 0, { min: 0 }),
    oracleThreshold: getNum("oracle-threshold", 0.05, { min: 0 }),
    oracleMaxMismatchPx: getNum("oracle-max-mismatch-px", 50, { min: 0 }),
    parityThreshold: getNum("parity-threshold", 0.05, { min: 0 }),
    parityMaxMismatchPx: getNum("parity-max-mismatch-px", 0, { min: 0 }),
    webkitThreshold: getNum("webkit-threshold", 0.1, { min: 0 }),
    webkitMaxMismatchPx: getNum("webkit-max-mismatch-px", 10, { min: 0 }),
    webkitHoldMs: Math.max(80, Math.round(getNum("webkit-hold-ms", 800, { min: 1 }))),
    webkitVideoHoldMs: Math.max(80, Math.round(getNum("webkit-video-hold-ms", 500, { min: 1 }))),
    caseFilter: getStr("filter", ""),
    softwareBackend: bools.has("software-backend"),
    noSandbox:
      bools.has("no-sandbox") ||
      process.env.CI === "true" ||
      process.env.POLYCSS_BROWSER_NO_SANDBOX === "1",
    allowSelf: bools.has("allow-self"),
    noBuild: bools.has("no-build"),
    allowTagShift: bools.has("allow-tag-shift"),
    oracleFromCand: bools.has("oracle-from-cand"),
    videoFrames: Math.max(2, Math.round(getNum("frames", 36, { min: 2 }))),
    videoFps: Math.max(1, Math.round(getNum("fps", 12, { min: 1 }))),
    videoW: Math.max(160, Math.round(getNum("vw", 480, { min: 160 }) / 2) * 2),
    videoH: Math.max(120, Math.round(getNum("vh", 320, { min: 120 }) / 2) * 2),
  };
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".obj": "text/plain; charset=utf-8",
  ".mtl": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gltf": "application/json; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".vox": "application/octet-stream",
};

const WEBKIT_VIDEO_FPS = 25;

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

const DRIVER_HTML = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    html, body, iframe { margin: 0; padding: 0; width: 100%; height: 100%; border: 0; overflow: hidden; background: #0f141c; display: block; }
  </style>
</head>
<body>
  <iframe id="scene"></iframe>
  <script>
    const params = new URLSearchParams(location.search);
    const target = params.get("target") || "perf-vanilla.html";
    const frame = document.getElementById("scene");
    window.__driverReady = false;
    window.addEventListener("message", (e) => {
      if (e.data && e.data.kind === "ready") window.__driverReady = true;
    });
    window.__sendStep = (msgs) => {
      for (const m of msgs) frame.contentWindow.postMessage(m, "*");
    };
    frame.src = target;
  </script>
</body>
</html>`;

function startServer(benchDir, { generatedDir = null } = {}) {
  return new Promise((res, rej) => {
    const server = createServer(async (req, response) => {
      const u = new URL(req.url, "http://localhost");
      const safe = u.pathname.replace(/\/+/g, "/");
      if (safe === "/__driver__.html") {
        response.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        });
        response.end(DRIVER_HTML);
        return;
      }
      if (safe.includes("..")) {
        response.writeHead(403);
        response.end();
        return;
      }
      let abs;
      if (safe.startsWith("/gallery/")) {
        abs = resolve(galleryDir, safe.slice("/gallery/".length));
      } else if (generatedDir && safe.startsWith("/.generated/")) {
        abs = resolve(generatedDir, safe.slice("/.generated/".length));
      } else {
        abs = resolve(benchDir, safe.slice(1) || "perf-vanilla.html");
      }
      let data;
      try {
        data = await readFile(abs);
      } catch (err) {
        response.writeHead(404);
        response.end(String(err?.message ?? err));
        return;
      }
      response.writeHead(200, {
        "Content-Type": MIME[extname(abs).toLowerCase()] || "application/octet-stream",
        "Cache-Control": "no-store",
      });
      response.end(data);
    });
    server.on("error", rej);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      res({ server, port: typeof addr === "object" && addr ? addr.port : 0 });
    });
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

function dirFromAzEl(azDeg, elDeg) {
  const az = (azDeg * Math.PI) / 180;
  const el = (elDeg * Math.PI) / 180;
  const cosEl = Math.cos(el);
  return [cosEl * Math.sin(az), cosEl * Math.cos(az), Math.sin(el)];
}

function lerpHexColor(t) {
  // Smooth cycle across white -> pure red -> pure green -> pure blue -> white
  const stops = [
    [255, 255, 255],
    [255, 0, 0],
    [0, 255, 0],
    [0, 128, 255],
    [255, 255, 255],
  ];
  const scaled = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = stops[idx], b = stops[idx + 1];
  const hex = (v) => Math.round(v).toString(16).padStart(2, "0");
  return `#${hex(a[0] + (b[0] - a[0]) * frac)}${hex(a[1] + (b[1] - a[1]) * frac)}${hex(a[2] + (b[2] - a[2]) * frac)}`;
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

export function runPixelmatch(bufA, bufB, { threshold, includeAA }) {
  const imgA = PNG.sync.read(bufA);
  const imgB = PNG.sync.read(bufB);
  if (imgA.width !== imgB.width || imgA.height !== imgB.height) {
    throw new Error(`PNG size mismatch: ${imgA.width}x${imgA.height} vs ${imgB.width}x${imgB.height}`);
  }
  const { width: w, height: h } = imgA;
  const diffPng = new PNG({ width: w, height: h });
  const mismatchedPx = pixelmatch(imgA.data, imgB.data, diffPng.data, w, h, {
    threshold,
    includeAA,
    alpha: 0.15,
    diffColor: [255, 40, 180],
    aaColor: [140, 148, 160],
  });
  let sum = 0;
  let maxCode = 0;
  let changedPx = 0;
  const dA = imgA.data;
  const dB = imgB.data;
  for (let i = 0; i < dA.length; i += 4) {
    const dr = Math.abs(dA[i] - dB[i]);
    const dg = Math.abs(dA[i + 1] - dB[i + 1]);
    const db = Math.abs(dA[i + 2] - dB[i + 2]);
    const m = Math.max(dr, dg, db);
    sum += dr + dg + db;
    if (m > maxCode) maxCode = m;
    if (m > 0) changedPx++;
  }
  return {
    diffBuf: PNG.sync.write(diffPng),
    threshold,
    includeAA,
    mismatchedPx,
    mismatchPct: +((mismatchedPx / (w * h)) * 100).toFixed(4),
    meanDelta: +(sum / (w * h * 3) / 255).toFixed(6),
    maxCode,
    changedPx,
  };
}

async function composeGridTriptych(page, rows, header = 32) {
  const serializedRows = rows.map((row) =>
    row.map((cell) => ({ label: cell.label, b64: cell.buf.toString("base64") })),
  );
  const pngB64 = await page.evaluate(
    async ({ rows: rws, header: hdr }) => {
      const load = async (b64) => {
        const img = new Image();
        img.src = "data:image/png;base64," + b64;
        await img.decode();
        return img;
      };
      const loaded = await Promise.all(
        rws.map((row) => Promise.all(row.map(async (c) => ({ label: c.label, img: await load(c.b64) })))),
      );
      const cols = loaded[0].length;
      const w = loaded[0][0].img.naturalWidth;
      const h = loaded[0][0].img.naturalHeight;
      const pad = 4;
      const rowH = h + hdr;
      const out = document.createElement("canvas");
      out.width = w * cols + pad * (cols - 1);
      out.height = rowH * loaded.length + pad * (loaded.length - 1);
      const ox = out.getContext("2d");
      ox.fillStyle = "#0b0e14";
      ox.fillRect(0, 0, out.width, out.height);
      ox.fillStyle = "#e2e8f0";
      ox.font = "bold 12px ui-monospace, SFMono-Regular, Menlo, monospace";

      for (let r = 0; r < loaded.length; r++) {
        const y0 = r * (rowH + pad);
        for (let c = 0; c < cols; c++) {
          const x0 = c * (w + pad);
          ox.drawImage(loaded[r][c].img, x0, y0 + hdr);
          ox.save();
          ox.beginPath();
          ox.rect(x0 + 8, y0, w - 12, hdr);
          ox.clip();
          ox.fillText(loaded[r][c].label, x0 + 8, y0 + Math.round(hdr * 0.66));
          ox.restore();
        }
      }
      return out.toDataURL("image/png").split(",")[1];
    },
    { rows: serializedRows, header },
  );
  return Buffer.from(pngB64, "base64");
}

async function diffPixelmatchTriptych(page, title, labelA, bufA, labelB, bufB, opts) {
  const pm = runPixelmatch(bufA, bufB, opts);
  const pngBuf = await composeGridTriptych(
    page,
    [[
      { label: `${title} — ${labelA}`, buf: bufA },
      { label: labelB, buf: bufB },
      { label: `pixelmatch(t=${pm.threshold}) px=${pm.mismatchedPx} max=${pm.maxCode}`, buf: pm.diffBuf },
    ]],
    32,
  );
  return {
    pngBuf,
    threshold: pm.threshold,
    includeAA: pm.includeAA,
    mismatchedPx: pm.mismatchedPx,
    mismatchPct: pm.mismatchPct,
    meanDelta: pm.meanDelta,
    maxCode: pm.maxCode,
    changedPx: pm.changedPx,
  };
}

async function oraclePixelmatchGrid(page, title, labelBase, bufBase, labelCand, bufCand, bufBaked, opts) {
  const bv = runPixelmatch(bufBase, bufBaked, opts);
  const cv = runPixelmatch(bufCand, bufBaked, opts);
  const bc = runPixelmatch(bufBase, bufCand, opts);
  const pngBuf = await composeGridTriptych(
    page,
    [
      [
        { label: `${title} — ${labelBase}`, buf: bufBase },
        { label: labelCand, buf: bufCand },
        { label: "Baked Oracle (shadePolygon)", buf: bufBaked },
      ],
      [
        { label: `pm(t=${bv.threshold}) ${labelBase} vs Baked: ${bv.mismatchedPx}px max=${bv.maxCode}`, buf: bv.diffBuf },
        { label: `pm(t=${cv.threshold}) ${labelCand} vs Baked: ${cv.mismatchedPx}px max=${cv.maxCode}`, buf: cv.diffBuf },
        { label: `pm(t=${bc.threshold}) ${labelBase} vs ${labelCand}: ${bc.mismatchedPx}px max=${bc.maxCode}`, buf: bc.diffBuf },
      ],
    ],
    28,
  );
  const pick = (r) => ({
    threshold: r.threshold,
    mismatchedPx: r.mismatchedPx,
    mismatchPct: r.mismatchPct,
    meanDelta: r.meanDelta,
    maxCode: r.maxCode,
    changedPx: r.changedPx,
  });
  return {
    pngBuf,
    baseVsBaked: pick(bv),
    candVsBaked: pick(cv),
    baseVsCand: pick(bc),
  };
}

const STRICT_CASES = [
  { id: "saucer-vanilla", title: "saucer vanilla dyn", page: "perf-vanilla.html", query: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1" },
  { id: "saucer-html", title: "saucer html dyn", page: "perf-html.html", query: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1" },
  { id: "saucer-react", title: "saucer react dyn", page: "perf-react.html", query: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1" },
  { id: "saucer-vue", title: "saucer vue dyn", page: "perf-vue.html", query: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1" },
  { id: "saucer-all-s", title: "saucer all-s dyn", page: "perf-vanilla.html", query: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&disableStrategies=b,i,u&nohud=1", engines: ["chromium"] },
  { id: "chicken-all-s", title: "chicken all-s dyn", page: "perf-vanilla.html", query: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&disableStrategies=b,i,u&nohud=1" },
  { id: "chicken-az0", title: "chicken az=0 dyn", page: "perf-vanilla.html", query: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&nohud=1" },
  { id: "chicken-shadow-floor", title: "chicken shadow floor", page: "perf-vanilla.html", query: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&fv=1&fr=1&nohud=1" },
  { id: "chicken-shadow-self", title: "chicken shadow self", page: "perf-vanilla.html", query: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&ss=1&fv=1&fr=1&nohud=1" },
  { id: "synth-glass-dyn", title: "synth-glass translucent", page: "perf-vanilla.html", query: "mesh=synth-glass&mode=dynamic&motion=none&az=40&el=45&nohud=1" },
  { id: "rock1-az0", title: "rock1 tex az=0 dyn", page: "perf-vanilla.html", query: "mesh=rock1&mode=dynamic&motion=none&az=0&el=45&nohud=1" },
  { id: "coliseum-no-i", title: "coliseum no-i dyn", page: "perf-vanilla.html", query: "mesh=coliseum&mode=dynamic&motion=none&az=40&el=45&disableStrategies=i&nohud=1" },
  { id: "treasure-top", title: "treasure vox top", page: "perf-vanilla.html", query: "mesh=treasure&mode=baked&motion=none&rotX=65&rotY=45&nohud=1" },
  { id: "treasure-bottom", title: "treasure vox bot", page: "perf-vanilla.html", query: "mesh=treasure&mode=baked&motion=none&rotX=120&rotY=45&nohud=1" },
];

// HEAD internal equivalence cases: zero committed PNG baselines, zero worktrees.
// Compares vanilla vs html/react/vue, default strategies vs all-s fallback, and
// vanilla dynamic vs baked colored light on the same scene.
const PARITY_CASES = [
  {
    id: "parity-saucer-html",
    title: "saucer vanilla vs html",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    labelB: "HTML",
    pageB: "perf-html.html",
    queryB: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
  },
  {
    id: "parity-saucer-react",
    title: "saucer vanilla vs react",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    labelB: "React",
    pageB: "perf-react.html",
    queryB: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    maxMismatchPx: { chromium: 60, firefox: 150 },
  },
  {
    id: "parity-saucer-vue",
    title: "saucer vanilla vs vue",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    labelB: "Vue",
    pageB: "perf-vue.html",
    queryB: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    maxMismatchPx: { chromium: 60, firefox: 150 },
  },
  {
    id: "parity-react-vs-vue-saucer",
    title: "saucer react vs vue",
    labelA: "React",
    pageA: "perf-react.html",
    queryA: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    labelB: "Vue",
    pageB: "perf-vue.html",
    queryB: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    maxMismatchPx: { chromium: 10, firefox: 10 },
  },
  {
    // Note: on main, vanilla and React/Vue disagree on inverse-rotated dynamic
    // light axes (~6.4k px); gate React vs Vue here until fixed in the renderer.
    id: "parity-chicken-rot-react-vs-vue",
    title: "rotated chicken react vs vue",
    labelA: "React",
    pageA: "perf-react.html",
    queryA: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
    labelB: "Vue",
    pageB: "perf-vue.html",
    queryB: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
    maxMismatchPx: { chromium: 10, firefox: 10 },
  },
  {
    id: "parity-rock1-react",
    title: "rock1 tex vanilla vs react",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=rock1&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    labelB: "React",
    pageB: "perf-react.html",
    queryB: "mesh=rock1&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    maxMismatchPx: { chromium: 25, firefox: 1000 },
  },
  {
    id: "parity-rock1-vue",
    title: "rock1 tex vanilla vs vue",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=rock1&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    labelB: "Vue",
    pageB: "perf-vue.html",
    queryB: "mesh=rock1&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    maxMismatchPx: { chromium: 25, firefox: 1000 },
  },
  {
    // Note: Firefox currently exhibits a pre-existing 3D floor-plane clipping
    // divergence (~13k px) between vanilla and React/Vue; keep Chromium gated
    // here and gate React vs Vue across both engines until fixed in renderer.
    id: "parity-shadow-react",
    title: "shadow floor vanilla vs react",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&fv=1&fr=1&nohud=1",
    labelB: "React",
    pageB: "perf-react.html",
    queryB: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&fv=1&fr=1&nohud=1",
    engines: ["chromium"],
    maxMismatchPx: 25,
  },
  {
    id: "parity-shadow-vue",
    title: "shadow floor vanilla vs vue",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&fv=1&fr=1&nohud=1",
    labelB: "Vue",
    pageB: "perf-vue.html",
    queryB: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&fv=1&fr=1&nohud=1",
    engines: ["chromium"],
    maxMismatchPx: 25,
  },
  {
    id: "parity-shadow-react-vs-vue",
    title: "shadow floor react vs vue",
    labelA: "React",
    pageA: "perf-react.html",
    queryA: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&fv=1&fr=1&nohud=1",
    labelB: "Vue",
    pageB: "perf-vue.html",
    queryB: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&fv=1&fr=1&nohud=1",
    maxMismatchPx: 10,
  },
  {
    // synth-glass is a 6-face axis-aligned box: vanilla's voxel fast path culls
    // the 3 back-facing quads (b=3), while React/Vue keep all 6 mounted (b=6).
    id: "parity-glass-react",
    title: "synth-glass vanilla vs react",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=synth-glass&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    labelB: "React",
    pageB: "perf-react.html",
    queryB: "mesh=synth-glass&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    allowTagShift: true,
  },
  {
    id: "parity-glass-vue",
    title: "synth-glass vanilla vs vue",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=synth-glass&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    labelB: "Vue",
    pageB: "perf-vue.html",
    queryB: "mesh=synth-glass&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    allowTagShift: true,
  },
  {
    id: "parity-strategy-chicken",
    title: "chicken default vs all-s",
    labelA: "Default",
    pageA: "perf-vanilla.html",
    queryA: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    labelB: "All-S",
    pageB: "perf-vanilla.html",
    queryB: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&disableStrategies=b,i,u&nohud=1",
    maxMismatchPx: { chromium: 950, firefox: 1500 },
    allowTagShift: true,
  },
  {
    id: "parity-dyn-vs-baked-react",
    title: "chicken red dyn vs baked (react)",
    labelA: "Dynamic",
    pageA: "perf-react.html",
    queryA: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&dc=%23ff0000&di=3&ac=%23000000&ai=0&nohud=1",
    labelB: "Baked",
    pageB: "perf-react.html",
    queryB: "mesh=chicken&mode=baked&motion=none&az=0&el=45&dc=%23ff0000&di=3&ac=%23000000&ai=0&nohud=1",
    allowTagShift: true,
  },
];

const ORACLE_CASES = [
  {
    id: "oracle-chicken-white",
    title: "chicken white light (react)",
    page: "perf-react.html",
    dynQuery: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    bakedQuery: "mesh=chicken&mode=baked&motion=none&az=0&el=45&nohud=1",
  },
  {
    id: "oracle-chicken-red-light",
    title: "chicken #ff0000 light i=3 (react)",
    page: "perf-react.html",
    dynQuery: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&dc=%23ff0000&di=3&ac=%23000000&ai=0&nohud=1",
    bakedQuery: "mesh=chicken&mode=baked&motion=none&az=0&el=45&dc=%23ff0000&di=3&ac=%23000000&ai=0&nohud=1",
  },
  {
    id: "oracle-chicken-rotated-react",
    title: "rotated chicken (react)",
    page: "perf-react.html",
    dynQuery: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
    bakedQuery: "mesh=chicken&mode=baked&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
  },
  {
    id: "oracle-chicken-rotated-vue",
    title: "rotated chicken (vue)",
    page: "perf-vue.html",
    dynQuery: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
    bakedQuery: "mesh=chicken&mode=baked&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
  },
  {
    id: "oracle-saucer-white",
    title: "saucer white light (react)",
    page: "perf-react.html",
    dynQuery: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    bakedQuery: "mesh=saucer&mode=baked&motion=none&az=40&el=45&nohud=1",
  },
];

const VIDEO_STRICT_CASES = [
  {
    id: "video-saucer-light",
    title: "saucer 360 light",
    page: "perf-vanilla.html",
    query: "mesh=saucer&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    frame(k, n) {
      const az = (k / n) * 360;
      const el = 45 + 25 * Math.sin((k / n) * Math.PI * 2);
      return {
        tag: `az=${az.toFixed(0)} el=${el.toFixed(0)}`,
        msgs: [{ kind: "set-light", dir: dirFromAzEl(az, el), intensity: 1, color: "#ffffff" }],
      };
    },
  },
  {
    id: "video-saucer-camera",
    title: "saucer 360 camera",
    page: "perf-vanilla.html",
    query: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    frame(k, n) {
      const rotY = (k / n) * 360;
      const rotX = 60 + 25 * Math.sin((k / n) * Math.PI * 2);
      return {
        tag: `rx=${rotX.toFixed(0)} ry=${rotY.toFixed(0)}`,
        msgs: [{ kind: "set-camera", rotX, rotY }],
      };
    },
  },
  {
    id: "video-coliseum-orbit",
    title: "coliseum no-i orbit",
    page: "perf-vanilla.html",
    query: "mesh=coliseum&mode=dynamic&motion=none&az=40&el=45&disableStrategies=i&nohud=1",
    frame(k, n) {
      const rotY = (k / n) * 360;
      const az = (40 + (k / n) * 360) % 360;
      return {
        tag: `ry=${rotY.toFixed(0)} az=${az.toFixed(0)}`,
        msgs: [
          { kind: "set-camera", rotX: 65, rotY },
          { kind: "set-light", dir: dirFromAzEl(az, 45), intensity: 1, color: "#ffffff" },
        ],
      };
    },
  },
  {
    id: "video-rock1-light",
    title: "rock1 tex 360 light",
    page: "perf-vanilla.html",
    query: "mesh=rock1&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    frame(k, n) {
      const az = (k / n) * 360;
      return {
        tag: `az=${az.toFixed(0)}`,
        msgs: [{ kind: "set-light", dir: dirFromAzEl(az, 45), intensity: 1, color: "#ffffff" }],
      };
    },
  },
  {
    id: "video-treasure-camera",
    title: "treasure vox 360 cam",
    page: "perf-vanilla.html",
    query: "mesh=treasure&mode=baked&motion=none&rotX=65&rotY=45&nohud=1",
    frame(k, n) {
      const rotY = (k / n) * 360;
      const rotX = 85 + 50 * Math.sin((k / n) * Math.PI * 2);
      return {
        tag: `rx=${rotX.toFixed(0)} ry=${rotY.toFixed(0)}`,
        msgs: [{ kind: "set-camera", rotX, rotY }],
      };
    },
  },
];

const VIDEO_ORACLE_CASES = [
  {
    id: "video-oracle-saucer-light",
    title: "saucer 360 light (react)",
    page: "perf-react.html",
    bakedPage: "perf-react.html",
    dynQuery: "mesh=saucer&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    bakedBaseQuery: "mesh=saucer&mode=baked&motion=none&nohud=1",
    frame(k, n) {
      const az = (k / n) * 360;
      const el = 45 + 25 * Math.sin((k / n) * Math.PI * 2);
      const dir = dirFromAzEl(az, el);
      return {
        tag: `az=${az.toFixed(0)} el=${el.toFixed(0)}`,
        msgs: [{ kind: "set-light", dir, intensity: 1, color: "#ffffff" }],
        bakedExtra: `dx=${dir[0].toFixed(5)}&dy=${dir[1].toFixed(5)}&dz=${dir[2].toFixed(5)}&di=1&dc=%23ffffff`,
      };
    },
  },
  {
    id: "video-oracle-chicken-color",
    title: "chicken 360 color",
    page: "perf-react.html",
    bakedPage: "perf-react.html",
    dynQuery: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&di=2.5&ai=0.1&nohud=1",
    bakedBaseQuery: "mesh=chicken&mode=baked&motion=none&nohud=1",
    frame(k, n) {
      const t = k / n;
      const az = t * 360;
      const dir = dirFromAzEl(az, 40);
      const color = lerpHexColor(t);
      return {
        tag: `az=${az.toFixed(0)} ${color}`,
        msgs: [
          { kind: "set-light", dir, intensity: 2.5, color },
          { kind: "set-ambient", intensity: 0.1, color: "#ffffff" },
        ],
        bakedExtra: `dx=${dir[0].toFixed(5)}&dy=${dir[1].toFixed(5)}&dz=${dir[2].toFixed(5)}&di=2.5&dc=${encodeURIComponent(color)}&ai=0.1&ac=%23ffffff`,
      };
    },
  },
  {
    id: "video-oracle-chicken-tumble-react",
    title: "chicken 360 tumble (react)",
    page: "perf-react.html",
    bakedPage: "perf-react.html",
    dynQuery: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&nohud=1",
    bakedBaseQuery: "mesh=chicken&mode=baked&motion=none&az=40&el=35&nohud=1",
    frame(k, n) {
      const t = k / n;
      const rx = 25 * Math.sin(t * Math.PI * 2);
      const ry = t * 360;
      const rz = 20 * Math.cos(t * Math.PI * 2);
      return {
        tag: `r=[${rx.toFixed(0)},${ry.toFixed(0)},${rz.toFixed(0)}]`,
        msgs: [{ kind: "set-object", rotation: [rx, ry, rz] }],
        bakedExtra: `orx=${rx.toFixed(3)}&ory=${ry.toFixed(3)}&orz=${rz.toFixed(3)}`,
      };
    },
  },
  {
    id: "video-oracle-chicken-tumble-vue",
    title: "chicken 360 tumble (vue)",
    page: "perf-vue.html",
    bakedPage: "perf-vue.html",
    dynQuery: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&nohud=1",
    bakedBaseQuery: "mesh=chicken&mode=baked&motion=none&az=40&el=35&nohud=1",
    frame(k, n) {
      const t = k / n;
      const rx = 25 * Math.sin(t * Math.PI * 2);
      const ry = t * 360;
      const rz = 20 * Math.cos(t * Math.PI * 2);
      return {
        tag: `r=[${rx.toFixed(0)},${ry.toFixed(0)},${rz.toFixed(0)}]`,
        msgs: [{ kind: "set-object", rotation: [rx, ry, rz] }],
        bakedExtra: `orx=${rx.toFixed(3)}&ory=${ry.toFixed(3)}&orz=${rz.toFixed(3)}`,
      };
    },
  },
];

async function launchEngine(engine, cfg) {
  const pw = await loadPlaywright();
  const executablePath = await findCachedExecutable(engine, { pw });
  if (engine === "chromium") {
    const args = [
      ...chromiumArgsWithGpuDefault([], { softwareBackend: cfg.softwareBackend }),
      "--force-color-profile=srgb",
    ];
    if (cfg.noSandbox) {
      args.push("--no-sandbox", "--disable-setuid-sandbox");
    }
    return pw.chromium.launch({
      headless: true,
      timeout: 30000,
      executablePath,
      args,
    });
  }
  if (engine === "webkit") {
    return pw.webkit.launch({ headless: true, timeout: 30000, executablePath });
  }
  return pw.firefox.launch({ headless: true, timeout: 30000, executablePath });
}

export function pixelmatchOpts(engine, mode, cfg) {
  if (engine === "webkit") {
    return { threshold: cfg.webkitThreshold, includeAA: false };
  }
  if (mode === "oracle" || mode === "video-oracle") {
    return { threshold: cfg.oracleThreshold, includeAA: false };
  }
  if (mode === "parity") {
    return { threshold: cfg.parityThreshold, includeAA: cfg.parityThreshold === 0 };
  }
  return { threshold: cfg.strictThreshold, includeAA: cfg.strictThreshold === 0 };
}

export function strictPass(engine, diff, cfg) {
  if (engine === "webkit") {
    return diff.mismatchedPx <= cfg.webkitMaxMismatchPx;
  }
  return diff.mismatchedPx <= cfg.strictMaxMismatchPx;
}

export function parityPass(engine, diff, cfg, caseMaxMismatchPx = null) {
  const resolved =
    caseMaxMismatchPx != null && typeof caseMaxMismatchPx === "object"
      ? (caseMaxMismatchPx[engine] ?? cfg.parityMaxMismatchPx)
      : caseMaxMismatchPx;
  const limit =
    engine === "webkit"
      ? Math.max(cfg.webkitMaxMismatchPx, resolved ?? 0)
      : (resolved ?? cfg.parityMaxMismatchPx);
  return diff.mismatchedPx <= limit;
}

export function oraclePass(engine, baseVsBaked, candVsBaked, cfg) {
  const absCap = engine === "webkit"
    ? Math.max(cfg.webkitMaxMismatchPx, cfg.oracleMaxMismatchPx)
    : cfg.oracleMaxMismatchPx;
  const relCap = engine === "webkit"
    ? Math.max(cfg.webkitMaxMismatchPx, baseVsBaked.mismatchedPx)
    : baseVsBaked.mismatchedPx;
  return candVsBaked.mismatchedPx <= relCap && candVsBaked.mismatchedPx <= absCap;
}

export function checkTagShift(tagsA, tagsB) {
  if (!tagsA || !tagsB) return { ok: false, missing: true, shifts: {} };
  const shifts = {};
  let totalA = 0;
  let totalB = 0;
  for (const k of ["b", "i", "u", "s"]) {
    const a = Number(tagsA[k] || 0);
    const b = Number(tagsB[k] || 0);
    totalA += a;
    totalB += b;
    if (a !== b) shifts[k] = { base: a, cand: b };
  }
  if (totalA === 0 || totalB === 0) {
    return { ok: false, missing: false, empty: true, shifts };
  }
  return { ok: Object.keys(shifts).length === 0, missing: false, shifts };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderReportHtml(summary) {
  const rows = [];
  const pushRows = (suite, items) => {
    for (const item of items || []) {
      const px =
        suite === "oracle"
          ? `base=${item.baseVsBaked?.mismatchedPx ?? "?"}px, cand=${item.candVsBaked?.mismatchedPx ?? "?"}px`
          : suite === "video"
            ? `worst=${item.worstMismatchPx ?? 0}px (${item.failedFrames ?? 0}/${item.frames ?? 0}f fail)`
            : suite === "video-oracle"
              ? `candWorst=${item.candWorstMismatchPx ?? 0}px (${item.regressedFrames ?? 0}/${item.frames ?? 0}f reg)`
              : `${item.mismatchedPx ?? 0}px (${item.mismatchPct ?? 0}%, max=${item.maxCode ?? 0})`;
      const previewFile = item.triptych
        ? basename(item.triptych)
        : item.worstPng
          ? basename(item.worstPng)
          : "";
      const videoFile = item.mp4 ? basename(item.mp4) : "";
      const notes = [];
      if (item.errors?.length) notes.push(`errors: ${item.errors.join("; ")}`);
      if (item.tagShiftMissing) notes.push("renderStats tags missing");
      if (item.tagShifts && Object.keys(item.tagShifts).length > 0) {
        notes.push(`tagShift: ${JSON.stringify(item.tagShifts)}`);
      }
      rows.push({
        suite,
        browser: item.browser || "",
        id: item.id || "",
        ok: Boolean(item.ok),
        px,
        notes: notes.join(" | "),
        previewFile,
        videoFile,
      });
    }
  };
  pushRows("strict", summary.strict);
  pushRows("oracle", summary.oracle);
  pushRows("parity", summary.parity);
  pushRows("video", summary.video);
  pushRows("video-oracle", summary.videoOracle);

  // Failures first so CI artifact reviewers immediately see broken cases.
  const failedRows = rows.filter((r) => !r.ok);
  const passedRows = rows.filter((r) => r.ok);
  const ordered = [...failedRows, ...passedRows];

  const renderRow = (r) => {
    const imgHtml = r.previewFile
      ? `<a href="${escapeHtml(r.previewFile)}" target="_blank"><img src="${escapeHtml(r.previewFile)}" alt="${escapeHtml(r.id)}" loading="lazy" /></a>`
      : "";
    const vidHtml = r.videoFile
      ? `<div><a href="${escapeHtml(r.videoFile)}" target="_blank">${escapeHtml(r.videoFile)}</a></div>`
      : "";
    return `<tr class="${r.ok ? "pass" : "fail"}">
      <td><span class="badge ${r.ok ? "ok" : "err"}">${r.ok ? "PASS" : "FAIL"}</span></td>
      <td>${escapeHtml(r.suite)}</td>
      <td>${escapeHtml(r.browser)}</td>
      <td><code>${escapeHtml(r.id)}</code></td>
      <td>${escapeHtml(r.px)}</td>
      <td class="notes">${escapeHtml(r.notes)}</td>
      <td class="preview">${imgHtml}${vidHtml}</td>
    </tr>`;
  };

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>PolyCSS Visual Gate — ${summary.pass ? "PASS" : "FAIL"}</title>
<style>
  body { margin: 0; padding: 20px; background: #0b0e14; color: #e2e8f0; font: 13px/1.45 ui-sans-serif, system-ui, -apple-system, sans-serif; }
  h1 { margin: 0 0 8px; font-size: 18px; display: flex; align-items: center; gap: 10px; }
  .meta { color: #94a3b8; margin-bottom: 16px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  .badge { display: inline-block; padding: 2px 7px; border-radius: 4px; font-weight: 700; font-size: 11px; letter-spacing: 0.03em; }
  .badge.ok { background: #14532d; color: #86efac; }
  .badge.err { background: #7f1d1d; color: #fecaca; }
  table { width: 100%; border-collapse: collapse; background: #111622; border-radius: 6px; overflow: hidden; }
  th, td { padding: 8px 10px; border-bottom: 1px solid #1e293b; text-align: left; vertical-align: top; }
  th { background: #161d2e; color: #94a3b8; font-weight: 600; font-size: 11px; text-transform: uppercase; }
  tr.fail { background: rgba(127, 29, 29, 0.22); }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  .notes { color: #fca5a5; font-size: 12px; max-width: 320px; word-break: break-word; }
  .preview img { max-width: 360px; max-height: 110px; border: 1px solid #334155; border-radius: 3px; display: block; }
  a { color: #93c5fd; }
</style>
</head>
<body>
  <h1><span class="badge ${summary.pass ? "ok" : "err"}">${summary.pass ? "PASS" : "FAIL"}</span> PolyCSS Visual Gate</h1>
  <div class="meta">mode=${escapeHtml(summary.mode)} | baseRef=${escapeHtml(summary.baseRef || "none")} | browsers=${escapeHtml((summary.browsers || []).join(","))} | failed=${failedRows.length} | passed=${passedRows.length} | total=${ordered.length}</div>
  <table>
    <thead><tr><th>Status</th><th>Suite</th><th>Engine</th><th>Case</th><th>Metrics</th><th>Notes</th><th>Preview</th></tr></thead>
    <tbody>
      ${ordered.map(renderRow).join("\n      ")}
    </tbody>
  </table>
</body>
</html>
`;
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
            const ok =
              strictPass(engine, diff, cfg) &&
              errors.length === 0 &&
              (cfg.allowTagShift || tagCheck.ok);
            if (!ok) summary.pass = false;
            const extra = [
              errors.length ? `errors=${errors.length}` : "",
              tagCheck.missing ? "tagsMissing=true" : "",
              !tagCheck.ok && !tagCheck.missing ? `tagShift=${JSON.stringify(tagCheck.shifts)}` : "",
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
            const ok = oraclePass(engine, res.baseVsBaked, res.candVsBaked, cfg) && errors.length === 0;
            if (!ok) summary.pass = false;
            process.stderr.write(
              `[gate] ${engine} oracle ${c.id}: ${ok ? "PASS" : "FAIL"} pm(t=${pmOpts.threshold}) base=${res.baseVsBaked.mismatchedPx}px (max=${res.baseVsBaked.maxCode}) cand=${res.candVsBaked.mismatchedPx}px (max=${res.candVsBaked.maxCode})${errors.length ? ` errors=${errors.length}` : ""} (${Date.now() - t0}ms)\n`,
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
          for (const c of cases) {
            const t0 = Date.now();
            const capA = await captureStaticCached(candSrv.port, c.pageA, c.queryA);
            const capB = await captureStaticCached(candSrv.port, c.pageB, c.queryB);
            const diff = await diffPixelmatchTriptych(diffPage, `[${engine}] ${c.title}`, c.labelA, capA.buf, c.labelB, capB.buf, pmOpts);
            const pngPath = resolve(cfg.outDir, `${engine}-${c.id}.png`);
            await writeFile(pngPath, diff.pngBuf);
            const errors = [...capA.errors, ...capB.errors];
            const tagCheck = checkTagShift(capA.tags, capB.tags);
            const enforceTags = !cfg.allowTagShift && !c.allowTagShift;
            const ok =
              parityPass(engine, diff, cfg, c.maxMismatchPx ?? null) &&
              errors.length === 0 &&
              (!enforceTags || tagCheck.ok);
            if (!ok) summary.pass = false;
            const extra = [
              errors.length ? `errors=${errors.length}` : "",
              enforceTags && tagCheck.missing ? "tagsMissing=true" : "",
              enforceTags && !tagCheck.ok && !tagCheck.missing ? `tagShift=${JSON.stringify(tagCheck.shifts)}` : "",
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
              tagShiftMissing: enforceTags ? tagCheck.missing : false,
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
    if (baseSrv) baseSrv.server.close();
    if (candSrv && candSrv !== baseSrv) candSrv.server.close();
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

const resolveEntryUrl = (p) => {
  try {
    return pathToFileURL(realpathSync(p)).href;
  } catch {
    return pathToFileURL(resolve(p)).href;
  }
};
const isMainModule =
  process.argv[1] && import.meta.url === resolveEntryUrl(process.argv[1]);

if (isMainModule) {
  (async () => {
    const cfg = parseCliArgs(process.argv.slice(2));
    const summary = await runVisualGate(cfg);
    process.exit(summary.pass ? 0 : 1);
  })().catch((err) => {
    console.error(`[gate] ERROR: ${err?.message ?? err}`);
    process.exit(1);
  });
}
