import type {
  PolyMorphAtlasSlice,
  PolyMorphMaterial,
  PolyMorphRenderFallback,
  PolyMorphRenderLeaf,
  PolyMorphRenderPlan,
  PolyMorphRenderStrategy,
  PolyMorphTopology,
} from "../types.js";
import {
  array,
  fail,
  id,
  indexInRange,
  integer,
  mat4,
  normalizedPath,
  number,
  record,
  string,
  uniqueIds,
  vec3,
} from "./primitives.js";

const STRATEGIES = new Set<PolyMorphRenderStrategy>([
  "atlas-slice",
  "direct-image",
  "solid-quad",
  "solid-triangle",
]);

export function validateTopology(value: unknown, path: string): PolyMorphTopology {
  const input = record(value, path, ["normals", "polygons", "vertices"]);
  const vertices = array(input.vertices, `${path}.vertices`).map((entry, index) =>
    vec3(entry, `${path}.vertices[${index}]`));
  const normals = array(input.normals, `${path}.normals`).map((entry, index) =>
    vec3(entry, `${path}.normals[${index}]`));
  if (vertices.length === 0) fail("missing-topology", `${path}.vertices`, "expected at least one vertex");
  if (normals.length === 0) fail("missing-topology", `${path}.normals`, "expected at least one normal");
  const polygons = array(input.polygons, `${path}.polygons`).map((entry, index) => {
    const itemPath = `${path}.polygons[${index}]`;
    const polygon = record(entry, itemPath, ["id", "normalIndices", "vertexIndices"]);
    const vertexIndices = array(polygon.vertexIndices, `${itemPath}.vertexIndices`).map((part, partIndex) =>
      indexInRange(part, `${itemPath}.vertexIndices[${partIndex}]`, vertices.length));
    const normalIndices = array(polygon.normalIndices, `${itemPath}.normalIndices`).map((part, partIndex) =>
      indexInRange(part, `${itemPath}.normalIndices[${partIndex}]`, normals.length));
    if (vertexIndices.length < 3) fail("invalid-polygon", itemPath, "expected at least three vertices");
    if (normalIndices.length !== vertexIndices.length) {
      fail("invalid-polygon", itemPath, "normal and vertex index counts must match");
    }
    if (new Set(vertexIndices).size !== vertexIndices.length) {
      fail("invalid-polygon", itemPath, "vertex indices must be unique");
    }
    return {
      id: id(polygon.id, `${itemPath}.id`),
      vertexIndices,
      normalIndices,
    };
  });
  if (polygons.length === 0) fail("missing-topology", `${path}.polygons`, "expected at least one polygon");
  uniqueIds(polygons.map((polygon) => polygon.id), `${path}.polygons`);
  return { vertices, normals, polygons };
}

export function validateMaterials(value: unknown, path: string): readonly PolyMorphMaterial[] {
  const materials = array(value, path).map((entry, materialIndex) => {
    const materialPath = `${path}[${materialIndex}]`;
    const material = record(entry, materialPath, ["color", "id"]);
    const colorParts = array(material.color, `${materialPath}.color`);
    if (colorParts.length !== 4) fail("invalid-color", `${materialPath}.color`, "expected four components");
    const color = colorParts.map((part, partIndex) => {
      const component = number(part, `${materialPath}.color[${partIndex}]`);
      if (component < 0 || component > 1) {
        fail("out-of-range", `${materialPath}.color[${partIndex}]`, "expected 0 <= component <= 1");
      }
      return component;
    }) as [number, number, number, number];
    return { id: id(material.id, `${materialPath}.id`), color };
  });
  if (materials.length === 0) fail("missing-materials", path, "expected at least one material");
  uniqueIds(materials.map((material) => material.id), path);
  return materials;
}

function validateAtlasSlice(
  value: unknown,
  path: string,
): PolyMorphAtlasSlice {
  const input = record(value, path, [
    "height",
    "pageHeight",
    "pageWidth",
    "resourcePath",
    "width",
    "x",
    "y",
  ]);
  const atlas = {
    resourcePath: normalizedPath(input.resourcePath, `${path}.resourcePath`),
    x: integer(input.x, `${path}.x`),
    y: integer(input.y, `${path}.y`),
    width: integer(input.width, `${path}.width`, 1),
    height: integer(input.height, `${path}.height`, 1),
    pageWidth: integer(input.pageWidth, `${path}.pageWidth`, 1),
    pageHeight: integer(input.pageHeight, `${path}.pageHeight`, 1),
  };
  if (atlas.x + atlas.width > atlas.pageWidth || atlas.y + atlas.height > atlas.pageHeight) {
    fail("out-of-range", path, "slice must fit inside its page");
  }
  return atlas;
}

