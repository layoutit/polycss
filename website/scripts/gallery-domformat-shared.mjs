import { createHash } from "node:crypto";
import { extname, relative, resolve, sep } from "node:path";

export const GALLERY_WIDTH = 640;
export const GALLERY_HEIGHT = 640;
export const GALLERY_PERSPECTIVE = 32_000;
export const PLAYBACK_TICK_RATE_HZ = 30;
export const MAX_TOTAL_DOCUMENT_BYTES = 192 * 1024 * 1024;
export const MAX_TOTAL_EXTERNAL_BYTES = 64 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_RESOURCE_BYTES = 4 * 1024 * 1024;

export const GALLERY_MIME_TYPES = new Map([
  [".bin", "application/octet-stream"],
  [".css", "text/css;charset=utf-8"],
  [".glb", "model/gltf-binary"],
  [".gltf", "model/gltf+json"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".js", "text/javascript;charset=utf-8"],
  [".json", "application/json;charset=utf-8"],
  [".mtl", "text/plain;charset=utf-8"],
  [".obj", "text/plain;charset=utf-8"],
  [".png", "image/png"],
  [".stl", "application/octet-stream"],
  [".vox", "application/octet-stream"],
  [".webp", "image/webp"],
]);

export function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function isWithin(root, path) {
  return path === root || path.startsWith(`${root}${sep}`);
}

export function galleryRelativePath(galleryRoot, pathname) {
  requireCondition(pathname.startsWith("/gallery/"), "Gallery request is outside the public asset route.");
  const decoded = decodeURIComponent(pathname.slice("/gallery/".length));
  const resolved = resolve(galleryRoot, decoded);
  requireCondition(isWithin(galleryRoot, resolved), "Gallery request escaped the public asset root.");
  return relative(galleryRoot, resolved).split(sep).join("/");
}

export function gallerySourcePath(galleryRoot, urlValue) {
  const url = new URL(urlValue, "http://gallery.invalid");
  requireCondition(url.origin === "http://gallery.invalid" && url.pathname.startsWith("/gallery/"), `Gallery source must be local: ${urlValue}.`);
  const decoded = decodeURIComponent(url.pathname.slice("/gallery/".length));
  const resolved = resolve(galleryRoot, decoded);
  requireCondition(isWithin(galleryRoot, resolved), `Gallery source escaped its root: ${urlValue}.`);
  return relative(galleryRoot, resolved).split(sep).join("/");
}

export function sourceArtifactRole(path, primaryPath, materialPath) {
  if (path === primaryPath) return "primary";
  if (path === materialPath || extname(path).toLowerCase() === ".mtl") return "material";
  if (extname(path).toLowerCase() === ".bin") return "buffer";
  if (/\.(?:avif|gif|jpe?g|png|webp)$/iu.test(path)) return "texture";
  return "dependency";
}
