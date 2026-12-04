import type { Vec3 } from "../../types";
import type { GltfDoc, GltfNode, Mat4, NodePose } from "./types";

// ── Node transform math ─────────────────────────────────────────────────

export const IDENTITY4: Mat4 = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];

export function mulMat4(a: Mat4, b: Mat4): Mat4 {
  const out = new Array(16) as Mat4;
  return mulMat4Into(out, a, b);
}

export function mulMat4Into(out: Mat4, a: Mat4, b: Mat4): Mat4 {
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

export function trsToMat4(t?: number[], r?: number[], s?: number[]): Mat4 {
  const tx = t?.[0] ?? 0, ty = t?.[1] ?? 0, tz = t?.[2] ?? 0;
  const qx = r?.[0] ?? 0, qy = r?.[1] ?? 0, qz = r?.[2] ?? 0, qw = r?.[3] ?? 1;
  const sx = s?.[0] ?? 1, sy = s?.[1] ?? 1, sz = s?.[2] ?? 1;

  const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
  const xx = qx * x2, xy = qx * y2, xz = qx * z2;
  const yy = qy * y2, yz = qy * z2, zz = qz * z2;
  const wx = qw * x2, wy = qw * y2, wz = qw * z2;

  return [
    (1 - (yy + zz)) * sx, (xy + wz) * sx,       (xz - wy) * sx,       0,
    (xy - wz) * sy,       (1 - (xx + zz)) * sy, (yz + wx) * sy,       0,
    (xz + wy) * sz,       (yz - wx) * sz,       (1 - (xx + yy)) * sz, 0,
    tx,                   ty,                   tz,                   1,
  ];
}

export function nodeLocalMatrix(n: GltfNode): Mat4 {
  if (n.matrix && n.matrix.length === 16) return n.matrix.slice() as Mat4;
  return trsToMat4(n.translation, n.rotation, n.scale);
}

export function lerpArray(a: number[], b: number[], t: number): number[] {
  const out = new Array(Math.min(a.length, b.length));
  for (let i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * t;
  return out;
}

export function normalizeQuat(q: number[]): number[] {
  const len = Math.hypot(q[0] ?? 0, q[1] ?? 0, q[2] ?? 0, q[3] ?? 1) || 1;
  return [
    (q[0] ?? 0) / len,
    (q[1] ?? 0) / len,
    (q[2] ?? 0) / len,
    (q[3] ?? 1) / len,
  ];
}

export function slerpQuat(aIn: number[], bIn: number[], t: number): number[] {
  const a = normalizeQuat(aIn);
  let b = normalizeQuat(bIn);
  let cos = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (cos < 0) {
    cos = -cos;
    b = [-b[0], -b[1], -b[2], -b[3]];
  }
  if (cos > 0.9995) return normalizeQuat(lerpArray(a, b, t));
  const theta = Math.acos(Math.max(-1, Math.min(1, cos)));
  const sinTheta = Math.sin(theta);
  const wa = Math.sin((1 - t) * theta) / sinTheta;
  const wb = Math.sin(t * theta) / sinTheta;
  return normalizeQuat([
    a[0] * wa + b[0] * wb,
    a[1] * wa + b[1] * wb,
    a[2] * wa + b[2] * wb,
    a[3] * wa + b[3] * wb,
  ]);
}

export function poseFromNode(node: GltfNode | undefined): NodePose {
  return {
    translation: node?.translation?.slice() ?? [0, 0, 0],
    rotation: node?.rotation?.slice() ?? [0, 0, 0, 1],
    scale: node?.scale?.slice() ?? [1, 1, 1],
    matrix: node?.matrix && node.matrix.length === 16 ? node.matrix.slice() as Mat4 : undefined,
  };
}

export function poseLocalMatrix(pose: NodePose): Mat4 {
  if (pose.matrix) return pose.matrix.slice() as Mat4;
  return trsToMat4(pose.translation, pose.rotation, pose.scale);
}

function collectSceneRoots(doc: GltfDoc): number[] {
  const sceneIdx = doc.scene ?? 0;
  const roots = doc.scenes?.[sceneIdx]?.nodes;
  if (roots && roots.length > 0) return roots;
  return [];
}

export function computeWorldMatrices(doc: GltfDoc, localMatrices: Mat4[]): Mat4[] {
  const nodes = doc.nodes ?? [];
  const worlds: Mat4[] = new Array(nodes.length);
  const visited = new Set<number>();
  const visiting = new Set<number>();

  const walk = (nodeIdx: number, parentWorld: Mat4): void => {
    if (nodeIdx < 0 || nodeIdx >= nodes.length) return;
    if (visiting.has(nodeIdx)) return;
    const world = mulMat4(parentWorld, localMatrices[nodeIdx] ?? IDENTITY4);
    worlds[nodeIdx] = world;
    visited.add(nodeIdx);
    visiting.add(nodeIdx);
    for (const child of nodes[nodeIdx].children ?? []) walk(child, world);
    visiting.delete(nodeIdx);
  };

  const roots = collectSceneRoots(doc);
  if (roots.length > 0) {
    for (const root of roots) walk(root, IDENTITY4);
  }
  for (let i = 0; i < nodes.length; i++) {
    if (!visited.has(i)) walk(i, IDENTITY4);
  }
  return worlds;
}

function sameProjectedVertex(a: Vec3, b: Vec3): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

export function isDegenerateProjectedTriangle(v0: Vec3, v1: Vec3, v2: Vec3): boolean {
  return sameProjectedVertex(v0, v1) || sameProjectedVertex(v0, v2) || sameProjectedVertex(v1, v2);
}
