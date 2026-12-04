import {
  CHUNK_BIN,
  CHUNK_JSON,
  COMPONENT_BYTES,
  GLB_MAGIC,
  MESHOPT_COMPRESSION_EXTENSIONS,
  TYPE_COUNT,
  type AccessorArray,
  type GltfAccessor,
  type GltfBufferView,
  type GltfDoc,
} from "./types";

export function isQuantizedPositionComponentType(componentType: number): boolean {
  return (
    componentType === 5120 ||
    componentType === 5121 ||
    componentType === 5122 ||
    componentType === 5123
  );
}

export function decodeUtf8(bytes: Uint8Array): string {
  const Decoder = (globalThis as unknown as { TextDecoder: new () => { decode: (a: Uint8Array) => string } }).TextDecoder;
  return new Decoder().decode(bytes);
}

/**
 * Decode a base64-encoded `data:` URI to bytes. glTF JSON files often embed
 * the buffer this way (`data:application/octet-stream;base64,...`).
 */
export function dataUriToBytes(uri: string): Uint8Array {
  const comma = uri.indexOf(",");
  if (comma < 0) throw new Error("parseGltf: malformed data: URI");
  const meta = uri.slice(5, comma); // strip "data:"
  const payload = uri.slice(comma + 1);
  if (!meta.includes(";base64")) {
    const text = decodeURIComponent(payload);
    const out = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
    return out;
  }
  const bin = (globalThis as unknown as { atob: (s: string) => string }).atob(payload);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function parseGlbContainer(buf: ArrayBuffer): { doc: GltfDoc; bin: Uint8Array | null } {
  const view = new DataView(buf);
  if (view.getUint32(0, true) !== GLB_MAGIC) throw new Error("parseGltf: not a GLB (bad magic)");
  const version = view.getUint32(4, true);
  if (version !== 2) throw new Error(`parseGltf: only glTF v2 supported (got v${version})`);

  let offset = 12;
  let doc: GltfDoc | null = null;
  let bin: Uint8Array | null = null;
  while (offset < buf.byteLength) {
    const len = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (type === CHUNK_JSON) {
      const bytes = new Uint8Array(buf, start, len);
      doc = JSON.parse(decodeUtf8(bytes));
    } else if (type === CHUNK_BIN) {
      bin = new Uint8Array(buf, start, len);
    }
    offset = start + len;
  }
  if (!doc) throw new Error("parseGltf: no JSON chunk in GLB");
  return { doc, bin };
}

function parseVersionString(value: string | undefined): [number, number] | null {
  if (!value) return null;
  const match = /^(\d+)\.(\d+)(?:\D.*)?$/.exec(value);
  if (!match) return null;
  return [Number(match[1]), Number(match[2])];
}

export function validateGltfAsset(doc: GltfDoc): void {
  const version = parseVersionString(doc.asset?.version);
  if (!version || version[0] !== 2) {
    throw new Error(`parseGltf: only glTF asset v2 supported (got ${doc.asset?.version ?? "missing"})`);
  }
  const minVersion = parseVersionString(doc.asset?.minVersion);
  if (doc.asset?.minVersion && (!minVersion || minVersion[0] > 2 || (minVersion[0] === 2 && minVersion[1] > 0))) {
    throw new Error(`parseGltf: glTF asset requires minVersion ${doc.asset.minVersion}`);
  }
}

export function resolveBuffers(
  doc: GltfDoc,
  glbBin: Uint8Array | null,
  resolveBuffer?: (uri: string) => Uint8Array | Promise<Uint8Array>,
): Uint8Array[] {
  const specs = doc.buffers ?? [];
  const requiredExtensions = new Set(doc.extensionsRequired ?? []);
  const canSkipMeshoptFallbackBuffers = MESHOPT_COMPRESSION_EXTENSIONS.some((extensionName) =>
    requiredExtensions.has(extensionName)
  );
  return specs.map((buffer, index) => {
    const uri = buffer.uri;
    if (uri) {
      if (uri.startsWith("data:")) return dataUriToBytes(uri);
      if (resolveBuffer) {
        const result = resolveBuffer(uri);
        if (result instanceof Uint8Array) return result;
        throw new Error("parseGltf: resolveBuffer returned a Promise; use parseGltf via async if your buffers are external");
      }
      throw new Error(`parseGltf: external buffer URI "${uri}" — provide options.resolveBuffer`);
    }
    if (index === 0 && glbBin) return glbBin;
    if (
      canSkipMeshoptFallbackBuffers &&
      MESHOPT_COMPRESSION_EXTENSIONS.some((extensionName) => buffer.extensions?.[extensionName])
    ) {
      return new Uint8Array(0);
    }
    throw new Error(`parseGltf: buffer[${index}] has no uri and no GLB BIN chunk`);
  });
}

export function resolveBufferView(
  doc: GltfDoc,
  buffers: Uint8Array[],
  bufferViewIdx: number,
): { buffer: Uint8Array; view: GltfBufferView } {
  const view = doc.bufferViews?.[bufferViewIdx];
  const buffer = view ? buffers[view.buffer] : undefined;
  if (!view || !buffer) throw new Error(`parseGltf: bad bufferView ${bufferViewIdx}`);
  const offset = view.byteOffset ?? 0;
  if (offset < 0 || view.byteLength < 0 || offset + view.byteLength > buffer.byteLength) {
    throw new Error(`parseGltf: bufferView ${bufferViewIdx} outside buffer ${view.buffer}`);
  }
  return { buffer, view };
}

function assertAccessorFits(acc: GltfAccessor, view: GltfBufferView, stride: number, packedBytes: number): void {
  if (acc.count <= 0) return;
  const relativeOffset = acc.byteOffset ?? 0;
  const byteEnd = relativeOffset + stride * (acc.count - 1) + packedBytes;
  if (relativeOffset < 0 || byteEnd > view.byteLength) {
    throw new Error("parseGltf: accessor does not fit bufferView");
  }
}

function resolveAccessorStride(view: GltfBufferView, packedBytes: number): number {
  return view.byteStride !== undefined && view.byteStride > 0 ? view.byteStride : packedBytes;
}

function typedArrayFromValues(componentType: number, values: number[], normalized: boolean | undefined): AccessorArray {
  if (normalized || componentType === 5126) return new Float32Array(values);
  switch (componentType) {
    case 5120: return new Int8Array(values);
    case 5121: return new Uint8Array(values);
    case 5122: return new Int16Array(values);
    case 5123: return new Uint16Array(values);
    case 5125: return new Uint32Array(values);
    default: throw new Error(`parseGltf: unhandled componentType ${componentType}`);
  }
}

export function readAccessor(doc: GltfDoc, buffers: Uint8Array[], accessorIdx: number): {
  array: AccessorArray;
  count: number;
  componentCount: number;
} {
  const acc = doc.accessors?.[accessorIdx];
  if (!acc) throw new Error(`parseGltf: bad accessor ${accessorIdx}`);
  const bytesPerComponent = COMPONENT_BYTES[acc.componentType];
  const componentCount = TYPE_COUNT[acc.type];
  if (!bytesPerComponent || !componentCount) {
    throw new Error(`parseGltf: unsupported accessor type ${acc.type}/${acc.componentType}`);
  }
  if (acc.sparse || acc.normalized || acc.bufferView === undefined) {
    const { values } = readAccessorComponents(doc, buffers, accessorIdx);
    return { array: typedArrayFromValues(acc.componentType, values, acc.normalized), count: acc.count, componentCount };
  }
  const { buffer: bin, view } = resolveBufferView(doc, buffers, acc.bufferView);
  const offset = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const elements = acc.count * componentCount;
  const packedBytes = bytesPerComponent * componentCount;
  const stride = resolveAccessorStride(view, packedBytes);
  assertAccessorFits(acc, view, stride, packedBytes);

  if (stride === packedBytes) {
    const slice = bin.buffer.slice(
      bin.byteOffset + offset,
      bin.byteOffset + offset + elements * bytesPerComponent,
    );
    let array: AccessorArray;
    switch (acc.componentType) {
      case 5120: array = new Int8Array(slice); break;
      case 5121: array = new Uint8Array(slice); break;
      case 5122: array = new Int16Array(slice); break;
      case 5123: array = new Uint16Array(slice); break;
      case 5125: array = new Uint32Array(slice); break;
      case 5126: array = new Float32Array(slice); break;
      default: throw new Error(`parseGltf: unhandled componentType ${acc.componentType}`);
    }
    return { array, count: acc.count, componentCount };
  }

  let array: AccessorArray;
  switch (acc.componentType) {
    case 5120: array = new Int8Array(elements); break;
    case 5121: array = new Uint8Array(elements); break;
    case 5122: array = new Int16Array(elements); break;
    case 5123: array = new Uint16Array(elements); break;
    case 5125: array = new Uint32Array(elements); break;
    case 5126: array = new Float32Array(elements); break;
    default: throw new Error(`parseGltf: unhandled componentType ${acc.componentType}`);
  }

  const data = new DataView(bin.buffer);
  const start = bin.byteOffset + offset;
  let write = 0;
  for (let i = 0; i < acc.count; i++) {
    const elementOffset = start + i * stride;
    for (let c = 0; c < componentCount; c++) {
      array[write++] = readRawComponent(
        data,
        elementOffset + c * bytesPerComponent,
        acc.componentType,
      );
    }
  }
  return { array, count: acc.count, componentCount };
}

function readRawComponent(data: DataView, offset: number, componentType: number): number {
  switch (componentType) {
    case 5120: return data.getInt8(offset);
    case 5121: return data.getUint8(offset);
    case 5122: return data.getInt16(offset, true);
    case 5123: return data.getUint16(offset, true);
    case 5125: return data.getUint32(offset, true);
    case 5126: return data.getFloat32(offset, true);
    default: throw new Error(`parseGltf: unhandled componentType ${componentType}`);
  }
}

function normalizeComponent(value: number, componentType: number): number {
  switch (componentType) {
    case 5120: return Math.max(value / 127, -1);
    case 5121: return value / 255;
    case 5122: return Math.max(value / 32767, -1);
    case 5123: return value / 65535;
    default: return value;
  }
}

export function readAccessorComponents(doc: GltfDoc, buffers: Uint8Array[], accessorIdx: number): {
  values: number[];
  count: number;
  componentCount: number;
} {
  const acc = doc.accessors?.[accessorIdx];
  if (!acc) throw new Error(`parseGltf: bad accessor ${accessorIdx}`);
  const bytesPerComponent = COMPONENT_BYTES[acc.componentType];
  const componentCount = TYPE_COUNT[acc.type];
  if (!bytesPerComponent || !componentCount) {
    throw new Error(`parseGltf: unsupported accessor type ${acc.type}/${acc.componentType}`);
  }
  const packedBytes = bytesPerComponent * componentCount;
  const values = new Array(acc.count * componentCount).fill(0);
  if (acc.bufferView !== undefined) {
    const { buffer, view } = resolveBufferView(doc, buffers, acc.bufferView);
    const start = buffer.byteOffset + (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const stride = resolveAccessorStride(view, packedBytes);
    assertAccessorFits(acc, view, stride, packedBytes);
    const data = new DataView(buffer.buffer);
    let write = 0;
    for (let i = 0; i < acc.count; i++) {
      const elementOffset = start + i * stride;
      for (let c = 0; c < componentCount; c++) {
        const raw = readRawComponent(data, elementOffset + c * bytesPerComponent, acc.componentType);
        values[write++] = acc.normalized ? normalizeComponent(raw, acc.componentType) : raw;
      }
    }
  }
  if (acc.sparse) {
    const sparse = acc.sparse;
    const sparseIndices = sparse.indices;
    const sparseIndexBytes = COMPONENT_BYTES[sparseIndices.componentType];
    if (
      sparseIndices.componentType !== 5121 &&
      sparseIndices.componentType !== 5123 &&
      sparseIndices.componentType !== 5125
    ) {
      throw new Error(`parseGltf: unhandled sparse index componentType ${sparseIndices.componentType}`);
    }
    const { buffer: indexBuffer, view: indexView } = resolveBufferView(doc, buffers, sparseIndices.bufferView);
    const indexStart = indexBuffer.byteOffset + (indexView.byteOffset ?? 0) + (sparseIndices.byteOffset ?? 0);
    const indexData = new DataView(indexBuffer.buffer);
    const { buffer: valueBuffer, view: valueView } = resolveBufferView(doc, buffers, sparse.values.bufferView);
    const valueStart = valueBuffer.byteOffset + (valueView.byteOffset ?? 0) + (sparse.values.byteOffset ?? 0);
    const valueData = new DataView(valueBuffer.buffer);
    for (let i = 0; i < sparse.count; i++) {
      const targetIndex = readRawComponent(indexData, indexStart + i * sparseIndexBytes, sparseIndices.componentType);
      for (let c = 0; c < componentCount; c++) {
        const raw = readRawComponent(valueData, valueStart + (i * componentCount + c) * bytesPerComponent, acc.componentType);
        values[targetIndex * componentCount + c] = acc.normalized ? normalizeComponent(raw, acc.componentType) : raw;
      }
    }
  }
  return { values, count: acc.count, componentCount };
}

export function readAccessorTupleArray(
  doc: GltfDoc,
  buffers: Uint8Array[],
  accessorIdx: number | undefined,
  expectedComponents: number,
  expectedCount: number,
): number[][] | undefined {
  if (accessorIdx === undefined) return undefined;
  const { values, count, componentCount } = readAccessorComponents(doc, buffers, accessorIdx);
  if (count !== expectedCount || componentCount < 1) return undefined;
  const out: number[][] = [];
  for (let i = 0; i < count; i++) {
    const tuple: number[] = [];
    for (let c = 0; c < expectedComponents; c++) {
      tuple.push(values[i * componentCount + c] ?? 0);
    }
    out.push(tuple);
  }
  return out;
}
