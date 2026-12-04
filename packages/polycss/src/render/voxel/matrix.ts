import type { Vec3 } from "@layoutit/polycss-core";
import {
  computeProjectiveQuadMatrix,
  resolveProjectiveQuadGuards,
  SOLID_QUAD_CANONICAL_SIZE,
} from "@layoutit/polycss-core";
import type { DirectMatrixItem } from "./types";

const VOXEL_PROJECTIVE_QUAD_GUARDS = resolveProjectiveQuadGuards({ bleed: 0 });

function voxelProjectiveBasis(item: DirectMatrixItem): {
  xAxis: Vec3;
  yAxis: Vec3;
  normal: Vec3;
  tx: number;
  ty: number;
  tz: number;
} {
  if (item.axis === "x") {
    return {
      xAxis: [1, 0, 0],
      yAxis: [0, 0, 1],
      normal: [0, -1, 0],
      tx: 0,
      ty: -item.z,
      tz: 0,
    };
  }
  if (item.axis === "y") {
    return {
      xAxis: [0, 0, 1],
      yAxis: [0, 1, 0],
      normal: [-1, 0, 0],
      tx: -item.z,
      ty: 0,
      tz: 0,
    };
  }
  return {
    xAxis: [1, 0, 0],
    yAxis: [0, 1, 0],
    normal: [0, 0, 1],
    tx: 0,
    ty: 0,
    tz: item.z,
  };
}

function voxelScreenPts(item: DirectMatrixItem): number[] {
  const left = item.left;
  const top = item.top;
  const right = item.left + item.width;
  const bottom = item.top + item.height;
  return [
    left, top,
    right, top,
    right, bottom,
    left, bottom,
  ];
}

function voxelSeamEdgeAmounts(item: DirectMatrixItem): Map<number, number> {
  return new Map([
    [0, item.bleed.top],
    [1, item.bleed.right],
    [2, item.bleed.bottom],
    [3, item.bleed.left],
  ]);
}

function rescaleProjectiveMatrix(matrix: string, primitiveSize: number): string | null {
  const values = matrix.split(",").map(Number);
  if (values.length !== 16 || values.some((value) => !Number.isFinite(value))) return null;
  const scale = SOLID_QUAD_CANONICAL_SIZE / primitiveSize;
  for (let i = 0; i < 8; i += 1) values[i] *= scale;
  return `matrix3d(${values.map((value) => Number(value.toFixed(6))).join(",")})`;
}

function affineVoxelMatrix(item: DirectMatrixItem, primitiveSize: number): string {
  const left = item.left - item.bleed.left;
  const top = item.top - item.bleed.top;
  const width = item.width + item.bleed.left + item.bleed.right;
  const height = item.height + item.bleed.top + item.bleed.bottom;
  const zOffset = item.z;
  const scaleX = width / primitiveSize;
  const scaleY = height / primitiveSize;
  const values = item.axis === "x"
    ? [
        scaleX, 0, 0, 0,
        0, 0, scaleY, 0,
        0, -1, 0, 0,
        left, -zOffset, top, 1,
      ]
    : item.axis === "y"
      ? [
          0, 0, scaleX, 0,
          0, scaleY, 0, 0,
          -1, 0, 0, 0,
          -zOffset, top, left, 1,
        ]
      : [
          scaleX, 0, 0, 0,
          0, scaleY, 0, 0,
          0, 0, 1, 0,
          left, top, zOffset, 1,
        ];
  return `matrix3d(${values.map((value) => Number(value.toFixed(6))).join(",")})`;
}

export function directMatrix(item: DirectMatrixItem, primitiveSize: number): string {
  const { xAxis, yAxis, normal, tx, ty, tz } = voxelProjectiveBasis(item);
  const projective = computeProjectiveQuadMatrix(
    voxelScreenPts(item),
    xAxis,
    yAxis,
    normal,
    tx,
    ty,
    tz,
    VOXEL_PROJECTIVE_QUAD_GUARDS,
    voxelSeamEdgeAmounts(item),
  );
  return projective
    ? rescaleProjectiveMatrix(projective, primitiveSize) ?? affineVoxelMatrix(item, primitiveSize)
    : affineVoxelMatrix(item, primitiveSize);
}
