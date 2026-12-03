/**
 * Static server for the standalone perf bench pages.
 *
 * Serves:
 *   /                      → small index page linking the four perf-*.html pages
 *   /perf-{path}.html      → bench/perf-{path}.html (vanilla / html / react / vue)
 *   /.generated/*.js       → bench/.generated/*.js  (built by bench/build.mjs)
 *   /gallery/...           → website/public/gallery/... (mesh assets)
 *
 * Run: `node bench/perf-serve.mjs [--port 4400]`
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startStaticServer } from "./http-server.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");
const benchDir = resolve(repoRoot, "bench");
const galleryDir = resolve(repoRoot, "website/public/gallery");

const portArgIndex = process.argv.indexOf("--port");
const PORT = portArgIndex >= 0 ? Number(process.argv[portArgIndex + 1]) : 4400;

const INDEX_HTML = `<!doctype html>
<html><head><meta charset='utf-8'><title>polycss bench</title>
<style>
  body { font: 14px ui-sans-serif, system-ui; background: #0e1014; color: #e2e8f0;
         padding: 32px; max-width: 720px; margin: 0 auto; }
  h1 { font-size: 18px; margin: 0 0 16px; color: #a3e635; }
  ul { list-style: none; padding: 0; }
  li { margin: 6px 0; }
  a { color: #93c5fd; text-decoration: none; font-family: ui-monospace, monospace; }
  a:hover { color: #fff; text-decoration: underline; }
  small { color: #94a3b8; }
</style>
</head><body>
<h1>polycss perf bench</h1>
<p><small>Each page mounts the same scene through a different render path. Append URL params:
<code>?mesh=saucer|chicken|coliseum|castle|teapot|synth-10k</code> ·
<code>?mode=dynamic|baked</code> ·
<code>?motion=light|rot|none</code></small></p>
<ul>
  <li><a href='/perf-html.html?mesh=saucer&mode=dynamic&motion=light'>/perf-html.html</a> &nbsp;<small>declarative custom elements</small></li>
  <li><a href='/perf-vanilla.html?mesh=saucer&mode=dynamic&motion=light'>/perf-vanilla.html</a> &nbsp;<small>imperative createPolyScene</small></li>
  <li><a href='/perf-react.html?mesh=saucer&mode=dynamic&motion=light'>/perf-react.html</a> &nbsp;<small>React @layoutit/polycss-react</small></li>
  <li><a href='/perf-vue.html?mesh=saucer&mode=dynamic&motion=light'>/perf-vue.html</a> &nbsp;<small>Vue @layoutit/polycss-vue</small></li>
</ul>
</body></html>`;

const { port } = await startStaticServer({
  rootDir: benchDir,
  mounts: { "/gallery": galleryDir },
  inlineRoutes: { "/": INDEX_HTML },
  port: PORT,
});
console.log(`[perf-serve] index → http://localhost:${port}/`);
