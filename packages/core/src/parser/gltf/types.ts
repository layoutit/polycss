import type {
  PolyTextureAlphaMode,
  PolyTextureWrap,
  Vec2,
  Vec3,
} from "../../types";
import type { ParseAnimationClip } from "../types";

export interface GltfParseOptions {
  /** Largest mesh extent (units). Mesh is uniformly scaled to fit. Default 60. */
  targetSize?: number;
  /** Color used when a primitive has no material or no baseColorFactor. */
  defaultColor?: string;
  /**
   * Override map: glTF material name → CSS color string. Falls back to the
   * material's `pbrMetallicRoughness.baseColorFactor` if not in this map.
   */
  materialColors?: Record<string, string>;
  /**
   * Override map: glTF material name → texture image URL. Takes priority over
   * `pbrMetallicRoughness.baseColorTexture`; useful for GLB/GLTF exports that
   * preserved UVs but dropped external image references.
   */
  materialTextures?: Record<string, string>;
  /**
   * Which axis is "up" in the source mesh.
   *  - "y" (default, glTF spec): cyclic permutation (x,y,z) → (z,x,y) so
   *    +Y ends up on PolyCSS's +Z (elevation).
   *  - "z" (Blender-style, FBX2glTF often emits this): identity, no swap.
   * Pick "z" if the model lands on its side / lies down instead of
   * standing.
   */
  upAxis?: "y" | "z";
  /**
   * Where to place the mesh-local origin relative to the parsed geometry.
   *
   * - `"min"` (default): bbox-min sits at local (0,0,0); geometry lives in
   *   the +X+Y+Z quadrant. This is PolyCSS's historical behavior.
   * - `true` (or `"center"`): bbox-center sits at local (0,0,0); geometry
   *   is centered around the origin. Pair with `scene.add(parse, {position,
   *   rotation:[...]})` to get three.js-style rotate-in-place around the
   *   centroid.
   */
  center?: boolean | "min" | "center";
  /**
   * For .gltf (non-binary) — resolve a glTF buffer URI to its bytes. The
   * built-in parser handles GLB binary chunks natively; .gltf files with
   * external .bin files need this.
   */
  resolveBuffer?: (uri: string) => Promise<Uint8Array> | Uint8Array;
  /**
   * Base URL the source file lives at. Used to resolve external image URIs
   * (`doc.images[i].uri = "Textures/foo.png"`) against the GLB/glTF's
   * location. Without this, relative URIs would resolve against the page,
   * which 404s. Pass the same URL you fetched the file from.
  */
  baseUrl?: string;
}

export const GLB_MAGIC = 0x46546c67; // "glTF" little-endian
export const CHUNK_JSON = 0x4e4f534a;
export const CHUNK_BIN = 0x004e4942;

export const COMPONENT_BYTES: Record<number, number> = {
  5120: 1, // BYTE
  5121: 1, // UNSIGNED_BYTE
  5122: 2, // SHORT
  5123: 2, // UNSIGNED_SHORT
  5125: 4, // UNSIGNED_INT
  5126: 4, // FLOAT
};

export const TYPE_COUNT: Record<string, number> = {
  SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16,
};

export const PRIMITIVE_MODE_NAMES: Record<number, string> = {
  0: "POINTS",
  1: "LINES",
  2: "LINE_LOOP",
  3: "LINE_STRIP",
  4: "TRIANGLES",
  5: "TRIANGLE_STRIP",
  6: "TRIANGLE_FAN",
};

export const MESHOPT_COMPRESSION_EXTENSIONS = [
  "EXT_meshopt_compression",
  "KHR_meshopt_compression",
] as const;

export interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  normalized?: boolean;
  sparse?: {
    count: number;
    indices: {
      bufferView: number;
      byteOffset?: number;
      componentType: number;
    };
    values: {
      bufferView: number;
      byteOffset?: number;
    };
  };
}
export interface GltfBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  extensions?: Record<string, unknown>;
}
export interface GltfBuffer {
  byteLength: number;
  uri?: string;
  extensions?: Record<string, unknown>;
}
export interface GltfTextureInfo {
  index: number; // index into doc.textures[]
  texCoord?: number;
}
export interface GltfMaterial {
  name?: string;
  doubleSided?: boolean;
  alphaMode?: string;
  pbrMetallicRoughness?: {
    baseColorFactor?: number[];
    baseColorTexture?: GltfTextureInfo;
  };
}
export interface GltfImage {
  uri?: string;
  bufferView?: number;
  mimeType?: string;
}
export interface GltfTexture {
  source?: number; // index into doc.images[]
  sampler?: number; // index into doc.samplers[]
}
export interface GltfSampler {
  wrapS?: number;
  wrapT?: number;
}
export interface GltfPrimitive {
  attributes: { POSITION: number;[k: string]: number };
  indices?: number;
  material?: number;
  extensions?: Record<string, unknown>;
  targets?: Array<{ POSITION?: number;[k: string]: number | undefined }>;
  /** glTF mode: 4 = TRIANGLES, 5 = TRIANGLE_STRIP, 6 = TRIANGLE_FAN. */
  mode?: number;
}
export interface GltfMesh {
  name?: string;
  primitives: GltfPrimitive[];
  weights?: number[];
}
export interface GltfNode {
  name?: string;
  mesh?: number;
  skin?: number;
  children?: number[];
  weights?: number[];
  /** TRS — PolyCSS reads either matrix or these three components. */
  matrix?: number[];
  translation?: number[];
  rotation?: number[]; // quaternion (x, y, z, w)
  scale?: number[];
}
export interface GltfSkin {
  joints: number[];
  inverseBindMatrices?: number;
  skeleton?: number;
  name?: string;
}
export interface GltfAnimationSampler {
  input: number;
  output: number;
  interpolation?: "LINEAR" | "STEP" | "CUBICSPLINE" | string;
}
export interface GltfAnimationChannel {
  sampler: number;
  target: {
    node?: number;
    path?: "translation" | "rotation" | "scale" | string;
  };
}
export interface GltfAnimation {
  name?: string;
  samplers?: GltfAnimationSampler[];
  channels?: GltfAnimationChannel[];
}
export interface GltfScene {
  nodes?: number[];
}
export interface GltfDoc {
  asset?: {
    version?: string;
    minVersion?: string;
  };
  extensionsRequired?: string[];
  extensionsUsed?: string[];
  scene?: number;
  scenes?: GltfScene[];
  nodes?: GltfNode[];
  meshes?: GltfMesh[];
  materials?: GltfMaterial[];
  accessors?: GltfAccessor[];
  bufferViews?: GltfBufferView[];
  buffers?: GltfBuffer[];
  images?: GltfImage[];
  textures?: GltfTexture[];
  samplers?: GltfSampler[];
  skins?: GltfSkin[];
  animations?: GltfAnimation[];
}

export type AccessorArray =
  | Float32Array
  | Uint16Array
  | Uint32Array
  | Uint8Array
  | Int8Array
  | Int16Array;

export interface GltfMaterialTextureInfo {
  url: string;
  wrap: PolyTextureWrap;
  alphaMode: PolyTextureAlphaMode;
  texCoord: number;
}

export type Mat4 = number[]; // length 16, column-major like glTF

export interface NodePose {
  translation: number[];
  rotation: number[];
  scale: number[];
  matrix?: Mat4;
}

export interface AnimatedPrimitiveSource {
  sourceIndex: number;
  meshNode: number | null;
  meshBindWorld: Mat4;
  skinIndex?: number;
  positions: Vec3[];
  indices: number[];
  triangleMask: boolean[];
  color: string;
  texture?: string;
  textureWrap?: PolyTextureWrap;
  textureAlphaMode?: PolyTextureAlphaMode;
  doubleSided?: boolean;
  uvs?: Vec2[];
  joints?: number[][];
  weights?: number[][];
}

export interface RuntimeAnimationSampler {
  input: number[];
  output: number[];
  componentCount: number;
  interpolation: string;
}

export interface RuntimeAnimationChannel {
  sampler: RuntimeAnimationSampler;
  targetNode: number;
  path: string;
}

export interface RuntimeAnimationClip {
  info: ParseAnimationClip;
  channels: RuntimeAnimationChannel[];
}

export interface AnimatedPolygonSourceRef {
  sourceIndex: number;
  triangleIndex: number;
}

export interface RuntimeSourceTriangleMask {
  triangleMask: readonly boolean[];
  activeVertices: readonly number[];
}

export interface RawTri {
  v0: Vec3;
  v1: Vec3;
  v2: Vec3;
  color: string;
  texture?: string;
  textureWrap?: PolyTextureWrap;
  textureAlphaMode?: PolyTextureAlphaMode;
  doubleSided?: boolean;
  uvs?: Vec2[];
  simplifySourceVertexKeys?: string[];
  source?: AnimatedPrimitiveSource;
  sourceIndex?: number;
  sourceTriangleIndex?: number;
}
