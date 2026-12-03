/**
 * Shared standalone `<PolyMesh>` DOM helpers for React and Vue adapters.
 */
import type { Polygon } from "@layoutit/polycss-core";
import {
  renderPolygonsWithTextureAtlas,
  type RenderTextureAtlasOptions,
} from "../render/textureAtlas";

const RESOLVED_PROMISE = Promise.resolve();

/**
 * Re-apply `.polycss-voxel-mesh` on an adopted direct-voxel wrapper after
 * React/Vue reconciles its `className`/`class` attribute.
 */
export function restoreVoxelMeshClass(el: HTMLElement | null): void {
  if (!el) return;
  for (let i = 0; i < el.children.length; i += 1) {
    if (el.children[i]?.classList.contains("polycss-voxel-face")) {
      el.classList.add("polycss-voxel-mesh");
      break;
    }
  }
}

export function clearOwnedDomNodes(owned: Set<Node>): void {
  for (const node of owned) {
    node.parentNode?.removeChild(node);
  }
  owned.clear();
}

export interface StandaloneMeshMountResult {
  dispose: () => void;
  ready: Promise<void>;
}

/**
 * Render polygons directly into a standalone `<PolyMesh>` wrapper element
 * (when mounted outside a `<PolyScene>`), preserving any non-owned static
 * framework children at the end of the wrapper.
 */
export function renderStandaloneMeshIntoWrapper(
  el: HTMLElement,
  owned: Set<Node>,
  polygons: Polygon[],
  options: RenderTextureAtlasOptions,
): StandaloneMeshMountResult {
  clearOwnedDomNodes(owned);
  if (polygons.length === 0) {
    return { dispose: () => {}, ready: RESOLVED_PROMISE };
  }
  const result = renderPolygonsWithTextureAtlas(polygons, options);
  const firstStatic = Array.from(el.childNodes).find((n) => !owned.has(n)) ?? null;
  const frag = (el.ownerDocument ?? document).createDocumentFragment();
  for (const item of result.rendered) {
    owned.add(item.element);
    frag.appendChild(item.element);
  }
  el.insertBefore(frag, firstStatic);
  return {
    dispose: () => {
      result.dispose();
      clearOwnedDomNodes(owned);
    },
    ready: result.pagesReady ?? RESOLVED_PROMISE,
  };
}