function validateRenderFallback(
  value: unknown,
  path: string,
): PolyMorphRenderFallback {
  const input = record(value, path, [
    "atlas",
    "height",
    "matrixFromLeaf",
    "width",
  ]);
  const width = integer(input.width, `${path}.width`, 1);
  const height = integer(input.height, `${path}.height`, 1);
  const atlas = validateAtlasSlice(input.atlas, `${path}.atlas`);
  if (atlas.width !== width || atlas.height !== height) {
    fail(
      "invalid-size",
      path,
      "fallback dimensions must match its per-polygon atlas slice",
    );
  }
  return {
    width,
    height,
    matrixFromLeaf: mat4(input.matrixFromLeaf, `${path}.matrixFromLeaf`),
    atlas,
  };
}

function validateRenderLeaf(
  value: unknown,
  path: string,
  references: {
    readonly polygonIds: ReadonlySet<string>;
    readonly shapeIds: ReadonlySet<string>;
    readonly materialIds: ReadonlySet<string>;
  },
): PolyMorphRenderLeaf {
  const input = record(value, path, [
    "atlas",
    "fallback",
    "height",
    "id",
    "materialId",
    "matrix",
    "polygonId",
    "shapeId",
    "strategy",
    "width",
  ]);
  const strategy = string(input.strategy, `${path}.strategy`) as PolyMorphRenderStrategy;
  if (!STRATEGIES.has(strategy)) fail("invalid-strategy", `${path}.strategy`, "unknown render strategy");
  const polygonId = id(input.polygonId, `${path}.polygonId`);
  const shapeId = id(input.shapeId, `${path}.shapeId`);
  const materialId = id(input.materialId, `${path}.materialId`);
  if (!references.polygonIds.has(polygonId)) fail("unknown-reference", `${path}.polygonId`, polygonId);
  if (!references.shapeIds.has(shapeId)) fail("unknown-reference", `${path}.shapeId`, shapeId);
  if (!references.materialIds.has(materialId)) fail("unknown-reference", `${path}.materialId`, materialId);
  const width = number(input.width, `${path}.width`);
  const height = number(input.height, `${path}.height`);
  if (width <= 0 || height <= 0) fail("invalid-size", path, "leaf dimensions must be positive");
  const needsAtlas = strategy === "atlas-slice" || strategy === "direct-image";
  const atlas = input.atlas === null
    ? null
    : validateAtlasSlice(input.atlas, `${path}.atlas`);
  if (needsAtlas !== (atlas !== null)) {
    fail("invalid-strategy", `${path}.atlas`, needsAtlas
      ? "image strategies require an atlas/source slice"
      : "solid strategies cannot declare an atlas/source slice");
  }
  const fallback = input.fallback === null
    ? null
    : validateRenderFallback(input.fallback, `${path}.fallback`);
  if (fallback !== null && strategy !== "solid-triangle") {
    fail(
      "invalid-strategy",
      `${path}.fallback`,
      "only solid-triangle leaves may declare a prepared fallback",
    );
  }
  return {
    id: id(input.id, `${path}.id`),
    polygonId,
    shapeId,
    materialId,
    strategy,
    width,
    height,
    matrix: mat4(input.matrix, `${path}.matrix`),
    atlas,
    fallback,
  };
}

export function validateRenderPlan(
  value: unknown,
  path: string,
  references: {
    readonly topology: PolyMorphTopology;
    readonly materials: readonly PolyMorphMaterial[];
  },
): PolyMorphRenderPlan {
  const renderInput = record(value, path, [
    "leaves",
    "modelMatrix",
    "shapes",
  ]);
  const shapes = array(renderInput.shapes, `${path}.shapes`).map((entry, shapeIndex) => {
    const shapePath = `${path}.shapes[${shapeIndex}]`;
    const shape = record(entry, shapePath, ["id", "matrix"]);
    return {
      id: id(shape.id, `${shapePath}.id`),
      matrix: mat4(shape.matrix, `${shapePath}.matrix`),
    };
  });
  if (shapes.length === 0) fail("missing-shapes", `${path}.shapes`, "expected at least one shape");
  uniqueIds(shapes.map((shape) => shape.id), `${path}.shapes`);
  const polygonIds = new Set(references.topology.polygons.map((polygon) => polygon.id));
  const shapeIds = new Set(shapes.map((shape) => shape.id));
  const materialIds = new Set(references.materials.map((material) => material.id));
  const leaves = array(renderInput.leaves, `${path}.leaves`).map((entry, leafIndex) =>
    validateRenderLeaf(entry, `${path}.leaves[${leafIndex}]`, {
      polygonIds,
      shapeIds,
      materialIds,
    }));
  uniqueIds(leaves.map((leaf) => leaf.id), `${path}.leaves`);
  uniqueIds(leaves.map((leaf) => leaf.polygonId), `${path}.leaves[*].polygonId`);
  if (leaves.length !== references.topology.polygons.length) {
    fail("unstable-topology", `${path}.leaves`, "every polygon must bind exactly one retained leaf");
  }
  return {
    modelMatrix: mat4(renderInput.modelMatrix, `${path}.modelMatrix`),
    shapes,
    leaves,
  };
}
