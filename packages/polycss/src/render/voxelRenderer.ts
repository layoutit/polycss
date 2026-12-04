import type {
  CameraCullRotation,
  PolyAmbientLight,
  PolyDirectionalLight,
  PolyVoxelFace,
  Polygon,
} from "@layoutit/polycss-core";
import { buildDirectMatrixItems } from "./voxel/items";
import { directMatrix } from "./voxel/matrix";
import {
  itemsByFaceOrder,
  orderDirectMatrixItems,
  visibleFaceSignature,
} from "./voxel/ordering";
import { shadeBrushColor } from "./voxel/shading";
import type {
  BrushElement,
  DirectMatrixItem,
  FaceHostElement,
} from "./voxel/types";
import {
  DESKTOP_PRIMITIVE_SIZE,
  FACE_NORMALS,
  FACE_ORDER,
  MOBILE_PRIMITIVE_SIZE,
} from "./voxel/types";

export interface PolyVoxelRenderer {
  readonly brushCount: number;
  render(rotation: CameraCullRotation): void;
  syncCamera(rotation: CameraCullRotation): void;
  dispose(): void;
}

export interface PolyVoxelRendererOptions {
  doc: Document;
  wrapper: HTMLElement;
  polygons?: readonly Polygon[];
  directionalLight?: PolyDirectionalLight;
  ambientLight?: PolyAmbientLight;
}

function applyBrush(
  el: BrushElement,
  color: string,
  transform: string,
): void {
  const state = (el.__polycssVoxelBrushState ??= {});
  if (state.color !== color) {
    el.style.color = color;
    state.color = color;
  }
  if (state.transform !== transform) {
    el.style.transform = transform;
    state.transform = transform;
  }
}

function isMobileDocument(doc: Document): boolean {
  const media = doc.defaultView?.matchMedia;
  if (!media) return false;
  return media("(pointer: coarse)").matches || media("(hover: none)").matches;
}

function primitiveSizeForDocument(doc: Document): number {
  return isMobileDocument(doc) ? MOBILE_PRIMITIVE_SIZE : DESKTOP_PRIMITIVE_SIZE;
}

