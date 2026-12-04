import type { PolyVoxelFace, Vec3 } from "@layoutit/polycss-core";

export type Axis = "x" | "y" | "z";
export type VoxelSeamSide = "left" | "right" | "top" | "bottom";
export type WorldAxisIndex = 0 | 1 | 2;

export interface VoxelSeamBleed {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface BrushState {
  color?: string;
  transform?: string;
}

export type BrushElement = HTMLElement & {
  __polycssVoxelBrushState?: BrushState;
};

export type FaceHostElement = HTMLElement & {
  __polycssVoxelFaceHost?: true;
};

export interface DirectMatrixItem {
  axis: Axis;
  face: PolyVoxelFace;
  left: number;
  top: number;
  width: number;
  height: number;
  z: number;
  baseColor: string;
  sourceIndex: number;
  bleed: VoxelSeamBleed;
}

export const DESKTOP_PRIMITIVE_SIZE = 1;
export const MOBILE_PRIMITIVE_SIZE = 8;

export const FACE_NORMALS: Record<PolyVoxelFace, Vec3> = {
  t: [0, 0, 1],
  b: [0, 0, -1],
  fl: [0, 1, 0],
  br: [0, -1, 0],
  fr: [1, 0, 0],
  bl: [-1, 0, 0],
};

export const FACE_ORDER: PolyVoxelFace[] = ["t", "b", "bl", "br", "fr", "fl"];

export const FACE_BY_NORMAL = new Map<string, PolyVoxelFace>([
  ["0,0,1", "t"],
  ["0,0,-1", "b"],
  ["0,1,0", "fl"],
  ["0,-1,0", "br"],
  ["1,0,0", "fr"],
  ["-1,0,0", "bl"],
]);
