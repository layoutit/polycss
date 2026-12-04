import type {
  Polygon,
  PolyTextureAlphaMode,
  PolyTextureWrap,
  Vec2,
  Vec3,
} from "../../types";
import { transformPointMat4 as transformPoint } from "../../math/vec3";
import type { ParseAnimationController } from "../types";
import { readAccessorComponents } from "./binary";
import {
  computeWorldMatrices,
  IDENTITY4,
  lerpArray,
  mulMat4Into,
  normalizeQuat,
  poseFromNode,
  poseLocalMatrix,
  slerpQuat,
} from "./transforms";
import type {
  AnimatedPolygonSourceRef,
  AnimatedPrimitiveSource,
  GltfDoc,
  Mat4,
  NodePose,
  RawTri,
  RuntimeAnimationChannel,
  RuntimeAnimationClip,
  RuntimeAnimationSampler,
  RuntimeSourceTriangleMask,
} from "./types";

interface GltfAnimationRuntimeInfo {
  withPolygonFilter(indices: readonly number[]): ParseAnimationController | undefined;
}

const GLTF_ANIMATION_RUNTIME_INFO = Symbol("polycss.gltfAnimationRuntimeInfo");
const POLY_ANIMATION_TRIANGLE_FRAME_SOURCE = Symbol.for("polycss.animation.triangleFrameSource");

interface PolyAnimationTriangleFrame {
  polygonCount: number;
  vertices: Float64Array;
  colors?: readonly (string | undefined)[];
  textureFlags?: readonly boolean[];
  solidTriangles?: boolean;
}

interface GltfAnimationController extends ParseAnimationController {
  [GLTF_ANIMATION_RUNTIME_INFO]?: GltfAnimationRuntimeInfo;
  [POLY_ANIMATION_TRIANGLE_FRAME_SOURCE]?: (
    clip: number | string,
    timeSeconds: number,
  ) => PolyAnimationTriangleFrame | null | undefined;
}

export function filterGltfAnimationController(
  animation: ParseAnimationController | undefined,
  indices: readonly number[],
): ParseAnimationController | undefined {
  return animation
    ? (animation as GltfAnimationController)[GLTF_ANIMATION_RUNTIME_INFO]?.withPolygonFilter(indices)
    : undefined;
}

function readMat4Array(doc: GltfDoc, buffers: Uint8Array[], accessorIdx: number | undefined, count: number): Mat4[] {
  if (accessorIdx === undefined) {
    return Array.from({ length: count }, () => IDENTITY4.slice() as Mat4);
  }
  const { values, componentCount, count: accCount } = readAccessorComponents(doc, buffers, accessorIdx);
  if (componentCount !== 16) {
    throw new Error(`parseGltf: inverseBindMatrices accessor ${accessorIdx} is not MAT4`);
  }
  const out: Mat4[] = [];
  for (let i = 0; i < count; i++) {
    const sourceIndex = Math.min(i, accCount - 1);
    out.push(values.slice(sourceIndex * 16, sourceIndex * 16 + 16) as Mat4);
  }
  return out;
}

function samplerValueAt(sampler: RuntimeAnimationSampler, keyIndex: number): number[] {
  const cc = sampler.componentCount;
  const base = sampler.interpolation === "CUBICSPLINE"
    ? (keyIndex * 3 + 1) * cc
    : keyIndex * cc;
  return sampler.output.slice(base, base + cc);
}

function sampleAnimationChannel(sampler: RuntimeAnimationSampler, timeSeconds: number, path: string): number[] {
  const times = sampler.input;
  if (times.length === 0) return [];
  if (times.length === 1 || timeSeconds <= times[0]) return samplerValueAt(sampler, 0);
  const lastIndex = times.length - 1;
  if (timeSeconds >= times[lastIndex]) return samplerValueAt(sampler, lastIndex);

  let lo = 0;
  let hi = lastIndex;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= timeSeconds) lo = mid;
    else hi = mid;
  }

  const t0 = times[lo];
  const t1 = times[lo + 1];
  const amount = t1 > t0 ? (timeSeconds - t0) / (t1 - t0) : 0;
  const a = samplerValueAt(sampler, lo);
  const b = samplerValueAt(sampler, lo + 1);
  if (sampler.interpolation === "STEP") return a;
  if (path === "rotation") return slerpQuat(a, b, amount);
  return lerpArray(a, b, amount);
}

