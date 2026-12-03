import type { Vec3 } from "../types";
import { worldPositionToCss } from "../shadow/receiverFaceGroups";

export interface PolyMeshTransformInput {
  position?: Vec3;
  scale?: number | Vec3;
  rotation?: Vec3;
}

/**
 * Build the mesh wrapper transform used by every renderer for PolyCSS's
 * world-frame mesh transform contract.
 */
export function buildPolyMeshTransform(
  t: PolyMeshTransformInput,
): string | undefined {
  const sx = typeof t.scale === "number" ? t.scale : (t.scale?.[0] ?? 1);
  const sy = typeof t.scale === "number" ? t.scale : (t.scale?.[1] ?? 1);
  const sz = typeof t.scale === "number" ? t.scale : (t.scale?.[2] ?? 1);
  const hasScale = sx !== 1 || sy !== 1 || sz !== 1;
  const hasRotation = !!t.rotation && (!!t.rotation[0] || !!t.rotation[1] || !!t.rotation[2]);
  const cssPos = t.position ? worldPositionToCss(t.position) : [0, 0, 0] as Vec3;

  const parts: string[] = [];
  if (cssPos[0] !== 0 || cssPos[1] !== 0 || cssPos[2] !== 0) {
    parts.push(`translate3d(${cssPos[0]}px, ${cssPos[1]}px, ${cssPos[2]}px)`);
  }
  if (hasRotation) {
    if (t.rotation![0]) parts.push(`rotateY(${-t.rotation![0]}deg)`);
    if (t.rotation![1]) parts.push(`rotateX(${-t.rotation![1]}deg)`);
    if (t.rotation![2]) parts.push(`rotateZ(${-t.rotation![2]}deg)`);
  }
  if (hasScale) {
    parts.push(`scale3d(${sx}, ${sy}, ${sz})`);
  }
  return parts.length > 0 ? parts.join(" ") : undefined;
}

/**
 * Build the wrapper transform string for `<poly-iframe>` / `<PolyIframe>`.
 * Applies world→CSS position swap, conjugated rotation, scale, and a trailing
 * `translate(-cssWidth/2, -cssHeight/2)` so transforms pivot at the iframe center.
 */
export function buildPolyIframeTransform(
  position: Vec3 | undefined,
  rotation: Vec3 | undefined,
  scale: number | Vec3 | undefined,
  cssWidth: number,
  cssHeight: number,
): string {
  const sx = typeof scale === "number" ? scale : (scale?.[0] ?? 1);
  const sy = typeof scale === "number" ? scale : (scale?.[1] ?? 1);
  const sz = typeof scale === "number" ? scale : (scale?.[2] ?? 1);
  const hasScale = sx !== 1 || sy !== 1 || sz !== 1;
  const hasRotation = !!rotation && (!!rotation[0] || !!rotation[1] || !!rotation[2]);
  const cssPos = position ? worldPositionToCss(position) : ([0, 0, 0] as Vec3);

  const parts: string[] = [];
  parts.push(`translate3d(${cssPos[0]}px, ${cssPos[1]}px, ${cssPos[2]}px)`);
  if (hasRotation) {
    if (rotation![0]) parts.push(`rotateY(${-rotation![0]}deg)`);
    if (rotation![1]) parts.push(`rotateX(${-rotation![1]}deg)`);
    if (rotation![2]) parts.push(`rotateZ(${-rotation![2]}deg)`);
  }
  if (hasScale) {
    parts.push(`scale3d(${sx}, ${sy}, ${sz})`);
  }
  parts.push(`translate(${-cssWidth / 2}px, ${-cssHeight / 2}px)`);
  return parts.join(" ");
}
