/**
 * Minimal glTF 2.0 / GLB loader — extracts triangle meshes (positions +
 * indices + per-material color) into polycss polygons. Also exposes a
 * lightweight animation sampler for node TRS animation and simple skinned
 * meshes. Applies static POSITION morph target weights, but skips PBR extras
 * and morph animation: the goal is still to render polycss polygons, not be a
 * complete glTF runtime.
 *
 * Supports both .glb (binary container with magic "glTF") and .gltf (JSON
 * with separate .bin) — for .gltf the caller must supply the buffers via
 * the `resolveBuffer` callback.
 *
 * For each mesh primitive we:
 *   1. Read the POSITION accessor → Vec3[] of vertex positions.
 *   2. Read the indices accessor → triangle index array.
 *   3. Pick the material's pbrMetallicRoughness.baseColorFactor as a
 *      sRGB color, `materialColors[name]` overrides it when the material is named, and `defaultColor` (#888888) is the last resort.
 *   4. Emit one triangle Polygon per (i, i+1, i+2).
 *
 * After parsing, the mesh is uniformly scaled to fit `targetSize` units
 * and the y/z axes are cyclically permuted (so glTF's +Y-up becomes
 * PolyCSS's +Z-up without inverting handedness — a single y↔z swap would
 * flip every triangle's winding and break backface culling).
 */
import type { Polygon, Vec2, Vec3 } from "../types";
import { transformPointMat4 as transformPoint } from "../math/vec3";
import type { ParseResult } from "./types";
import {
  buildAnimationController,
  filterGltfAnimationController,
  seedCollapsedRawTrisFromAnimation,
} from "./gltf/animation";
import {
  decodeUtf8,
  isQuantizedPositionComponentType,
  parseGlbContainer,
  readAccessor,
  readAccessorTupleArray,
  resolveBuffers,
  validateGltfAsset,
} from "./gltf/binary";
import {
  buildMaterialTextureMap,
  colorFromMaterial,
  extractImageUrls,
  gltfAlphaMode,
  makeDispose,
} from "./gltf/materials";
import {
  IDENTITY4,
  isDegenerateProjectedTriangle,
  mulMat4,
  nodeLocalMatrix,
} from "./gltf/transforms";
import {
  GLB_MAGIC,
  MESHOPT_COMPRESSION_EXTENSIONS,
  PRIMITIVE_MODE_NAMES,
  type AccessorArray,
  type AnimatedPolygonSourceRef,
  type AnimatedPrimitiveSource,
  type GltfDoc,
  type GltfMesh,
  type GltfParseOptions,
  type GltfPrimitive,
  type Mat4,
  type RawTri,
} from "./gltf/types";

export type { GltfParseOptions } from "./gltf/types";
export { filterGltfAnimationController };