function buildRuntimeAnimationClips(doc: GltfDoc, buffers: Uint8Array[]): RuntimeAnimationClip[] {
  const runtimeClips: RuntimeAnimationClip[] = [];
  for (let i = 0; i < (doc.animations?.length ?? 0); i++) {
    const animation = doc.animations![i]!;
    const runtimeSamplers = (animation.samplers ?? []).map((sampler): RuntimeAnimationSampler => {
      const input = readAccessorComponents(doc, buffers, sampler.input);
      const output = readAccessorComponents(doc, buffers, sampler.output);
      return {
        input: input.values,
        output: output.values,
        componentCount: output.componentCount,
        interpolation: sampler.interpolation ?? "LINEAR",
      };
    });

    const channels: RuntimeAnimationChannel[] = [];
    for (const channel of animation.channels ?? []) {
      const targetNode = channel.target.node;
      const path = channel.target.path;
      const sampler = runtimeSamplers[channel.sampler];
      if (targetNode === undefined || !path || !sampler) continue;
      if (path !== "translation" && path !== "rotation" && path !== "scale") continue;
      channels.push({ sampler, targetNode, path });
    }
    const duration = channels.reduce((max, channel) => {
      const times = channel.sampler.input;
      return Math.max(max, times[times.length - 1] ?? 0);
    }, 0);
    runtimeClips.push({
      info: {
        index: i,
        name: animation.name ?? `animation_${i}`,
        duration,
        channelCount: channels.length,
      },
      channels,
    });
  }
  return runtimeClips;
}

function sampleRuntimeClipWorldMatrices(
  doc: GltfDoc,
  basePoses: NodePose[],
  clip: RuntimeAnimationClip,
  timeSecondsIn: number,
): Mat4[] {
  const duration = clip.info.duration;
  const timeSeconds = duration > 0
    ? ((timeSecondsIn % duration) + duration) % duration
    : Math.max(0, timeSecondsIn);

  const poses = basePoses.map((pose): NodePose => ({
    translation: pose.translation.slice(),
    rotation: pose.rotation.slice(),
    scale: pose.scale.slice(),
    matrix: pose.matrix ? pose.matrix.slice() as Mat4 : undefined,
  }));

  for (const channel of clip.channels) {
    const pose = poses[channel.targetNode];
    if (!pose) continue;
    const value = sampleAnimationChannel(channel.sampler, timeSeconds, channel.path);
    pose.matrix = undefined;
    if (channel.path === "translation") pose.translation = value.slice(0, 3);
    else if (channel.path === "rotation") pose.rotation = normalizeQuat(value.slice(0, 4));
    else if (channel.path === "scale") pose.scale = value.slice(0, 3);
  }

  return computeWorldMatrices(doc, poses.map(poseLocalMatrix));
}

