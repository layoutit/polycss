/**
 * Visual-gate CLI parsing, pixelmatch diffing, pass/fail predicates,
 * triptych/grid composition, and HTML report rendering.
 */
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

const gateDir = dirname(fileURLToPath(import.meta.url));
const benchDir = resolve(gateDir, "..");
const repoRoot = resolve(benchDir, "..");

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
    candBench: resolve(getStr("cand-bench", benchDir)),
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

export async function composeGridTriptych(page, rows, header = 32) {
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

export async function diffPixelmatchTriptych(page, title, labelA, bufA, labelB, bufB, opts) {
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

export async function oraclePixelmatchGrid(page, title, labelBase, bufBase, labelCand, bufCand, bufBaked, opts) {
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
