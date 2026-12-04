import type {
  PolyMorphDeformation,
  PolyMorphJoint,
  PolyMorphTopology,
} from "../types.js";
import {
  array,
  fail,
  id,
  indexInRange,
  mat4,
  number,
  record,
  string,
  uniqueIds,
  vec3,
} from "./primitives.js";

function validateJointHierarchy(joints: readonly PolyMorphJoint[], path: string): void {
  const byId = new Map(joints.map((joint) => [joint.id, joint]));
  const roots = joints.filter((joint) => joint.parentId === null);
  if (roots.length !== 1) fail("invalid-hierarchy", path, "expected exactly one root joint");
  for (const joint of joints) {
    if (joint.parentId !== null && !byId.has(joint.parentId)) {
      fail("unknown-reference", path, `joint ${joint.id} references ${joint.parentId}`);
    }
    const seen = new Set<string>();
    let ancestor: PolyMorphJoint | undefined = joint;
    while (ancestor) {
      if (seen.has(ancestor.id)) fail("invalid-hierarchy", path, `cycle at joint ${ancestor.id}`);
      seen.add(ancestor.id);
      ancestor = ancestor.parentId === null ? undefined : byId.get(ancestor.parentId);
    }
  }
}

export function validateDeformation(
  value: unknown,
  path: string,
  topology: PolyMorphTopology,
): PolyMorphDeformation {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("invalid-type", path, "expected a deformation object");
  }
  const kind = string((value as Record<string, unknown>).kind, `${path}.kind`);
  if (kind === "none") {
    record(value, path, ["kind"]);
    return { kind };
  }
  if (kind === "morph-regions") {
    const input = record(value, path, ["kind", "targets"]);
    const targets = array(input.targets, `${path}.targets`).map((entry, targetIndex) => {
      const targetPath = `${path}.targets[${targetIndex}]`;
      const target = record(entry, targetPath, ["deltas", "id"]);
      const deltas = array(target.deltas, `${targetPath}.deltas`).map((deltaEntry, deltaIndex) => {
        const deltaPath = `${targetPath}.deltas[${deltaIndex}]`;
        const delta = record(deltaEntry, deltaPath, ["normal", "position", "vertexIndex"]);
        const position = delta.position === null ? null : vec3(delta.position, `${deltaPath}.position`);
        const normal = delta.normal === null ? null : vec3(delta.normal, `${deltaPath}.normal`);
        if (position === null && normal === null) {
          fail("empty-delta", deltaPath, "expected a position or normal delta");
        }
        return {
          vertexIndex: indexInRange(delta.vertexIndex, `${deltaPath}.vertexIndex`, topology.vertices.length),
          position,
          normal,
        };
      });
      if (deltas.length === 0) fail("missing-deltas", `${targetPath}.deltas`, "expected at least one delta");
      const indices = deltas.map((delta) => String(delta.vertexIndex));
      uniqueIds(indices, `${targetPath}.deltas`);
      return { id: id(target.id, `${targetPath}.id`), deltas };
    });
    if (targets.length === 0) fail("missing-targets", `${path}.targets`, "expected at least one target");
    uniqueIds(targets.map((target) => target.id), `${path}.targets`);
    return { kind, targets };
  }
  if (kind === "joint-skin") {
    const input = record(value, path, ["joints", "kind", "vertices"]);
    const joints = array(input.joints, `${path}.joints`).map((entry, jointIndex) => {
      const jointPath = `${path}.joints[${jointIndex}]`;
      const joint = record(entry, jointPath, ["id", "inverseBindMatrix", "parentId", "restMatrix"]);
      return {
        id: id(joint.id, `${jointPath}.id`),
        parentId: joint.parentId === null ? null : id(joint.parentId, `${jointPath}.parentId`),
        restMatrix: mat4(joint.restMatrix, `${jointPath}.restMatrix`),
        inverseBindMatrix: mat4(joint.inverseBindMatrix, `${jointPath}.inverseBindMatrix`),
      };
    });
    if (joints.length === 0) fail("missing-joints", `${path}.joints`, "expected at least one joint");
    uniqueIds(joints.map((joint) => joint.id), `${path}.joints`);
    validateJointHierarchy(joints, `${path}.joints`);
    const jointIds = new Set(joints.map((joint) => joint.id));
    const vertices = array(input.vertices, `${path}.vertices`).map((entry, vertexIndex) => {
      const vertexPath = `${path}.vertices[${vertexIndex}]`;
      const vertex = record(entry, vertexPath, ["influences", "vertexIndex"]);
      const resolvedIndex = indexInRange(vertex.vertexIndex, `${vertexPath}.vertexIndex`, topology.vertices.length);
      const influences = array(vertex.influences, `${vertexPath}.influences`).map((entryInfluence, influenceIndex) => {
        const influencePath = `${vertexPath}.influences[${influenceIndex}]`;
        const influence = record(entryInfluence, influencePath, ["jointId", "weight"]);
        const jointId = id(influence.jointId, `${influencePath}.jointId`);
        if (!jointIds.has(jointId)) fail("unknown-reference", `${influencePath}.jointId`, jointId);
        const weight = number(influence.weight, `${influencePath}.weight`);
        if (weight <= 0 || weight > 1) fail("invalid-weight", `${influencePath}.weight`, "expected 0 < weight <= 1");
        return { jointId, weight };
      });
      if (influences.length === 0) fail("missing-influences", `${vertexPath}.influences`, "expected at least one influence");
      uniqueIds(influences.map((influence) => influence.jointId), `${vertexPath}.influences`);
      const total = influences.reduce((sum, influence) => sum + influence.weight, 0);
      if (Math.abs(total - 1) > 1e-6) fail("invalid-weight", `${vertexPath}.influences`, "weights must sum to 1");
      return { vertexIndex: resolvedIndex, influences };
    });
    if (vertices.length !== topology.vertices.length) {
      fail("missing-skin-vertex", `${path}.vertices`, "every topology vertex must have one skin record");
    }
    const skinIndices = vertices.map((vertex) => String(vertex.vertexIndex));
    uniqueIds(skinIndices, `${path}.vertices`);
    return { kind, joints, vertices };
  }
  fail("invalid-deformation", `${path}.kind`, `unknown deformation kind ${kind}`);
}