export function buildAnimationController(
  doc: GltfDoc,
  buffers: Uint8Array[],
  sources: AnimatedPrimitiveSource[],
  polygonRefs: Array<AnimatedPolygonSourceRef | undefined>,
  project: (v: Vec3) => Vec3,
  projectFrameVertex: (v: Vec3, out: Float64Array, offset: number) => void,
): ParseAnimationController | undefined {
  const animations = doc.animations ?? [];
  if (animations.length === 0 || sources.length === 0) return undefined;

  const basePoses = (doc.nodes ?? []).map((node) => poseFromNode(node));
  const baseLocalMatrices = basePoses.map(poseLocalMatrix);
  const bindWorldMatrices = computeWorldMatrices(doc, baseLocalMatrices);
  const skins = (doc.skins ?? []).map((skin) => ({
    joints: skin.joints ?? [],
    inverseBindMatrices: readMat4Array(doc, buffers, skin.inverseBindMatrices, skin.joints?.length ?? 0),
  }));
  const runtimeClips = buildRuntimeAnimationClips(doc, buffers);

  const clips = runtimeClips.map((clip) => clip.info);
  if (clips.length === 0) return undefined;

  const sourceMasksFromPolygonFilter = (
    indices: readonly number[],
  ): RuntimeSourceTriangleMask[] | undefined => {
    const masks = sources.map((source) => new Array(source.triangleMask.length).fill(false));
    for (const index of indices) {
      const ref = polygonRefs[index];
      if (!ref) return undefined;
      const sourceMask = masks[ref.sourceIndex];
      if (!sourceMask || ref.triangleIndex < 0 || ref.triangleIndex >= sourceMask.length) return undefined;
      sourceMask[ref.triangleIndex] = true;
    }

    return masks.map((triangleMask, sourceIndex): RuntimeSourceTriangleMask => {
      const source = sources[sourceIndex]!;
      const used = new Set<number>();
      let triangleOrdinal = 0;
      for (let i = 0; i + 2 < source.indices.length; i += 3, triangleOrdinal++) {
        if (!triangleMask[triangleOrdinal]) continue;
        used.add(source.indices[i]!);
        used.add(source.indices[i + 1]!);
        used.add(source.indices[i + 2]!);
      }
      return {
        triangleMask,
        activeVertices: Array.from(used).sort((a, b) => a - b),
      };
    });
  };

  const polygonFromWorldTri = (
    v0World: Vec3,
    v1World: Vec3,
    v2World: Vec3,
    color: string,
    texture: string | undefined,
    textureWrap: PolyTextureWrap | undefined,
    textureAlphaMode: PolyTextureAlphaMode | undefined,
    doubleSided: boolean | undefined,
    uvs: Vec2[] | undefined,
  ): Polygon | null => {
    const v0 = project(v0World);
    const v1 = project(v1World);
    const v2 = project(v2World);
    const polygon: Polygon = { vertices: [v0, v1, v2], color };
    if (texture) polygon.texture = texture;
    if (texture && textureWrap) polygon.textureWrap = textureWrap;
    if (texture && textureAlphaMode) polygon.textureAlphaMode = textureAlphaMode;
    if (doubleSided) polygon.doubleSided = true;
    if (uvs) polygon.uvs = uvs;
    return polygon;
  };

  const createController = (
    sourceMaskOverrides?: RuntimeSourceTriangleMask[],
  ): ParseAnimationController => {
    const activeTriangleCapacity = sources.reduce((sum, source, sourceIndex) => {
      const mask = sourceMaskOverrides?.[sourceIndex]?.triangleMask ?? source.triangleMask;
      let count = 0;
      for (let i = 0; i < mask.length; i++) {
        if (mask[i]) count++;
      }
      return sum + count;
    }, 0);
    let triangleFrameVertices = new Float64Array(Math.max(0, activeTriangleCapacity * 9));
    let triangleFrameColors: Array<string | undefined> = new Array(activeTriangleCapacity);
    let triangleFrameTextureFlags: boolean[] = new Array(activeTriangleCapacity).fill(false);
    const triangleFrame: PolyAnimationTriangleFrame = {
      polygonCount: 0,
      vertices: triangleFrameVertices,
      colors: triangleFrameColors,
      textureFlags: triangleFrameTextureFlags,
      solidTriangles: true,
    };
    const sourceWorldPositionCaches = sources.map(
      (source) => new Array<Vec3 | undefined>(source.positions.length),
    );
    const skinJointMatrixCaches: Array<Array<Mat4 | undefined>> = skins.map((skin) =>
      skin.joints.map(() => new Array(16) as Mat4)
    );

    const sampleWorldMatrices = (
      clipRef: number | string,
      timeSecondsIn: number,
    ): Mat4[] | null => {
      const clip = typeof clipRef === "number"
        ? runtimeClips[clipRef]
        : runtimeClips.find((candidate) => candidate.info.name === clipRef);
      if (!clip) return null;
      return sampleRuntimeClipWorldMatrices(doc, basePoses, clip, timeSecondsIn);
    };

    const computeSourceWorldPositions = (
      sourceIndex: number,
      source: AnimatedPrimitiveSource,
      sourceMask: RuntimeSourceTriangleMask | undefined,
      worldMatrices: Mat4[],
    ): Array<Vec3 | undefined> => {
      const activeVertices = sourceMask?.activeVertices;
      const worldPositions = sourceWorldPositionCaches[sourceIndex]!;
      const writeWorldPosition = (i: number, x: number, y: number, z: number): void => {
        const out = worldPositions[i];
        if (out) {
          out[0] = x;
          out[1] = y;
          out[2] = z;
        } else {
          worldPositions[i] = [x, y, z];
        }
      };
      if (
        source.skinIndex !== undefined &&
        source.joints &&
        source.weights &&
        skins[source.skinIndex]
      ) {
        const skin = skins[source.skinIndex];
        const sourceJoints = source.joints;
        const sourceWeights = source.weights;
        const jointMatrices = skinJointMatrixCaches[source.skinIndex] ?? [];
        for (let jointSlot = 0; jointSlot < skin.joints.length; jointSlot++) {
          const jointNode = skin.joints[jointSlot]!;
          const jointWorld = worldMatrices[jointNode];
          const inverseBind = skin.inverseBindMatrices[jointSlot];
          const out = jointMatrices[jointSlot] ?? (jointMatrices[jointSlot] = new Array(16) as Mat4);
          jointMatrices[jointSlot] = jointWorld && inverseBind
            ? mulMat4Into(out, jointWorld, inverseBind)
            : undefined;
        }
        const skinVertex = (i: number): void => {
          const bindPosition = source.positions[i];
          let blendedX = 0;
          let blendedY = 0;
          let blendedZ = 0;
          let weightSum = 0;
          const joints = sourceJoints[i] ?? [];
          const weights = sourceWeights[i] ?? [];
          for (let j = 0; j < 4; j++) {
            const weight = weights[j] ?? 0;
            if (weight <= 0) continue;
            const jointSlot = Math.round(joints[j] ?? 0);
            const jointMatrix = jointMatrices[jointSlot];
            if (!jointMatrix) continue;
            const x =
              jointMatrix[0] * bindPosition[0] +
              jointMatrix[4] * bindPosition[1] +
              jointMatrix[8] * bindPosition[2] +
              jointMatrix[12];
            const y =
              jointMatrix[1] * bindPosition[0] +
              jointMatrix[5] * bindPosition[1] +
              jointMatrix[9] * bindPosition[2] +
              jointMatrix[13];
            const z =
              jointMatrix[2] * bindPosition[0] +
              jointMatrix[6] * bindPosition[1] +
              jointMatrix[10] * bindPosition[2] +
              jointMatrix[14];
            blendedX += x * weight;
            blendedY += y * weight;
            blendedZ += z * weight;
            weightSum += weight;
          }
          if (weightSum > 0) {
            const invWeight = 1 / weightSum;
            writeWorldPosition(i, blendedX * invWeight, blendedY * invWeight, blendedZ * invWeight);
          } else {
            writeWorldPosition(
              i,
              source.meshBindWorld[0] * bindPosition[0] +
                source.meshBindWorld[4] * bindPosition[1] +
                source.meshBindWorld[8] * bindPosition[2] +
                source.meshBindWorld[12],
              source.meshBindWorld[1] * bindPosition[0] +
                source.meshBindWorld[5] * bindPosition[1] +
                source.meshBindWorld[9] * bindPosition[2] +
                source.meshBindWorld[13],
              source.meshBindWorld[2] * bindPosition[0] +
                source.meshBindWorld[6] * bindPosition[1] +
                source.meshBindWorld[10] * bindPosition[2] +
                source.meshBindWorld[14],
            );
          }
        };
        if (activeVertices) {
          for (const vertexIndex of activeVertices) skinVertex(vertexIndex);
        } else {
          for (let i = 0; i < source.positions.length; i++) skinVertex(i);
        }
      } else {
        const meshWorld = source.meshNode !== null
          ? (worldMatrices[source.meshNode] ?? source.meshBindWorld)
          : source.meshBindWorld;
        const transformVertex = (i: number): void => {
          const sourcePosition = source.positions[i];
          writeWorldPosition(
            i,
            meshWorld[0] * sourcePosition[0] +
              meshWorld[4] * sourcePosition[1] +
              meshWorld[8] * sourcePosition[2] +
              meshWorld[12],
            meshWorld[1] * sourcePosition[0] +
              meshWorld[5] * sourcePosition[1] +
              meshWorld[9] * sourcePosition[2] +
              meshWorld[13],
            meshWorld[2] * sourcePosition[0] +
              meshWorld[6] * sourcePosition[1] +
              meshWorld[10] * sourcePosition[2] +
              meshWorld[14],
          );
        };
        if (activeVertices) {
          for (const vertexIndex of activeVertices) transformVertex(vertexIndex);
        } else {
          for (let i = 0; i < source.positions.length; i++) transformVertex(i);
        }
      }
      return worldPositions;
    };

    const sample = (clipRef: number | string, timeSecondsIn: number): Polygon[] => {
      const worldMatrices = sampleWorldMatrices(clipRef, timeSecondsIn);
      if (!worldMatrices) return [];
      const polygons: Polygon[] = [];

      for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex++) {
        const source = sources[sourceIndex]!;
        const sourceMask = sourceMaskOverrides?.[sourceIndex];
        const triangleMask = sourceMask?.triangleMask ?? source.triangleMask;
        const worldPositions = computeSourceWorldPositions(
          sourceIndex,
          source,
          sourceMask,
          worldMatrices,
        );

        let triangleOrdinal = 0;
        for (let i = 0; i + 2 < source.indices.length; i += 3, triangleOrdinal++) {
          if (!triangleMask[triangleOrdinal]) continue;
          const i0 = source.indices[i];
          const i1 = source.indices[i + 1];
          const i2 = source.indices[i + 2];
          const v0 = worldPositions[i0];
          const v1 = worldPositions[i1];
          const v2 = worldPositions[i2];
          if (!v0 || !v1 || !v2) continue;
          let triUvs: Vec2[] | undefined;
          if (source.uvs && source.texture) {
            const u0 = source.uvs[i0], u1 = source.uvs[i1], u2 = source.uvs[i2];
            if (u0 && u1 && u2) triUvs = [u0, u1, u2];
          }
          const polygon = polygonFromWorldTri(
            v0,
            v1,
            v2,
            source.color,
            source.texture,
            source.textureWrap,
            source.textureAlphaMode,
            source.doubleSided,
            triUvs,
          );
          if (polygon) polygons.push(polygon);
        }
      }
      return polygons;
    };

    const sampleTriangleFrame = (
      clipRef: number | string,
      timeSecondsIn: number,
    ): PolyAnimationTriangleFrame | null => {
      const worldMatrices = sampleWorldMatrices(clipRef, timeSecondsIn);
      if (!worldMatrices) return null;
      if (triangleFrameVertices.length < activeTriangleCapacity * 9) {
        triangleFrameVertices = new Float64Array(activeTriangleCapacity * 9);
        triangleFrame.vertices = triangleFrameVertices;
      }
      if (triangleFrameColors.length < activeTriangleCapacity) {
        triangleFrameColors = new Array(activeTriangleCapacity);
        triangleFrame.colors = triangleFrameColors;
      }
      if (triangleFrameTextureFlags.length < activeTriangleCapacity) {
        triangleFrameTextureFlags = new Array(activeTriangleCapacity).fill(false);
        triangleFrame.textureFlags = triangleFrameTextureFlags;
      }
      let polygonCount = 0;
      let writeOffset = 0;
      let hasTexture = false;

      for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex++) {
        const source = sources[sourceIndex]!;
        const sourceMask = sourceMaskOverrides?.[sourceIndex];
        const triangleMask = sourceMask?.triangleMask ?? source.triangleMask;
        const worldPositions = computeSourceWorldPositions(
          sourceIndex,
          source,
          sourceMask,
          worldMatrices,
        );

        let triangleOrdinal = 0;
        for (let i = 0; i + 2 < source.indices.length; i += 3, triangleOrdinal++) {
          if (!triangleMask[triangleOrdinal]) continue;
          const i0 = source.indices[i]!;
          const i1 = source.indices[i + 1]!;
          const i2 = source.indices[i + 2]!;
          const v0 = worldPositions[i0];
          const v1 = worldPositions[i1];
          const v2 = worldPositions[i2];
          if (!v0 || !v1 || !v2) continue;
          projectFrameVertex(v0, triangleFrameVertices, writeOffset);
          projectFrameVertex(v1, triangleFrameVertices, writeOffset + 3);
          projectFrameVertex(v2, triangleFrameVertices, writeOffset + 6);
          triangleFrameColors[polygonCount] = source.color;
          const textured = !!source.texture;
          triangleFrameTextureFlags[polygonCount] = textured;
          if (textured) hasTexture = true;
          polygonCount++;
          writeOffset += 9;
        }
      }

      triangleFrame.polygonCount = polygonCount;
      triangleFrame.solidTriangles = !hasTexture;
      return triangleFrame;
    };

    const controller: GltfAnimationController = { clips, sample };
    controller[POLY_ANIMATION_TRIANGLE_FRAME_SOURCE] = sampleTriangleFrame;
    controller[GLTF_ANIMATION_RUNTIME_INFO] = {
      withPolygonFilter(indices) {
        const masks = sourceMasksFromPolygonFilter(indices);
        return masks ? createController(masks) : undefined;
      },
    };
    return controller;
  };

  return createController();
}

