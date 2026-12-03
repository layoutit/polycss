import { access } from "node:fs/promises";
import { chromium } from "playwright";
import { invariant } from "../../src/errors.js";

export function contentType(pathname) {
  if (pathname.endsWith(".html")) return "text/html;charset=utf-8";
  if (pathname.endsWith(".js")) return "text/javascript;charset=utf-8";
  if (pathname.endsWith(".json")) return "application/json;charset=utf-8";
  if (pathname.endsWith(".css")) return "text/css;charset=utf-8";
  if (pathname.endsWith(".png")) return "image/png";
  if (pathname.endsWith(".gz")) return "application/gzip";
  return "application/octet-stream";
}

export function browserArguments() {
  return process.env.DOMFORMAT_BROWSER_NO_SANDBOX === "1"
    || (typeof process.getuid === "function" && process.getuid() === 0)
    ? ["--no-sandbox"]
    : [];
}

export async function availableBrowser(
  missingMessage = "A Chromium-family browser is required for this domformat check. Set DOMFORMAT_BROWSER to its executable path.",
) {
  const candidates = [
    process.env.DOMFORMAT_BROWSER,
    chromium.executablePath(),
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {}
  }
  invariant(false, "MISSING_RELEASE_BROWSER", missingMessage);
}

export function base64Integers(values, width) {
  const bytes = new Uint8Array(values.length * width);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < values.length; index += 1) {
    if (width === 1) bytes[index] = values[index];
    else if (width === 2) view.setUint16(index * width, values[index], true);
    else view.setUint32(index * width, values[index], true);
  }
  return Buffer.from(bytes).toString("base64");
}
