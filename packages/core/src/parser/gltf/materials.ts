import type {
  PolyTextureAlphaMode,
  PolyTextureWrap,
  PolyTextureWrapMode,
} from "../../types";
import { resolveBufferView } from "./binary";
import type {
  GltfDoc,
  GltfMaterial,
  GltfMaterialTextureInfo,
  GltfTexture,
} from "./types";

export function extractImageUrls(
  doc: GltfDoc,
  buffers: Uint8Array[],
  baseUrl?: string,
): { urls: string[]; objectUrls: string[] } {
  const urls: string[] = [];
  const objectUrls: string[] = [];
  const g = globalThis as unknown as {
    Blob: new (parts: ArrayLike<number>[] | Uint8Array[], opts?: { type?: string }) => unknown;
    URL: { createObjectURL: (b: unknown) => string; new (u: string, base?: string): { href: string } };
  };
  for (const img of doc.images ?? []) {
    if (img.uri) {
      if (baseUrl && !img.uri.startsWith("data:")) {
        try {
          urls.push(new g.URL(img.uri, baseUrl).href);
        } catch {
          urls.push(img.uri);
        }
      } else {
        urls.push(img.uri);
      }
      continue;
    }
    if (img.bufferView !== undefined) {
      let bytes: Uint8Array;
      try {
        const { buffer, view } = resolveBufferView(doc, buffers, img.bufferView);
        const offset = view.byteOffset ?? 0;
        bytes = buffer.subarray(offset, offset + view.byteLength);
      } catch {
        urls.push("");
        continue;
      }
      const mime = img.mimeType ?? "image/png";
      const blob = new g.Blob([bytes], { type: mime });
      const url = g.URL.createObjectURL(blob);
      urls.push(url);
      objectUrls.push(url);
    } else {
      urls.push("");
    }
  }
  return { urls, objectUrls };
}

function gltfWrapMode(value: number | undefined): PolyTextureWrapMode {
  switch (value ?? 10497) {
    case 33071: return "clamp-to-edge";
    case 33648: return "mirrored-repeat";
    case 10497: return "repeat";
    default: return "repeat";
  }
}

function textureWrapForTexture(doc: GltfDoc, texture: GltfTexture | undefined): PolyTextureWrap {
  const sampler = texture?.sampler !== undefined ? doc.samplers?.[texture.sampler] : undefined;
  return {
    s: gltfWrapMode(sampler?.wrapS),
    t: gltfWrapMode(sampler?.wrapT),
  };
}

export function gltfAlphaMode(value: string | undefined): PolyTextureAlphaMode {
  switch (value) {
    case "BLEND": return "blend";
    case "MASK": return "mask";
    case "OPAQUE":
    default: return "opaque";
  }
}

export function buildMaterialTextureMap(doc: GltfDoc, imageUrls: string[]): Map<number, GltfMaterialTextureInfo> {
  const out = new Map<number, GltfMaterialTextureInfo>();
  const mats = doc.materials ?? [];
  for (let i = 0; i < mats.length; i++) {
    const texIdx = mats[i].pbrMetallicRoughness?.baseColorTexture?.index;
    if (texIdx === undefined) continue;
    const texture = doc.textures?.[texIdx];
    const sourceIdx = texture?.source;
    if (sourceIdx === undefined) continue;
    const url = imageUrls[sourceIdx];
    if (url) {
      out.set(i, {
        url,
        wrap: textureWrapForTexture(doc, texture),
        alphaMode: gltfAlphaMode(mats[i].alphaMode),
        texCoord: mats[i].pbrMetallicRoughness?.baseColorTexture?.texCoord ?? 0,
      });
    }
  }
  return out;
}

export function colorFromMaterial(
  mat: GltfMaterial | undefined,
  fallback: string,
  alphaMode: PolyTextureAlphaMode,
): string {
  const c = mat?.pbrMetallicRoughness?.baseColorFactor;
  if (!c || c.length < 3) return fallback;
  const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
  const toHex = (n: number) => Math.round(clamp01(n) * 255).toString(16).padStart(2, "0");
  const toByte = (n: number) => Math.round(clamp01(n) * 255);
  const alpha = alphaMode === "opaque" ? 1 : clamp01(c[3] ?? 1);
  return alpha < 1
    ? `rgba(${toByte(c[0])}, ${toByte(c[1])}, ${toByte(c[2])}, ${Math.round(alpha * 1000) / 1000})`
    : `#${toHex(c[0])}${toHex(c[1])}${toHex(c[2])}`;
}

/**
 * Build an idempotent disposer that revokes each minted blob URL exactly
 * once. Subsequent calls are no-ops, so component unmount paths can call
 * `dispose()` defensively without worrying about double-revoke errors.
 */
export function makeDispose(objectUrls: string[]): () => void {
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    const URL = (globalThis as unknown as { URL?: { revokeObjectURL?: (url: string) => void } }).URL;
    if (!URL?.revokeObjectURL) return;
    for (const url of objectUrls) {
      try { URL.revokeObjectURL(url); } catch { /* swallow — best effort */ }
    }
  };
}