function seedTimesForClip(clip: RuntimeAnimationClip): number[] {
  const times = new Set<number>();
  const duration = clip.info.duration;
  for (const channel of clip.channels) {
    for (const time of channel.sampler.input) {
      if (!Number.isFinite(time) || time <= 0) continue;
      if (duration > 0 && time >= duration) continue;
      times.add(time);
    }
  }
  if (duration > 0) {
    times.add(duration * 0.25);
    times.add(duration * 0.5);
    times.add(duration * 0.75);
  }
  return Array.from(times).sort((a, b) => a - b).slice(0, 128);
}

function animatedRawTriFrame(
  tri: RawTri,
  worldMatrices: Mat4[],
): { v0: Vec3; v1: Vec3; v2: Vec3 } | undefined {
  const source = tri.source;
  if (!source || tri.sourceTriangleIndex === undefined || source.skinIndex !== undefined) return undefined;
  const offset = tri.sourceTriangleIndex * 3;
  const i0 = source.indices[offset];
  const i1 = source.indices[offset + 1];
  const i2 = source.indices[offset + 2];
  const p0 = i0 !== undefined ? source.positions[i0] : undefined;
  const p1 = i1 !== undefined ? source.positions[i1] : undefined;
  const p2 = i2 !== undefined ? source.positions[i2] : undefined;
  if (!p0 || !p1 || !p2) return undefined;
  const meshWorld = source.meshNode !== null
    ? (worldMatrices[source.meshNode] ?? source.meshBindWorld)
    : source.meshBindWorld;
  return {
    v0: transformPoint(meshWorld, p0),
    v1: transformPoint(meshWorld, p1),
    v2: transformPoint(meshWorld, p2),
  };
}

