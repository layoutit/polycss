import { compactSharedInlineAssets } from "./exporter/compactAssets";
import { collectSnapshotCssFeatures } from "./exporter/cssFeatures";
import { findPolySnapshotRoot, isElement } from "./exporter/dom";
import { PolySceneSnapshotError } from "./exporter/errors";
import type { InlineContext } from "./exporter/inlineAssets";
import { inlineCloneStyleUrls, inlineCssUrls } from "./exporter/inlineAssets";
import { inlineSnapshotStaticStyleHints, sanitizeClone } from "./exporter/prepareClone";
import { buildPolySnapshotCss } from "./exporter/snapshotCss";

export { PolySceneSnapshotError } from "./exporter/errors";
export type { PolySceneSnapshotErrorCode } from "./exporter/errors";

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeStyleText(cssText: string): string {
  return cssText.replace(/<\/style/gi, "<\\/style");
}

function snapshotBaseUrl(doc: Document): string {
  return doc.baseURI || doc.URL || doc.defaultView?.location.href || "http://localhost/";
}

/**
 * Serialize the current rendered PolyCSS DOM into a standalone HTML document.
 * The snapshot is intentionally static: it preserves the scene's current DOM,
 * inlines CSS image assets, and emits no scripts or PolyCSS runtime imports.
 */
export async function exportPolySceneSnapshot(target: Element): Promise<string> {
  if (!isElement(target)) {
    throw new PolySceneSnapshotError(
      "INVALID_TARGET",
      "exportPolySceneSnapshot: target must be an Element.",
    );
  }

  const root = findPolySnapshotRoot(target);
  if (!root) {
    throw new PolySceneSnapshotError(
      "SCENE_NOT_FOUND",
      "exportPolySceneSnapshot: target is not inside and does not contain a rendered PolyCSS scene.",
    );
  }

  const doc = target.ownerDocument;
  const ctx: InlineContext = {
    baseUrl: snapshotBaseUrl(doc),
    cache: new Map(),
  };
  const clone = root.cloneNode(true) as Element;
  const features = collectSnapshotCssFeatures(clone);

  inlineSnapshotStaticStyleHints(root, clone, features);
  sanitizeClone(clone);
  const assetCss = await compactSharedInlineAssets(clone, ctx);
  await inlineCloneStyleUrls(clone, ctx);

  const baseCss = await inlineCssUrls(
    [buildPolySnapshotCss(features), assetCss].filter(Boolean).join("\n\n"),
    ctx,
  );
  const title = doc.title ? `<title>${escapeHtmlText(doc.title)}</title>` : "";

  return [
    "<!doctype html>",
    "<html>",
    "<head>",
    '<meta charset="utf-8">',
    title,
    `<style>${escapeStyleText(baseCss)}</style>`,
    "</head>",
    "<body>",
    clone.outerHTML,
    "</body>",
    "</html>",
  ].filter(Boolean).join("");
}
