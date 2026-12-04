import type { SnapshotCssFeatures } from "./cssFeatures";
import { allElements, cleanupEmptyStyleAttr, inlineStyleFor } from "./dom";

const LIGHTING_CUSTOM_PROPS = [
  "--plx", "--ply", "--plz",
  "--plr", "--plg", "--plb", "--pli",
  "--par", "--pag", "--pab", "--pai",
  "--pnx", "--pny", "--pnz",
  "--psr", "--psg", "--psb",
  "--plam",
  "--polycss-light-preview-active",
  "--polycss-preview-r",
  "--polycss-preview-g",
  "--polycss-preview-b",
] as const;

const SHADOW_CUSTOM_PROPS = [
  "--clx", "--cly", "--clz", "--shadow-ground-cssz",
] as const;

const ATLAS_CUSTOM_PROPS = [
  "--polycss-atlas-size",
  "--polycss-atlas-width",
  "--polycss-atlas-height",
  "--polycss-atlas-leaf-sizing",
  "--polycss-atlas-url",
  "--polycss-atlas-position",
  "--polycss-atlas-image-size",
] as const;

const ATLAS_DIMENSION_CUSTOM_PROPS = [
  "--polycss-atlas-size",
  "--polycss-atlas-width",
  "--polycss-atlas-height",
  "--polycss-atlas-leaf-sizing",
] as const;

function inheritedInlineCustomProperty(el: Element, property: string): string {
  let current: Element | null = el;
  while (current) {
    const value = inlineStyleFor(current)?.getPropertyValue(property).trim();
    if (value) return value;
    current = current.parentElement;
  }
  return "";
}

export function inlineSnapshotStaticStyleHints(
  sourceRoot: Element,
  cloneRoot: Element,
  features: SnapshotCssFeatures,
): void {
  const sourceElements = allElements(sourceRoot);
  const cloneElements = allElements(cloneRoot);
  for (let i = 0; i < cloneElements.length; i++) {
    const sourceEl = sourceElements[i];
    const cloneEl = cloneElements[i];
    if (!sourceEl || !cloneEl) continue;
    const cloneStyle = inlineStyleFor(cloneEl);
    if (!cloneStyle) continue;

    if (cloneEl.classList.contains("polycss-mesh")) {
      const origin = cloneStyle.getPropertyValue("--origin").trim();
      if (origin) {
        cloneStyle.setProperty("transform-origin", origin);
        cloneStyle.removeProperty("--origin");
      }
    }

    const tag = cloneEl.tagName.toLowerCase();
    if (tag === "s") {
      const atlasSize = cloneStyle.getPropertyValue("--polycss-atlas-size").trim();
      const atlasWidth = cloneStyle.getPropertyValue("--polycss-atlas-width").trim() || atlasSize;
      const atlasHeight = cloneStyle.getPropertyValue("--polycss-atlas-height").trim() || atlasSize;
      if (atlasWidth) {
        cloneStyle.setProperty("width", atlasWidth);
      }
      if (atlasHeight) {
        cloneStyle.setProperty("height", atlasHeight);
      }
      if (!features.hasDynamicLighting) {
        for (const property of ATLAS_CUSTOM_PROPS) {
          cloneStyle.removeProperty(property);
        }
      } else {
        for (const property of ATLAS_DIMENSION_CUSTOM_PROPS) {
          cloneStyle.removeProperty(property);
        }
      }
    } else if (tag === "b" || tag === "i" || tag === "u") {
      const paint = inheritedInlineCustomProperty(sourceEl, "--polycss-paint");
      const computedColor = !features.hasDynamicLighting
        ? sourceEl.ownerDocument.defaultView?.getComputedStyle(sourceEl).color
        : "";
      if (computedColor) {
        cloneStyle.setProperty("color", computedColor);
      } else if (paint && !cloneStyle.getPropertyValue("color")) {
        cloneStyle.setProperty("color", paint);
      }
    }

    if (!features.hasDynamicLighting) {
      for (const property of LIGHTING_CUSTOM_PROPS) {
        cloneStyle.removeProperty(property);
      }
    }
    if (!features.hasQ) {
      for (const property of SHADOW_CUSTOM_PROPS) {
        cloneStyle.removeProperty(property);
      }
    }
    cloneStyle.removeProperty("will-change");
    cloneStyle.removeProperty("--polycss-paint");
    cleanupEmptyStyleAttr(cloneEl);
  }
}

export function sanitizeClone(root: Element): void {
  for (const script of Array.from(root.querySelectorAll("script"))) {
    script.remove();
  }

  for (const el of allElements(root)) {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.toLowerCase().startsWith("on")) {
        el.removeAttribute(attr.name);
      }
    }
  }
}
