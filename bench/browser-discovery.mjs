/**
 * Shared Playwright loader, cached browser binary discovery, and ffmpeg lookup
 * for PolyCSS bench scripts.
 *
 * Uses Playwright's pinned executable when present. For Chromium and Firefox,
 * falls back to the newest compatible binary already cached in the local
 * Playwright cache so bench/gate scripts work without duplicate downloads.
 *
 * WebKit's Playwright inspector protocol is tightly coupled to the Playwright
 * JS package revision, so WebKit NEVER guesses an arbitrary mismatched cached
 * revision (which crashes or hangs). Pass `PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs`
 * or run `pnpm exec playwright install webkit` so the package and binary match.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromiumArgsWithGpuDefault } from "./chromium-defaults.mjs";

let cachedPw = null;

export async function loadPlaywright() {
  if (cachedPw) return cachedPw;
  if (process.env.PLAYWRIGHT_MODULE) {
    const mod = await import(pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href);
    cachedPw = mod.default ?? mod;
    return cachedPw;
  }
  const mod = await import("playwright");
  cachedPw = mod.default ?? mod;
  return cachedPw;
}

function playwrightCacheRoot() {
  if (process.env.PLAYWRIGHT_BROWSERS_PATH && process.env.PLAYWRIGHT_BROWSERS_PATH !== "0") {
    return process.env.PLAYWRIGHT_BROWSERS_PATH;
  }
  return process.platform === "darwin"
    ? resolve(homedir(), "Library/Caches/ms-playwright")
    : resolve(homedir(), ".cache/ms-playwright");
}

function numericSuffix(name, prefix) {
  const n = Number(name.slice(prefix.length));
  return Number.isFinite(n) ? n : -1;
}

function sortedPrefixedDirs(root, prefix) {
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((d) => d.startsWith(prefix))
    .sort((a, b) => numericSuffix(b, prefix) - numericSuffix(a, prefix));
}

export async function findCachedExecutable(engine, { headed = false, pw: pwArg } = {}) {
  if (engine !== "chromium" && engine !== "firefox" && engine !== "webkit") {
    throw new Error(`Unknown browser engine "${engine}" (expected "chromium", "firefox", or "webkit")`);
  }
  const pw = pwArg ?? (await loadPlaywright());
  const browserType = engine === "chromium" ? pw.chromium : engine === "firefox" ? pw.firefox : pw.webkit;
  const defaultPath = browserType.executablePath();
  if (defaultPath && existsSync(defaultPath)) return defaultPath;

  if (engine === "webkit") {
    if (process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE && existsSync(process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE)) {
      return process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE;
    }
    throw new Error(
      `Matching Playwright WebKit binary not found at ${defaultPath}. ` +
      `Run "pnpm exec playwright install webkit" or set PLAYWRIGHT_MODULE to a Playwright package whose pinned WebKit is installed.`,
    );
  }

  const cacheRoot = playwrightCacheRoot();
  if (!existsSync(cacheRoot)) return undefined;

  if (engine === "chromium") {
    if (!headed) {
      for (const dir of sortedPrefixedDirs(cacheRoot, "chromium_headless_shell-")) {
        for (const rel of [
          "chrome-headless-shell-mac-arm64/chrome-headless-shell",
          "chrome-headless-shell-mac-x64/chrome-headless-shell",
          "chrome-headless-shell-linux64/chrome-headless-shell",
          "chrome-linux/headless_shell",
        ]) {
          const bin = resolve(cacheRoot, dir, rel);
          if (existsSync(bin)) return bin;
        }
      }
    }
    for (const dir of sortedPrefixedDirs(cacheRoot, "chromium-")) {
      for (const rel of [
        "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
        "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
        "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
        "chrome-linux64/chrome",
        "chrome-linux/chrome",
      ]) {
        const bin = resolve(cacheRoot, dir, rel);
        if (existsSync(bin)) return bin;
      }
    }
    return undefined;
  }

  if (engine === "firefox") {
    for (const dir of sortedPrefixedDirs(cacheRoot, "firefox-")) {
      for (const rel of [
        "firefox/Nightly.app/Contents/MacOS/firefox",
        "firefox/firefox",
      ]) {
        const bin = resolve(cacheRoot, dir, rel);
        if (existsSync(bin)) return bin;
      }
    }
    return undefined;
  }

  return undefined;
}

export async function launchBrowser(
  engine,
  {
    headed = false,
    executablePath: explicitExecutable,
    softwareBackend = false,
    noSandbox = false,
    extraArgs = [],
    timeout = 30000,
    pw: pwArg,
  } = {},
) {
  const pw = pwArg ?? (await loadPlaywright());
  const executablePath = explicitExecutable || (await findCachedExecutable(engine, { headed, pw }));
  const common = {
    headless: !headed,
    timeout,
    ...(executablePath ? { executablePath } : {}),
  };
  if (engine === "chromium") {
    const args = chromiumArgsWithGpuDefault(
      [...extraArgs, ...(noSandbox ? ["--no-sandbox", "--disable-setuid-sandbox"] : [])],
      { softwareBackend },
    );
    return pw.chromium.launch({ ...common, args });
  }
  if (engine === "webkit") return pw.webkit.launch(common);
  if (engine === "firefox") return pw.firefox.launch(common);
  throw new Error(`Unknown browser engine "${engine}" (expected "chromium", "firefox", or "webkit")`);
}

export function findFfmpeg() {
  for (const candidate of [
    process.env.FFMPEG,
    "ffmpeg",
    "/opt/homebrew/bin/ffmpeg",
    "/usr/local/bin/ffmpeg",
  ]) {
    if (!candidate) continue;
    const res = spawnSync(candidate, ["-version"], { stdio: "ignore" });
    if (res.status === 0) return candidate;
  }
  return null;
}