export function createPolyVoxelRenderer(
  options: PolyVoxelRendererOptions,
): PolyVoxelRenderer | null {
  const { doc, wrapper, polygons, directionalLight, ambientLight } = options;
  const directMatrixItems = buildDirectMatrixItems(polygons);
  if (directMatrixItems.length === 0) return null;
  const itemFaces = new Set(directMatrixItems.map((item) => item.face));
  wrapper.classList.add("polycss-voxel-mesh");
  const primitiveSize = primitiveSizeForDocument(doc);
  if (primitiveSize !== DESKTOP_PRIMITIVE_SIZE) {
    wrapper.style.setProperty("--polycss-voxel-primitive", `${primitiveSize}px`);
  }

  const colorCache = new Map<string, string>();
  const shadedColor = (face: PolyVoxelFace, baseColor: string): string => {
    const key = `${face}|${baseColor}`;
    const cached = colorCache.get(key);
    if (cached) return cached;
    const shaded = shadeBrushColor(FACE_NORMALS[face], baseColor, directionalLight, ambientLight);
    colorCache.set(key, shaded);
    return shaded;
  };

  const elementBySourceIndex = new Map<number, BrushElement>();
  const hostByFace = new Map<PolyVoxelFace, FaceHostElement>();
  const faceOrderKeys = new Map<PolyVoxelFace, string>();
  const directMatrixItemsByFace = new Map<PolyVoxelFace, DirectMatrixItem[]>();
  for (const item of directMatrixItems) {
    let faceItems = directMatrixItemsByFace.get(item.face);
    if (!faceItems) {
      faceItems = [];
      directMatrixItemsByFace.set(item.face, faceItems);
    }
    faceItems.push(item);
  }
  let lastSignature = "";
  let mountedBrushCount = 0;
  let mountedFaces = new Set<PolyVoxelFace>();

  const brushForItem = (item: DirectMatrixItem): BrushElement => {
    let el = elementBySourceIndex.get(item.sourceIndex);
    if (!el) {
      el = doc.createElement("b") as BrushElement;
      elementBySourceIndex.set(item.sourceIndex, el);
      applyBrush(
        el,
        shadedColor(item.face, item.baseColor),
        directMatrix(item, primitiveSize),
      );
    }
    return el;
  };

  const hostForFace = (face: PolyVoxelFace): FaceHostElement => {
    let host = hostByFace.get(face);
    if (!host) {
      host = doc.createElement("span") as FaceHostElement;
      host.className = `polycss-voxel-face polycss-voxel-face-${face}`;
      host.dataset.polycssVoxelFace = face;
      host.__polycssVoxelFaceHost = true;
      hostByFace.set(face, host);
    }
    return host;
  };

  const firstPreservedChild = (): ChildNode | null => {
    for (const child of Array.from(wrapper.childNodes)) {
      if ((child as FaceHostElement).__polycssVoxelFaceHost) continue;
      return child;
    }
    return null;
  };

  const syncFaceHost = (face: PolyVoxelFace, items: readonly DirectMatrixItem[]): void => {
    const nextOrderKey = items.map((item) => item.sourceIndex).join(",");
    if (faceOrderKeys.get(face) === nextOrderKey) return;
    const host = hostForFace(face);
    const fragment = doc.createDocumentFragment();
    for (const item of items) fragment.appendChild(brushForItem(item));
    host.replaceChildren(fragment);
    faceOrderKeys.set(face, nextOrderKey);
  };

  const prebuildFaceHosts = (): void => {
    for (const face of FACE_ORDER) {
      if (!itemFaces.has(face)) continue;
      syncFaceHost(face, directMatrixItemsByFace.get(face) ?? []);
    }
  };

  const facesForSignature = (signature: string): Set<PolyVoxelFace> =>
    new Set(signature.split("|").filter(Boolean) as PolyVoxelFace[]);

  const faceOrderForSignature = (signature: string): PolyVoxelFace[] => {
    const visibleFaces = facesForSignature(signature);
    return FACE_ORDER.filter((face) => visibleFaces.has(face) && itemFaces.has(face));
  };

  const countBrushesForFaces = (faces: Iterable<PolyVoxelFace>): number => {
    let count = 0;
    for (const face of faces) count += directMatrixItemsByFace.get(face)?.length ?? 0;
    return count;
  };

  const mountFaceHosts = (orderedFaces: readonly PolyVoxelFace[], reorderMountedFaces: boolean): void => {
    const nextFaces = new Set(orderedFaces);
    for (const face of mountedFaces) {
      if (nextFaces.has(face)) continue;
      const host = hostByFace.get(face);
      if (host?.parentNode === wrapper) wrapper.removeChild(host);
    }

    if (reorderMountedFaces) {
      const fragment = doc.createDocumentFragment();
      for (const face of orderedFaces) fragment.appendChild(hostForFace(face));
      wrapper.insertBefore(fragment, firstPreservedChild());
      mountedFaces = nextFaces;
      return;
    }

    for (let i = 0; i < orderedFaces.length; i += 1) {
      const face = orderedFaces[i];
      const host = hostForFace(face);
      if (host.parentNode === wrapper) continue;
      let reference: ChildNode | null = null;
      for (let j = i + 1; j < orderedFaces.length; j += 1) {
        const nextHost = hostByFace.get(orderedFaces[j]);
        if (nextHost?.parentNode === wrapper) {
          reference = nextHost;
          break;
        }
      }
      wrapper.insertBefore(host, reference ?? firstPreservedChild());
    }
    mountedFaces = nextFaces;
  };

  const draw = (signature: string, rotation: CameraCullRotation, syncOrder: boolean): void => {
    if (!syncOrder) {
      const orderedFaces = faceOrderForSignature(signature);
      mountFaceHosts(orderedFaces, false);
      mountedBrushCount = countBrushesForFaces(orderedFaces);
      return;
    }

    const visibleFaces = new Set(signature.split("|").filter(Boolean) as PolyVoxelFace[]);
    const orderedItems = orderDirectMatrixItems(directMatrixItems, visibleFaces, rotation);
    const { orderedFaces, itemsByFace } = itemsByFaceOrder(orderedItems);

    for (const face of orderedFaces) {
      syncFaceHost(face, itemsByFace.get(face) ?? []);
    }
    mountFaceHosts(orderedFaces, true);
    mountedBrushCount = orderedItems.length;
  };

  prebuildFaceHosts();

  return {
    get brushCount() { return mountedBrushCount; },
    render(rotation: CameraCullRotation) {
      lastSignature = visibleFaceSignature(rotation);
      draw(lastSignature, rotation, true);
    },
    syncCamera(rotation: CameraCullRotation) {
      const nextSignature = visibleFaceSignature(rotation);
      if (nextSignature === lastSignature) return;
      lastSignature = nextSignature;
      draw(nextSignature, rotation, false);
    },
    dispose() {
      for (const host of hostByFace.values()) host.remove();
      wrapper.classList.remove("polycss-voxel-mesh");
      wrapper.style.removeProperty("--polycss-voxel-primitive");
      elementBySourceIndex.clear();
      hostByFace.clear();
      faceOrderKeys.clear();
      mountedBrushCount = 0;
      mountedFaces = new Set();
      lastSignature = "";
    },
  };
}