function sameWorldVertex(a: Vec3, b: Vec3): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

function isDegenerateRawTriFrame(frame: { v0: Vec3; v1: Vec3; v2: Vec3 }): boolean {
  return (
    sameWorldVertex(frame.v0, frame.v1) ||
    sameWorldVertex(frame.v0, frame.v2) ||
    sameWorldVertex(frame.v1, frame.v2)
  );
}

export function seedCollapsedRawTrisFromAnimation(
  doc: GltfDoc,
  buffers: Uint8Array[],
  rawTris: RawTri[],
): void {
  if (
    rawTris.length === 0 ||
    (doc.animations?.length ?? 0) === 0 ||
    rawTris.some((tri) => !isDegenerateRawTriFrame(tri))
  ) {
    return;
  }
  const runtimeClips = buildRuntimeAnimationClips(doc, buffers);
  if (runtimeClips.length === 0) return;
  const basePoses = (doc.nodes ?? []).map((node) => poseFromNode(node));
  const seededFrames: Array<{ v0: Vec3; v1: Vec3; v2: Vec3 } | undefined> =
    new Array(rawTris.length);

  for (const clip of runtimeClips) {
    for (const time of seedTimesForClip(clip)) {
      const worldMatrices = sampleRuntimeClipWorldMatrices(doc, basePoses, clip, time);
      for (let i = 0; i < rawTris.length; i++) {
        if (seededFrames[i]) continue;
        const frame = animatedRawTriFrame(rawTris[i]!, worldMatrices);
        if (frame && !isDegenerateRawTriFrame(frame)) seededFrames[i] = frame;
      }
    }
  }

  if (!seededFrames.some(Boolean)) return;
  for (let i = 0; i < rawTris.length; i++) {
    const frame = seededFrames[i];
    if (!frame) continue;
    rawTris[i]!.v0 = frame.v0;
    rawTris[i]!.v1 = frame.v1;
    rawTris[i]!.v2 = frame.v2;
  }
}
