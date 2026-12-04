import type {
  CameraCullRotation,
  PolyVoxelFace,
  Vec3,
} from "@layoutit/polycss-core";
import {
  normalFacesCamera,
  rotateVec3,
  rotateVec3InWrapperCssFrame,
} from "@layoutit/polycss-core";
import type { DirectMatrixItem } from "./types";
import { FACE_NORMALS, FACE_ORDER } from "./types";

export function visibleFaceSignature(rotation: CameraCullRotation): string {
  const visible: string[] = [];
  for (const face of FACE_ORDER) {
    if (normalFacesCamera(FACE_NORMALS[face], rotation)) visible.push(face);
  }
  return visible.join("|");
}

function itemCenter(item: DirectMatrixItem): Vec3 {
  if (item.axis === "x") {
    return [item.left + item.width / 2, -item.z, item.top + item.height / 2];
  }
  if (item.axis === "y") {
    return [-item.z, item.top + item.height / 2, item.left + item.width / 2];
  }
  return [item.left + item.width / 2, item.top + item.height / 2, item.z];
}

function projectedPoint(item: DirectMatrixItem, rotation: CameraCullRotation): { x: number; y: number } {
  let center = itemCenter(item);
  const meshRotation = rotation.meshRotation;
  if (meshRotation) {
    // Match the wrapper's actual CSS rotation (world↔CSS conjugation) so
    // item-ordering uses the same projected positions the browser composites.
    center = rotateVec3InWrapperCssFrame(center, meshRotation);
  }
  const [x, y] = rotateVec3(center, rotation.rotX, 0, rotation.rotY);
  return { x, y };
}

export function orderDirectMatrixItems(
  items: readonly DirectMatrixItem[],
  visibleFaces: Set<PolyVoxelFace>,
  rotation: CameraCullRotation,
): DirectMatrixItem[] {
  const entries = items
    .filter((item) => visibleFaces.has(item.face))
    .map((item) => ({ item, ...projectedPoint(item, rotation) }));
  if (entries.length === 0) return [];

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const entry of entries) {
    minX = Math.min(minX, entry.x);
    maxX = Math.max(maxX, entry.x);
    minY = Math.min(minY, entry.y);
    maxY = Math.max(maxY, entry.y);
  }

  const tileCount = 4;
  const spanX = Math.max(1e-6, maxX - minX);
  const spanY = Math.max(1e-6, maxY - minY);
  const tiles = new Map<string, {
    tx: number;
    ty: number;
    sourceIndex: number;
    items: DirectMatrixItem[];
  }>();
  for (const entry of entries) {
    const tx = Math.min(
      tileCount - 1,
      Math.max(0, Math.floor(((entry.x - minX) / spanX) * tileCount)),
    );
    const ty = Math.min(
      tileCount - 1,
      Math.max(0, Math.floor(((entry.y - minY) / spanY) * tileCount)),
    );
    const key = `${tx}:${ty}`;
    let tile = tiles.get(key);
    if (!tile) {
      tile = { tx, ty, sourceIndex: entry.item.sourceIndex, items: [] };
      tiles.set(key, tile);
    }
    tile.items.push(entry.item);
    tile.sourceIndex = Math.min(tile.sourceIndex, entry.item.sourceIndex);
  }

  return Array.from(tiles.values())
    .sort((a, b) => (a.ty - b.ty) || (a.tx - b.tx) || a.sourceIndex - b.sourceIndex)
    .flatMap((tile) => tile.items);
}

export function itemsByFaceOrder(
  orderedItems: readonly DirectMatrixItem[],
): { orderedFaces: PolyVoxelFace[]; itemsByFace: Map<PolyVoxelFace, DirectMatrixItem[]> } {
  const seen = new Set<PolyVoxelFace>();
  const orderedFaces: PolyVoxelFace[] = [];
  const itemsByFace = new Map<PolyVoxelFace, DirectMatrixItem[]>();
  for (const item of orderedItems) {
    if (!seen.has(item.face)) {
      seen.add(item.face);
      orderedFaces.push(item.face);
    }
    let faceItems = itemsByFace.get(item.face);
    if (!faceItems) {
      faceItems = [];
      itemsByFace.set(item.face, faceItems);
    }
    faceItems.push(item);
  }
  return { orderedFaces, itemsByFace };
}
