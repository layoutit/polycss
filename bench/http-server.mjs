/**
 * Shared local static HTTP server for bench harnesses, visual gates, and skill evals.
 *
 * Supports:
 * - Safe path containment (prevents directory traversal)
 * - Prefix mounts (`mounts: { "/gallery": galleryDir, "/.generated": genDir }`)
 * - Inline routes (`inlineRoutes: { "/": { body, mime }, "/__driver__.html": ... }`)
 * - Optional fallback root directory (`rootDir`, with optional `defaultFile`)
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

export const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".obj": "text/plain; charset=utf-8",
  ".mtl": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gltf": "application/json; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".vox": "application/octet-stream",
};

function resolveContained(baseDir, relPath) {
  const base = resolve(baseDir);
  const target = resolve(base, relPath);
  if (target !== base && !target.startsWith(`${base}${sep}`)) return null;
  return target;
}

export function startStaticServer({
  rootDir = null,
  defaultFile = null,
  mounts = {},
  inlineRoutes = {},
  host = "127.0.0.1",
  port = 0,
} = {}) {
  // Match longer mount prefixes first so `/.generated` beats `/`.
  const mountEntries = Object.entries(mounts)
    .filter(([, dir]) => Boolean(dir))
    .map(([prefix, dir]) => [prefix.endsWith("/") ? prefix : `${prefix}/`, resolve(dir)])
    .sort((a, b) => b[0].length - a[0].length);

  return new Promise((resolveStart, rejectStart) => {
    const server = createServer(async (req, res) => {
      try {
        const pathname = decodeURIComponent(new URL(req.url, `http://${host}`).pathname).replace(/\/+/g, "/");
        if (pathname.includes("..")) {
          res.writeHead(403).end("forbidden");
          return;
        }
        if (pathname === "/favicon.ico") {
          res.writeHead(204).end();
          return;
        }

        const inline = inlineRoutes[pathname];
        if (inline !== undefined) {
          const body = typeof inline === "string" ? inline : inline.body;
          const mime = typeof inline === "string" ? "text/html; charset=utf-8" : (inline.mime ?? "text/html; charset=utf-8");
          res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
          res.end(body);
          return;
        }

        let target = null;
        for (const [prefix, dir] of mountEntries) {
          if (pathname.startsWith(prefix)) {
            target = resolveContained(dir, pathname.slice(prefix.length));
            break;
          }
        }
        if (target === null && rootDir) {
          const rel = pathname === "/" || pathname === "" ? (defaultFile ?? "") : pathname.slice(1);
          if (rel) target = resolveContained(rootDir, rel);
        }

        if (!target) {
          res.writeHead(404).end("not found");
          return;
        }

        const data = await readFile(target);
        res.writeHead(200, {
          "Content-Type": MIME[extname(target).toLowerCase()] || "application/octet-stream",
          "Cache-Control": "no-store",
        });
        res.end(data);
      } catch (err) {
        res.writeHead(404).end(String(err?.message ?? err));
      }
    });

    server.on("error", rejectStart);
    server.listen(port, host, () => {
      const addr = server.address();
      const boundPort = typeof addr === "object" && addr ? addr.port : port;
      resolveStart({
        server,
        port: boundPort,
        origin: `http://${host}:${boundPort}`,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections?.();
            server.close(() => done());
          }),
      });
    });
  });
}
