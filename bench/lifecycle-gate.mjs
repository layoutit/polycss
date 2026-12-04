#!/usr/bin/env node
/**
 * PolyCSS fail-closed lifecycle & state-transition gate (Node SSR + real Chromium).
 *
 * Closes the blind spot of static visual-gate frames and steady-state perf loops
 * by testing post-mount mutations, React StrictMode double-invocation, Node SSR
 * without DOM globals, real `.vox` direct-voxel class/rebake transitions, stable
 * topology per-mesh overrides, dynamic shadow mount/toggle, Vue async `src`
 * single-mount transitions, and controls interaction in real Chromium.
 *
 * Usage:
 *   node bench/lifecycle-gate.mjs [options]
 *
 * Options:
 *   --out <dir>           Output dir for report.json & report.html
 *   --case <substr>       Filter cases by id substring (fails closed if 0 match)
 *   --software-backend    Force Chromium software GL (SwiftShader, for CI)
 *   --no-sandbox          Pass --no-sandbox / --disable-setuid-sandbox to Chromium
 *   --no-build            Skip esbuild bundling of bench/.generated/polycss-lifecycle.js
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startStaticServer } from "./http-server.mjs";
import { findCachedExecutable, launchBrowser } from "./browser-discovery.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");
const galleryDir = resolve(repoRoot, "website/public/gallery");

export const SSR_LIFECYCLE_CASES = [
  {
    id: "ssr-node-imports-and-scene",
    kind: "ssr",
    title: "Pure Node SSR imports + React PolyScene renderToString",
  },
  {
    id: "ssr-node-poly-react-and-vue",
    kind: "ssr",
    title: "Pure Node SSR <Poly> non-empty markup (React + Vue)",
  },
];

export const BROWSER_LIFECYCLE_CASES = [
  {
    id: "react-strict-scene-remount",
    kind: "browser",
    title: "React StrictMode double-mount/unmount/remount (no shadow root leak)",
  },
  {
    id: "react-strict-poly-textured",
    kind: "browser",
    title: "React StrictMode textured <Poly> blob URL stays live & decodes",
  },
  {
    id: "react-setoptions-transitions",
    kind: "browser",
    title: "React setOptions (3x rebake, directionalLight clear, textureQuality, strategies)",
  },
  {
    id: "vue-setoptions-transitions",
    kind: "browser",
    title: "Vue setOptions (3x rebake, directionalLight clear, textureQuality, strategies)",
  },
  {
    id: "react-vox-class-and-rebake",
    kind: "browser",
    title: "React real .vox className update preserves voxel scale + 3x rebake",
  },
  {
    id: "vue-vox-class-and-rebake",
    kind: "browser",
    title: "Vue real .vox class update preserves voxel scale + 3x rebake",
  },
  {
    id: "react-stable-topology-override",
    kind: "browser",
    title: "React stable-topology updates preserve per-mesh baked lighting override",
  },
  {
    id: "vue-stable-topology-override",
    kind: "browser",
    title: "Vue stable-topology updates preserve per-mesh baked lighting override",
  },
  {
    id: "react-dynamic-mesh-and-receive-shadow",
    kind: "browser",
    title: "React dynamic PolyMesh single shadow emit + receiveShadow toggle",
  },
  {
    id: "vue-async-src-single-mount",
    kind: "browser",
    title: "Vue async src (#fallback -> chicken.obj) single mount & single onFrameReady",
  },
  {
    id: "controls-react-vue-interaction",
    kind: "browser",
    title: "React StrictMode + Vue sibling PolyOrbitControls wheel interaction",
  },
  {
    id: "custom-elements-preparsed-upgrade",
    kind: "browser",
    title: "Custom elements pre-parsed HTML upgrade, async target, and reconnect in Chromium",
  },
];

export const ALL_LIFECYCLE_CASES = [...SSR_LIFECYCLE_CASES, ...BROWSER_LIFECYCLE_CASES];

const KNOWN_FLAGS = new Set(["--out", "--case", "--software-backend", "--no-sandbox", "--no-build"]);
const VALUE_FLAGS = new Set(["--out", "--case"]);

export function parseLifecycleCliArgs(argv) {
  const cfg = {
    outDir: resolve(repoRoot, "bench/results/lifecycle-gate"),
    caseFilter: "",
    softwareBackend: false,
    noSandbox: false,
    noBuild: false,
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
      if (arg === "--out") cfg.outDir = resolve(val);
      else if (arg === "--case") cfg.caseFilter = val;
    } else if (arg === "--software-backend") cfg.softwareBackend = true;
    else if (arg === "--no-sandbox") cfg.noSandbox = true;
    else if (arg === "--no-build") cfg.noBuild = true;
  }
  return cfg;
}

export function evaluateLifecycleResult(caseResult, errors = []) {
  const failures = [];
  if (!caseResult || typeof caseResult !== "object") {
    failures.push("missing lifecycle case result");
  } else if (!caseResult.ok) {
    failures.push(caseResult.detail || "case returned ok=false");
  }
  for (const err of errors) {
    failures.push(err);
  }
  return {
    ok: failures.length === 0,
    failures,
  };
}

export function renderLifecycleReportHtml(summary) {
  const esc = (s) =>
    String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const sorted = [...summary.results].sort((a, b) => Number(a.ok) - Number(b.ok));
  const rows = sorted
    .map((r) => {
      const status = r.ok ? "PASS" : "FAIL";
      const cls = r.ok ? "pass" : "fail";
      const detail = r.failures.length > 0 ? esc(r.failures.join(" | ")) : esc(r.detail || "ok");
      return `<tr class="${cls}">
        <td><strong>${status}</strong></td>
        <td>${esc(r.kind)}</td>
        <td>${esc(r.id)}</td>
        <td>${esc(r.title)}</td>
        <td>${r.durationMs} ms</td>
        <td>${detail}</td>
      </tr>`;
    })
    .join("\n");

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>PolyCSS Lifecycle Gate — ${summary.pass ? "PASS" : "FAIL"}</title>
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
  <h1>PolyCSS Lifecycle Gate: ${summary.pass ? "PASS" : "FAIL"}</h1>
  <p>Executed: ${summary.totalExecuted} (${summary.passed} passed, ${summary.failed} failed)</p>
  <table>
    <thead>
      <tr><th>Status</th><th>Kind</th><th>Case</th><th>Description</th><th>Duration</th><th>Detail / Failure</th></tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
</body>
</html>\n`;
}

function runSsrCases(selectedSsr) {
  if (selectedSsr.length === 0) return [];
  const requiredDists = [
    resolve(repoRoot, "packages/polycss/dist/runtime.js"),
    resolve(repoRoot, "packages/react/dist/index.js"),
    resolve(repoRoot, "packages/vue/dist/index.js"),
  ];
  for (const p of requiredDists) {
    if (!existsSync(p)) {
      throw new Error(`Missing built package artifact for SSR check: ${p} (run "pnpm build:packages" first)`);
    }
  }

  const ssrScript = `
    import { resolve } from "node:path";
    import { pathToFileURL } from "node:url";
    const R = ${JSON.stringify(repoRoot)};
    const hasDom = typeof window !== "undefined" || typeof document !== "undefined";
    const rt = await import(pathToFileURL(resolve(R, "packages/polycss/dist/runtime.js")).href);
    const reactMod = await import(pathToFileURL(resolve(R, "packages/react/dist/index.js")).href);
    const vueMod = await import(pathToFileURL(resolve(R, "packages/vue/dist/index.js")).href);
    const React = await import(pathToFileURL(resolve(R, "node_modules/react/index.js")).href);
    const ReactDOMServer = await import(pathToFileURL(resolve(R, "node_modules/react-dom/server.node.js")).href);
    const Vue = await import("vue");
    const VueSSR = await import("vue/server-renderer");

    const out = {};

    try {
      let fetchCalls = 0;
      const origFetch = globalThis.fetch;
      globalThis.fetch = async () => {
        fetchCalls += 1;
        throw new Error("SSR must not call fetch");
      };
      try {
        const reactSceneHtml = ReactDOMServer.renderToString(
          React.createElement(
            reactMod.PolyPerspectiveCamera, { rotX: 30, rotY: 45 },
            React.createElement(
              reactMod.PolyScene, { directionalLight: { direction: [0.4, -0.7, 0.59], intensity: 1 } },
              React.createElement(reactMod.PolyMesh, {
                id: "ssr-box",
                polygons: [{ vertices: [[0,0,0],[1,0,0],[1,1,0],[0,1,0]], color: "#f00" }],
                castShadow: true,
              }),
              React.createElement(reactMod.PolyTransformControls, { object: null }),
            )
          )
        );
        const vueSceneApp = Vue.createSSRApp({
          render: () =>
            Vue.h(vueMod.PolyPerspectiveCamera, { rotX: 30, rotY: 45 }, () =>
              Vue.h(
                vueMod.PolyScene,
                { directionalLight: { direction: [0.4, -0.7, 0.59], intensity: 1 } },
                () => [
                  Vue.h(vueMod.PolyMesh, {
                    id: "ssr-box",
                    polygons: [{ vertices: [[0,0,0],[1,0,0],[1,1,0],[0,1,0]], color: "#f00" }],
                    castShadow: true,
                  }),
                  Vue.h(vueMod.PolyMesh, {
                    id: "ssr-async",
                    src: "/nonexistent-ssr.obj",
                  }),
                ],
              ),
            ),
        });
        const vueSceneHtml = await VueSSR.renderToString(vueSceneApp);
        const ok =
          !hasDom &&
          fetchCalls === 0 &&
          typeof rt.createPolyScene === "function" &&
          reactSceneHtml.includes("polycss-scene") &&
          reactSceneHtml.includes("polycss-mesh") &&
          vueSceneHtml.includes("polycss-scene") &&
          vueSceneHtml.includes("polycss-mesh");
        out["ssr-node-imports-and-scene"] = {
          ok,
          detail: ok
            ? "domGlobals=false, fetchCalls=0, reactSceneLen=" + reactSceneHtml.length + ", vueSceneLen=" + vueSceneHtml.length
            : "Invalid SSR scene output (hasDom=" + hasDom + ", fetchCalls=" + fetchCalls + ", reactLen=" + reactSceneHtml.length + ", vueLen=" + vueSceneHtml.length + ")",
        };
      } finally {
        globalThis.fetch = origFetch;
      }
    } catch (err) {
      out["ssr-node-imports-and-scene"] = { ok: false, detail: String(err) };
    }

    try {
      const reactSolidHtml = ReactDOMServer.renderToString(
        React.createElement(reactMod.Poly, {
          vertices: [[0,0,0],[1,0,0],[1,1,0],[0,1,0]],
          color: "#ff0000",
        })
      );
      const reactTexHtml = ReactDOMServer.renderToString(
        React.createElement(reactMod.Poly, {
          vertices: [[0,0,0],[1,0,0],[0.5,1,0]],
          color: "#ffffff",
          uvs: [[0,0],[1,0],[0.5,1]],
          texture: "data:image/png;base64,AA==",
        })
      );
      const vueSolidHtml = await VueSSR.renderToString(
        Vue.createSSRApp({
          render: () => Vue.h(vueMod.Poly, { vertices: [[0,0,0],[1,0,0],[1,1,0],[0,1,0]], color: "#ff0000" }),
        }),
      );
      const vueTexHtml = await VueSSR.renderToString(
        Vue.createSSRApp({
          render: () => Vue.h(vueMod.Poly, {
            vertices: [[0,0,0],[1,0,0],[0.5,1,0]],
            color: "#ffffff",
            uvs: [[0,0],[1,0],[0.5,1]],
            texture: "data:image/png;base64,AA==",
          }),
        }),
      );
      const reactOk = reactSolidHtml.includes("<b") && reactSolidHtml.includes("matrix3d(") && reactTexHtml.includes("<s") && reactTexHtml.includes("matrix3d(");
      const vueOk = vueSolidHtml.includes("<b") && vueSolidHtml.includes("matrix3d(") && vueTexHtml.includes("<s") && vueTexHtml.includes("matrix3d(");
      const ok = !hasDom && reactOk && vueOk;
      out["ssr-node-poly-react-and-vue"] = {
        ok,
        detail: ok
          ? "react=" + reactSolidHtml.length + "/" + reactTexHtml.length + ", vue=" + vueSolidHtml.length + "/" + vueTexHtml.length
          : "SSR <Poly> mismatch (reactOk=" + reactOk + ", vueOk=" + vueOk + ")",
      };
    } catch (err) {
      out["ssr-node-poly-react-and-vue"] = { ok: false, detail: String(err) };
    }

    process.stdout.write(JSON.stringify(out));
  `;

  const t0 = Date.now();
  const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", ssrScript], {
    cwd: repoRoot,
    encoding: "utf8",
  }).trim();
  const parsed = JSON.parse(stdout);
  const durationMs = Date.now() - t0;

  return selectedSsr.map((c) => {
    const raw = parsed[c.id];
    const verdict = evaluateLifecycleResult(raw);
    return {
      id: c.id,
      kind: c.kind,
      title: c.title,
      ok: verdict.ok,
      detail: raw?.detail ?? "",
      failures: verdict.failures,
      durationMs,
    };
  });
}

export async function runLifecycleGate(argv) {
  const cfg = parseLifecycleCliArgs(argv);
  const selected = ALL_LIFECYCLE_CASES.filter(
    (c) => !cfg.caseFilter || c.id.includes(cfg.caseFilter),
  );
  if (selected.length === 0) {
    throw new Error(`--case "${cfg.caseFilter}" matched 0 lifecycle cases`);
  }

  await mkdir(cfg.outDir, { recursive: true });

  const results = [];
  const selectedSsr = selected.filter((c) => c.kind === "ssr");
  const selectedBrowser = selected.filter((c) => c.kind === "browser");

  for (const r of runSsrCases(selectedSsr)) {
    results.push(r);
    process.stderr.write(
      `[lifecycle-gate] ${r.kind} ${r.id}: ${r.ok ? "PASS" : "FAIL"} (${r.durationMs}ms) ${r.ok ? r.detail : r.failures.join("; ")}\n`,
    );
  }

  if (selectedBrowser.length > 0) {
    if (!cfg.noBuild) {
      execFileSync(process.execPath, [resolve(__dirname, "build.mjs"), "--group", "lifecycle"], {
        cwd: repoRoot,
        stdio: "inherit",
      });
    }

    const srv = await startStaticServer({
      rootDir: __dirname,
      defaultFile: "lifecycle.html",
      mounts: {
        "/gallery": galleryDir,
      },
    });
    const executablePath = (await findCachedExecutable("chromium", { headed: false })) || "";
    const browser = await launchBrowser("chromium", {
      headed: false,
      executablePath,
      softwareBackend: cfg.softwareBackend,
      noSandbox: cfg.noSandbox,
    });

    try {
      for (const c of selectedBrowser) {
        const t0 = Date.now();
        const ctx = await browser.newContext({ viewport: { width: 800, height: 600 } });
        const page = await ctx.newPage();
        const errors = [];
        page.on("pageerror", (err) => errors.push(`pageerror: ${err?.message ?? err}`));
        page.on("console", (msg) => {
          if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
        });

        try {
          await page.goto(`http://127.0.0.1:${srv.port}/lifecycle.html`, { waitUntil: "load" });
          await page.waitForFunction(() => window.__polycssLifecycleReady === true, null, { timeout: 15000 });
          const raw = await page.evaluate((id) => window.__runLifecycleCase(id), c.id);
          const verdict = evaluateLifecycleResult(raw, errors);
          const durationMs = Date.now() - t0;
          results.push({
            id: c.id,
            kind: c.kind,
            title: c.title,
            ok: verdict.ok,
            detail: raw?.detail ?? "",
            failures: verdict.failures,
            durationMs,
          });
          process.stderr.write(
            `[lifecycle-gate] ${c.kind} ${c.id}: ${verdict.ok ? "PASS" : "FAIL"} (${durationMs}ms) ${verdict.ok ? raw.detail : verdict.failures.join("; ")}\n`,
          );
        } finally {
          await ctx.close();
        }
      }
    } finally {
      await browser.close();
      await srv.close();
    }
  }

  const failed = results.filter((r) => !r.ok).length;
  const summary = {
    pass: failed === 0,
    totalExecuted: results.length,
    passed: results.length - failed,
    failed,
    results,
    reportHtml: resolve(cfg.outDir, "report.html"),
  };

  await writeFile(resolve(cfg.outDir, "report.json"), JSON.stringify(summary, null, 2) + "\n");
  await writeFile(summary.reportHtml, renderLifecycleReportHtml(summary));
  process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
  return summary;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  runLifecycleGate(process.argv.slice(2))
    .then((summary) => {
      process.exit(summary.pass ? 0 : 1);
    })
    .catch((err) => {
      process.stderr.write(`[lifecycle-gate] ERROR: ${err?.message ?? err}\n`);
      process.exit(1);
    });
}
