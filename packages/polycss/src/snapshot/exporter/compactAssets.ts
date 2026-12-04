import { allElements, cleanupEmptyStyleAttr, inlineStyleFor } from "./dom";
import type { InlineContext } from "./inlineAssets";
import {
  escapeCssString,
  extractCssUrl,
  inlineAssetKey,
  inlineAssetUrl,
} from "./inlineAssets";

interface SnapshotAssetRule {
  attr: string;
  value: string;
  property: "background-image" | "--polycss-atlas-url";
  dataUrl: string;
}

function backgroundLonghands(style: CSSStyleDeclaration): {
  position: string;
  size: string;
  repeat: string;
} {
  return {
    position: style.getPropertyValue("background-position").trim(),
    size: style.getPropertyValue("background-size").trim(),
    repeat: style.getPropertyValue("background-repeat").trim(),
  };
}

function restoreBackgroundLonghands(
  style: CSSStyleDeclaration,
  values: ReturnType<typeof backgroundLonghands>,
): void {
  if (values.position) style.setProperty("background-position", values.position);
  if (values.size) style.setProperty("background-size", values.size);
  if (values.repeat) style.setProperty("background-repeat", values.repeat);
}

export async function compactSharedInlineAssets(
  root: Element,
  ctx: InlineContext,
): Promise<string> {
  const rules: SnapshotAssetRule[] = [];
  const assetIds = new Map<string, string>();
  const assetDataUrls = new Map<string, string>();

  const assetIdFor = async (rawUrl: string): Promise<string> => {
    const key = inlineAssetKey(rawUrl, ctx);
    const existing = assetIds.get(key);
    if (existing) return existing;
    const id = `a${assetIds.size}`;
    assetIds.set(key, id);
    assetDataUrls.set(key, await inlineAssetUrl(rawUrl, ctx));
    return id;
  };

  const dataUrlForId = (id: string): string => {
    for (const [key, candidateId] of assetIds) {
      if (candidateId === id) return assetDataUrls.get(key) ?? "";
    }
    return "";
  };

  for (const el of allElements(root)) {
    const style = inlineStyleFor(el);
    if (!style || el.tagName.toLowerCase() !== "s") continue;

    const atlasUrl = extractCssUrl(style.getPropertyValue("--polycss-atlas-url"));
    if (atlasUrl && !atlasUrl.startsWith("#")) {
      const id = await assetIdFor(atlasUrl);
      const attr = "data-polycss-snapshot-atlas";
      el.setAttribute(attr, id);
      style.removeProperty("--polycss-atlas-url");
      rules.push({
        attr,
        value: id,
        property: "--polycss-atlas-url",
        dataUrl: dataUrlForId(id),
      });
    }

    const backgroundUrl = extractCssUrl(style.getPropertyValue("background-image"));
    if (!backgroundUrl || backgroundUrl.startsWith("#")) continue;
    const id = await assetIdFor(backgroundUrl);
    const attr = "data-polycss-snapshot-bg";
    const longhands = backgroundLonghands(style);
    el.setAttribute(attr, id);
    style.removeProperty("background");
    style.removeProperty("background-image");
    restoreBackgroundLonghands(style, longhands);
    rules.push({
      attr,
      value: id,
      property: "background-image",
      dataUrl: dataUrlForId(id),
    });
    cleanupEmptyStyleAttr(el);
  }

  const seenRules = new Set<string>();
  return rules
    .filter((rule) => {
      const key = `${rule.attr}|${rule.value}|${rule.property}`;
      if (seenRules.has(key)) return false;
      seenRules.add(key);
      return true;
    })
    .map((rule) => (
      `.polycss-scene [${rule.attr}="${rule.value}"] {\n` +
      `  ${rule.property}: url("${escapeCssString(rule.dataUrl)}");\n` +
      "}"
    ))
    .join("\n\n");
}