export function parseGltf(input: ArrayBuffer | Uint8Array, options?: GltfParseOptions): ParseResult {
  const targetSize = options?.targetSize ?? 60;
  const defaultColor = options?.defaultColor ?? "#888888";
  const materialOverrides = options?.materialColors ?? {};
  const materialTextureOverrides = options?.materialTextures ?? {};

  const buf: ArrayBuffer = input instanceof Uint8Array
    ? input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer
    : input;
  const sourceBytes = buf.byteLength;

  let doc: GltfDoc;
  let glbBin: Uint8Array | null = null;
  if (buf.byteLength >= 4 && new DataView(buf).getUint32(0, true) === GLB_MAGIC) {
    const parsed = parseGlbContainer(buf);
    doc = parsed.doc;
    glbBin = parsed.bin;
  } else {
    doc = JSON.parse(decodeUtf8(new Uint8Array(buf)));
  }
  validateGltfAsset(doc);
  const buffers = resolveBuffers(doc, glbBin, options?.resolveBuffer);

  const { urls: imageUrls, objectUrls } = extractImageUrls(doc, buffers, options?.baseUrl);
  const dispose = makeDispose(objectUrls);
  try {
    const matTexMap = buildMaterialTextureMap(doc, imageUrls);
    const warnings: string[] = [];
    const warningKeys = new Set<string>();
    const requiredExtensions = new Set(doc.extensionsRequired ?? []);
    const usesMeshQuantization =
      requiredExtensions.has("KHR_mesh_quantization") ||
      (doc.extensionsUsed ?? []).includes("KHR_mesh_quantization");

    function pushWarningOnce(key: string, warning: string): void {
      if (warningKeys.has(key)) return;
      warningKeys.add(key);
      warnings.push(warning);
    }

    function accessorUsesBufferViewExtension(accessorIdx: number | undefined, extensionName: string): boolean {
      if (accessorIdx === undefined) return false;
      const acc = doc.accessors?.[accessorIdx];
      if (!acc) return false;
      const bufferViewHasExtension = (bufferViewIdx: number): boolean =>
        doc.bufferViews?.[bufferViewIdx]?.extensions?.[extensionName] !== undefined;
      if (acc.bufferView !== undefined && bufferViewHasExtension(acc.bufferView)) return true;
      if (acc.sparse) {
        if (bufferViewHasExtension(acc.sparse.indices.bufferView)) return true;
        if (bufferViewHasExtension(acc.sparse.values.bufferView)) return true;
      }
      return false;
    }

    function primitiveUsesRequiredMeshopt(prim: GltfPrimitive): string | undefined {
      for (const extensionName of MESHOPT_COMPRESSION_EXTENSIONS) {
        if (!requiredExtensions.has(extensionName)) continue;
        if (prim.extensions?.[extensionName]) return extensionName;
        if (accessorUsesBufferViewExtension(prim.indices, extensionName)) return extensionName;
        if (Object.values(prim.attributes ?? {}).some((accessorIdx) =>
          accessorUsesBufferViewExtension(accessorIdx, extensionName)
        )) {
          return extensionName;
        }
      }
      return undefined;
    }

    function canUsePositionAccessor(accessorIdx: number, array: AccessorArray): boolean {
      if (array instanceof Float32Array) return true;
      const acc = doc.accessors?.[accessorIdx];
      return (
        usesMeshQuantization &&
        acc?.type === "VEC3" &&
        isQuantizedPositionComponentType(acc.componentType)
      );
    }

    function morphWeightsFor(mesh: GltfMesh, meshNode: number | null): number[] {
      const nodeWeights = meshNode !== null ? doc.nodes?.[meshNode]?.weights : undefined;
      return nodeWeights ?? mesh.weights ?? [];
    }

    function buildMorphPositionOffsets(
      mesh: GltfMesh,
      meshIdx: number,
      prim: GltfPrimitive,
      meshNode: number | null,
      vertCount: number,
    ): Vec3[] | undefined {
      const targets = prim.targets;
      if (!targets || targets.length === 0) return undefined;
      const weights = morphWeightsFor(mesh, meshNode);
      if (!weights.some((weight) => Number.isFinite(weight) && weight !== 0)) return undefined;

      const offsets: Vec3[] = Array.from({ length: vertCount }, () => [0, 0, 0]);
      let touched = false;
      for (let targetIndex = 0; targetIndex < targets.length; targetIndex++) {
        const weight = weights[targetIndex] ?? 0;
        if (!Number.isFinite(weight) || weight === 0) continue;
        const positionAccessor = targets[targetIndex]?.POSITION;
        if (positionAccessor === undefined) continue;
        const { array, count, componentCount } = readAccessor(doc, buffers, positionAccessor);
        if (count !== vertCount || componentCount < 3) {
          pushWarningOnce(
            `morph-position-count:${meshIdx}:${targetIndex}`,
            `Mesh ${mesh.name ?? meshIdx}: skipped morph target ${targetIndex} POSITION with mismatched count`,
          );
          continue;
        }
        if (!canUsePositionAccessor(positionAccessor, array)) {
          pushWarningOnce(
            `morph-position-type:${meshIdx}:${targetIndex}`,
            `Mesh ${mesh.name ?? meshIdx}: skipped morph target ${targetIndex} POSITION with unsupported accessor type`,
          );
          continue;
        }
        touched = true;
        for (let i = 0; i < vertCount; i++) {
          const base = i * componentCount;
          const offset = offsets[i]!;
          offset[0] += Number(array[base]) * weight;
          offset[1] += Number(array[base + 1]) * weight;
          offset[2] += Number(array[base + 2]) * weight;
        }
      }

      return touched ? offsets : undefined;
    }

    const rawTris: RawTri[] = [];
    const animatedSources: AnimatedPrimitiveSource[] = [];
    const animatedPolygonRefs: Array<AnimatedPolygonSourceRef | undefined> = [];
    const meshNames: string[] = (doc.meshes ?? []).map((m, i) => m.name ?? `mesh_${i}`);
    const materialNames: string[] = (doc.materials ?? []).map((m, i) => m.name ?? `material_${i}`);

    function triangulatePrimitiveIndices(indices: number[], mode: number): number[] {
      if (mode === 4) return indices;
      const out: number[] = [];
      if (mode === 5) {
        for (let i = 0; i + 2 < indices.length; i++) {
          out.push(indices[i], indices[i + 1 + (i % 2)], indices[i + 2 - (i % 2)]);
        }
      } else if (mode === 6) {
        for (let i = 0; i + 2 < indices.length; i++) {
          out.push(indices[i + 1], indices[i + 2], indices[0]);
        }
      }
      return out;
    }

    function makeDoubleSidedTriangleIndices(indices: number[]): number[] {
      const out: number[] = [];
      for (let i = 0; i + 2 < indices.length; i += 3) {
        const i0 = indices[i];
        const i1 = indices[i + 1];
        const i2 = indices[i + 2];
        out.push(i0, i1, i2, i0, i2, i1);
      }
      return out;
    }

    function emitMesh(meshIdx: number, world: Mat4, meshNode: number | null): void {
      const mesh = doc.meshes?.[meshIdx];
      if (!mesh) return;
      if (!Array.isArray(mesh.primitives)) {
        pushWarningOnce(
          `malformed-primitives:${meshIdx}`,
          `Mesh ${mesh.name ?? meshIdx}: skipped mesh with non-array primitives`,
        );
        return;
      }
      for (let primitiveIndex = 0; primitiveIndex < mesh.primitives.length; primitiveIndex += 1) {
        const prim = mesh.primitives[primitiveIndex];
        if (!prim) continue;
        const mode = prim.mode ?? 4;
        if (mode !== 4 && mode !== 5 && mode !== 6) {
          const modeName = PRIMITIVE_MODE_NAMES[mode] ?? `mode ${mode}`;
          pushWarningOnce(
            `unsupported-mode:${mode}`,
            `Skipped primitives with unsupported mode ${mode} (${modeName})`,
          );
          continue;
        }
        if (prim.extensions?.KHR_draco_mesh_compression && requiredExtensions.has("KHR_draco_mesh_compression")) {
          pushWarningOnce(
            "KHR_draco_mesh_compression",
            "Skipped primitives with unsupported required extension KHR_draco_mesh_compression",
          );
          continue;
        }
        const meshoptExtension = primitiveUsesRequiredMeshopt(prim);
        if (meshoptExtension) {
          pushWarningOnce(
            meshoptExtension,
            `Skipped primitives with unsupported required extension ${meshoptExtension}`,
          );
          continue;
        }
        if (prim.attributes.POSITION === undefined) {
          pushWarningOnce(
            `missing-position:${meshIdx}`,
            `Mesh ${mesh.name ?? meshIdx}: skipped primitive without POSITION attribute`,
          );
          continue;
        }

        const material = prim.material !== undefined ? doc.materials?.[prim.material] : undefined;
        const materialAlphaMode = gltfAlphaMode(material?.alphaMode);
        const matName = material?.name;
        const matOverride = matName ? materialOverrides[matName] : undefined;
        const color = matOverride ?? colorFromMaterial(
          material,
          defaultColor,
          materialAlphaMode,
        );
        const doubleSided = material?.doubleSided === true;
        const materialTextureInfo = prim.material !== undefined ? matTexMap.get(prim.material) : undefined;
        const texture = matName && materialTextureOverrides[matName]
          ? materialTextureOverrides[matName]
          : prim.material !== undefined
            ? materialTextureInfo?.url
            : undefined;
        const textureWrap = texture && prim.material !== undefined
          ? materialTextureInfo?.wrap
          : undefined;
        const textureAlphaMode = texture
          ? materialTextureInfo?.alphaMode ?? materialAlphaMode
          : undefined;
        const textureTexCoord = texture ? materialTextureInfo?.texCoord ?? 0 : 0;

        const positionAccessor = prim.attributes.POSITION;
        const {
          array: posArr,
          count: vertCount,
          componentCount: positionComponentCount,
        } = readAccessor(doc, buffers, positionAccessor);
        if (!canUsePositionAccessor(positionAccessor, posArr)) continue;
        const morphPositionOffsets = buildMorphPositionOffsets(mesh, meshIdx, prim, meshNode, vertCount);
        const localPositions: Vec3[] = [];
        const positions: Vec3[] = [];
        for (let i = 0; i < vertCount; i++) {
          const base = i * positionComponentCount;
          const morphOffset = morphPositionOffsets?.[i];
          const local: Vec3 = [
            Number(posArr[base]) + (morphOffset?.[0] ?? 0),
            Number(posArr[base + 1]) + (morphOffset?.[1] ?? 0),
            Number(posArr[base + 2]) + (morphOffset?.[2] ?? 0),
          ];
          localPositions.push(local);
          positions.push(transformPoint(world, local));
        }

        let uvs: Vec2[] | null = null;
        const uvAccIdx = prim.attributes[`TEXCOORD_${textureTexCoord}`];
        if (texture && uvAccIdx !== undefined) {
          const { array: uvArr, count: uvCount } = readAccessor(doc, buffers, uvAccIdx);
          uvs = [];
          let scale = 1;
          if (uvArr instanceof Uint8Array) scale = 1 / 255;
          else if (uvArr instanceof Uint16Array) scale = 1 / 65535;
          for (let i = 0; i < uvCount; i++) {
            const u = uvArr[i * 2] * scale;
            const v = uvArr[i * 2 + 1] * scale;
            uvs.push([u, 1 - v]);
          }
        }

        let indices: number[];
        if (prim.indices !== undefined) {
          const { array: idxArr, count: idxCount } = readAccessor(doc, buffers, prim.indices);
          indices = [];
          for (let i = 0; i < idxCount; i++) indices.push(Number(idxArr[i]));
        } else {
          indices = positions.map((_, i) => i);
        }
        indices = triangulatePrimitiveIndices(indices, mode);
        if (doubleSided) indices = makeDoubleSidedTriangleIndices(indices);

        let animatedSource: AnimatedPrimitiveSource | undefined;
        if ((doc.animations?.length ?? 0) > 0) {
          const joints = readAccessorTupleArray(doc, buffers, prim.attributes.JOINTS_0, 4, vertCount);
          const weights = readAccessorTupleArray(doc, buffers, prim.attributes.WEIGHTS_0, 4, vertCount);
          animatedSource = {
            sourceIndex: animatedSources.length,
            meshNode,
            meshBindWorld: world,
            skinIndex: meshNode !== null ? doc.nodes?.[meshNode]?.skin : undefined,
            positions: localPositions,
            indices,
            triangleMask: [],
            color,
            texture,
            textureWrap,
            textureAlphaMode,
            doubleSided,
            uvs: uvs ?? undefined,
            joints,
            weights,
          };
          animatedSources.push(animatedSource);
        }

        for (let i = 0; i + 2 < indices.length; i += 3) {
          const i0 = indices[i]!;
          const i1 = indices[i + 1]!;
          const i2 = indices[i + 2]!;
          const sourceTriangleIndex = animatedSource ? animatedSource.triangleMask.length : undefined;
          if (animatedSource) animatedSource.triangleMask.push(false);
          const v0 = positions[i0];
          const v1 = positions[i1];
          const v2 = positions[i2];
          if (!v0 || !v1 || !v2) continue;
          let triUvs: Vec2[] | undefined;
          if (uvs && texture) {
            const u0 = uvs[i0], u1 = uvs[i1], u2 = uvs[i2];
            if (u0 && u1 && u2) triUvs = [u0, u1, u2];
          }
          const keyPrefix = `${meshIdx}:${primitiveIndex}:${meshNode ?? "root"}`;
          rawTris.push({
            v0,
            v1,
            v2,
            color,
            texture,
            textureWrap,
            textureAlphaMode,
            doubleSided,
            uvs: triUvs,
            simplifySourceVertexKeys: [
              `${keyPrefix}:${i0}`,
              `${keyPrefix}:${i1}`,
              `${keyPrefix}:${i2}`,
            ],
            source: animatedSource,
            sourceIndex: animatedSource?.sourceIndex,
            sourceTriangleIndex,
          });
        }
      }
    }

    function walkNode(nodeIdx: number, parentWorld: Mat4, ancestors: Set<number>): void {
      if (ancestors.has(nodeIdx)) {
        pushWarningOnce(
          `recursive-node:${nodeIdx}`,
          `Skipped recursive node reference ${nodeIdx} in glTF scene graph`,
        );
        return;
      }
      const node = doc.nodes?.[nodeIdx];
      if (!node) return;
      const world = mulMat4(parentWorld, nodeLocalMatrix(node));
      if (typeof node.mesh === "number") emitMesh(node.mesh, world, nodeIdx);
      ancestors.add(nodeIdx);
      for (const child of node.children ?? []) walkNode(child, world, ancestors);
      ancestors.delete(nodeIdx);
    }

    const sceneIdx = doc.scene ?? 0;
    const sceneRoots = doc.scenes?.[sceneIdx]?.nodes;
    if (sceneRoots && sceneRoots.length > 0) {
      for (const r of sceneRoots) walkNode(r, IDENTITY4, new Set());
    } else {
      if ((doc.meshes?.length ?? 0) === 0) {
        pushWarningOnce("no-gltf-meshes", "No glTF meshes found");
      }
      for (let i = 0; i < (doc.meshes?.length ?? 0); i++) emitMesh(i, IDENTITY4, null);
    }
    seedCollapsedRawTrisFromAnimation(doc, buffers, rawTris);

    if (rawTris.length === 0) {
      return {
        polygons: [],
        objectUrls,
        dispose,
        warnings,
        metadata: {
          triangleCount: 0,
          meshes: meshNames,
          materials: materialNames,
          sourceBytes,
        },
      };
    }

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const t of rawTris) {
      for (const v of [t.v0, t.v1, t.v2]) {
        if (v[0] < minX) minX = v[0]; if (v[0] > maxX) maxX = v[0];
        if (v[1] < minY) minY = v[1]; if (v[1] > maxY) maxY = v[1];
        if (v[2] < minZ) minZ = v[2]; if (v[2] > maxZ) maxZ = v[2];
      }
    }
    const maxDim = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
    const scale = maxDim > 0 ? targetSize / maxDim : 1;

    // Offset to subtract from each source vertex. `center: "min"` (default)
    // → bbox-min sits at local (0,0,0); geometry in +X+Y+Z. `center: true`
    // → bbox-center at origin so wrapper rotation pivots at the centroid
    // (three.js-style rotate-in-place).
    const centerMode = options?.center;
    const useCenter = centerMode === true || centerMode === "center";
    const ox = useCenter ? (minX + maxX) * 0.5 : minX;
    const oy = useCenter ? (minY + maxY) * 0.5 : minY;
    const oz = useCenter ? (minZ + maxZ) * 0.5 : minZ;

    const round = (n: number) => Math.round(n * 1000) / 1000;
    const upAxis = options?.upAxis ?? "y";
    const project: (v: Vec3) => Vec3 = upAxis === "z"
      ? ([x, y, z]) => [
          round((x - ox) * scale),
          round((y - oy) * scale),
          round((z - oz) * scale),
        ]
      : ([x, y, z]) => [
          round((z - oz) * scale),
          round((x - ox) * scale),
          round((y - oy) * scale),
        ];
    const projectFrameVertex = upAxis === "z"
      ? (v: Vec3, out: Float64Array, offset: number): void => {
          out[offset] = round((v[0] - ox) * scale);
          out[offset + 1] = round((v[1] - oy) * scale);
          out[offset + 2] = round((v[2] - oz) * scale);
        }
      : (v: Vec3, out: Float64Array, offset: number): void => {
          out[offset] = round((v[2] - oz) * scale);
          out[offset + 1] = round((v[0] - ox) * scale);
          out[offset + 2] = round((v[1] - oy) * scale);
        };
    const polygons: Polygon[] = [];
    let projectedDegenerateCount = 0;
    for (const t of rawTris) {
      const v0 = project(t.v0);
      const v1 = project(t.v1);
      const v2 = project(t.v2);
      const degenerate = isDegenerateProjectedTriangle(v0, v1, v2);
      if (t.source && t.sourceTriangleIndex !== undefined) {
        t.source.triangleMask[t.sourceTriangleIndex] = !degenerate;
      }
      if (degenerate) {
        projectedDegenerateCount++;
        continue;
      }
      const p: Polygon = {
        vertices: [v0, v1, v2],
        color: t.color,
      };
      if (t.texture) p.texture = t.texture;
      if (t.texture && t.textureWrap) p.textureWrap = t.textureWrap;
      if (t.texture && t.textureAlphaMode) p.textureAlphaMode = t.textureAlphaMode;
      if (t.doubleSided) p.doubleSided = true;
      if (t.uvs) p.uvs = t.uvs;
      if (t.simplifySourceVertexKeys) p.simplifySourceVertexKeys = t.simplifySourceVertexKeys;
      polygons.push(p);
      animatedPolygonRefs.push(
        t.sourceIndex !== undefined && t.sourceTriangleIndex !== undefined
          ? { sourceIndex: t.sourceIndex, triangleIndex: t.sourceTriangleIndex }
          : undefined,
      );
    }
    if (polygons.length === 0 && projectedDegenerateCount > 0) {
      pushWarningOnce(
        "all-projected-triangles-degenerate",
        "No non-degenerate glTF triangles remained after normalization",
      );
    }
    const animation = buildAnimationController(
      doc,
      buffers,
      animatedSources,
      animatedPolygonRefs,
      project,
      projectFrameVertex,
    );

    return {
      polygons,
      animation,
      objectUrls,
      dispose,
      warnings,
      metadata: {
        triangleCount: polygons.length,
        meshes: meshNames,
        materials: materialNames,
        animations: animation?.clips,
        sourceBytes,
      },
    };
  } catch (err) {
    dispose();
    throw err;
  }
}
