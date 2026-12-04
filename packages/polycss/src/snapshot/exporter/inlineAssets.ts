import { allElements } from "./dom";
import { PolySceneSnapshotError } from "./errors";

export interface InlineContext {
  baseUrl: string;
  cache: Map<string, Promise<string>>;
}

function isInlineOrLocalReference(url: string): boolean {
  const value = url.trim();
  return value === "" || value.startsWith("#") || /^data:/i.test(value);
}

export function inlineAssetKey(rawUrl: string, ctx: InlineContext): string {
  if (/^data:/i.test(rawUrl.trim())) return rawUrl.trim();
  return resolveAssetUrl(rawUrl, ctx.baseUrl);
}

export function extractCssUrl(value: string): string | null {
  const match = /url\(\s*(?:(["'])(.*?)\1|([^)]*?))\s*\)/i.exec(value);
  return (match?.[2] ?? match?.[3] ?? "").trim() || null;
}

export function escapeCssString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\a ");
}

function resolveAssetUrl(url: string, baseUrl: string): string {
  try {
    return new URL(url, baseUrl).href;
  } catch {
    throw new PolySceneSnapshotError(
      "ASSET_INLINE_FAILED",
      `exportPolySceneSnapshot: could not resolve asset URL "${url}".`,
      url,
    );
  }
}

function inferMimeType(url: string): string {
  const pathname = (() => {
    try {
      return new URL(url).pathname.toLowerCase();
    } catch {
      return url.toLowerCase();
    }
  })();

  if (pathname.endsWith(".jpg") || pathname.endsWith(".jpeg")) return "image/jpeg";
  if (pathname.endsWith(".png")) return "image/png";
  if (pathname.endsWith(".webp")) return "image/webp";
  if (pathname.endsWith(".gif")) return "image/gif";
  if (pathname.endsWith(".svg")) return "image/svg+xml";
  if (pathname.endsWith(".avif")) return "image/avif";
  return "application/octet-stream";
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function isObjectUrl(url: string): boolean {
  return /^(blob|filesystem):/i.test(url.trim());
}

function loadBlobViaXhr(url: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("GET", url, true);
    xhr.responseType = "blob";
    xhr.onload = () => {
      // Object URLs report status 0 on success; treat that as OK.
      if (xhr.status === 0 || (xhr.status >= 200 && xhr.status < 300)) {
        resolve(xhr.response as Blob);
      } else {
        reject(new Error(`XHR ${xhr.status}`));
      }
    };
    xhr.onerror = () => reject(new Error("XHR request failed"));
    xhr.send();
  });
}

async function loadAssetBlob(url: string): Promise<Blob> {
  // Object URLs (blob:/filesystem:) are same-document; a credentials mode is
  // meaningless for them and trips some WebKit builds, so omit it there.
  const objectUrl = isObjectUrl(url);
  try {
    if (typeof fetch !== "function") {
      throw new Error("fetch is not available");
    }
    const response = await fetch(url, objectUrl ? undefined : { credentials: "same-origin" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.blob();
  } catch (error) {
    // WebKit/Safari intermittently fails to fetch() object URLs ("Load
    // failed"); XMLHttpRequest is the reliable fallback for same-document
    // object URLs and is why a textured/atlas export breaks only on Safari.
    if (objectUrl && typeof XMLHttpRequest === "function") {
      return loadBlobViaXhr(url);
    }
    throw error;
  }
}

export async function inlineAssetUrl(rawUrl: string, ctx: InlineContext): Promise<string> {
  if (isInlineOrLocalReference(rawUrl)) return rawUrl;

  const resolvedUrl = resolveAssetUrl(rawUrl, ctx.baseUrl);
  const cached = ctx.cache.get(resolvedUrl);
  if (cached) return cached;

  const next = (async () => {
    try {
      const blob = await loadAssetBlob(resolvedUrl);
      const mime = blob.type || inferMimeType(resolvedUrl);
      const base64 = arrayBufferToBase64(await blob.arrayBuffer());
      return `data:${mime};base64,${base64}`;
    } catch {
      throw new PolySceneSnapshotError(
        "ASSET_INLINE_FAILED",
        `exportPolySceneSnapshot: could not inline asset "${resolvedUrl}".`,
        resolvedUrl,
      );
    }
  })();

  ctx.cache.set(resolvedUrl, next);
  return next;
}

export async function inlineCssUrls(cssText: string, ctx: InlineContext): Promise<string> {
  const urlPattern = /url\(\s*(?:(["'])(.*?)\1|([^)]*?))\s*\)/gi;
  let output = "";
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = urlPattern.exec(cssText)) !== null) {
    output += cssText.slice(lastIndex, match.index);
    const rawUrl = (match[2] ?? match[3] ?? "").trim();
    const inlinedUrl = await inlineAssetUrl(rawUrl, ctx);
    output += isInlineOrLocalReference(rawUrl) ? match[0] : `url("${inlinedUrl}")`;
    lastIndex = urlPattern.lastIndex;
  }

  return output + cssText.slice(lastIndex);
}

export async function inlineCloneStyleUrls(root: Element, ctx: InlineContext): Promise<void> {
  for (const el of allElements(root)) {
    const style = el.getAttribute("style");
    if (style) {
      el.setAttribute("style", await inlineCssUrls(style, ctx));
    }
  }

  for (const styleEl of Array.from(root.querySelectorAll("style"))) {
    styleEl.textContent = await inlineCssUrls(styleEl.textContent ?? "", ctx);
  }
}
