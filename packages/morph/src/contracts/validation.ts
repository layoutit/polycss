import { POLY_MORPH_MODEL_SCHEMA, type PolyMorphModel } from "./types.js";
import { validateDeformation } from "./validation/deformation.js";
import {
  validateBudgetLimits,
  validateBudgets,
  validateCapabilities,
  validateIdentity,
  validateProfile,
  validateProvenance,
  validateRequiredCapabilities,
} from "./validation/metadata.js";
import {
  validateAnimations,
  validateControls,
  validatePlayback,
  validateSprings,
} from "./validation/motion.js";
import {
  assertExactRecord,
  fail,
  isPolyMorphId,
  isPolyMorphResourcePath,
  PolyMorphContractError,
  record,
} from "./validation/primitives.js";
import {
  validateMaterials,
  validateRenderPlan,
  validateTopology,
} from "./validation/render.js";

export {
  assertExactRecord,
  isPolyMorphId,
  isPolyMorphResourcePath,
  PolyMorphContractError,
};

export function validatePolyMorphModel(value: unknown): PolyMorphModel {
  const path = "$";
  const input = record(value, path, [
    "animations",
    "budgets",
    "capabilities",
    "controls",
    "deformation",
    "identity",
    "materials",
    "playback",
    "profile",
    "provenance",
    "render",
    "schema",
    "springs",
    "topology",
  ]);
  if (input.schema !== POLY_MORPH_MODEL_SCHEMA) {
    fail("invalid-schema", "$.schema", `expected ${POLY_MORPH_MODEL_SCHEMA}`);
  }
  const identity = validateIdentity(input.identity, "$.identity");
  const profile = validateProfile(input.profile, "$.profile");
  const capabilities = validateCapabilities(input.capabilities, "$.capabilities");
  const budgets = validateBudgets(input.budgets, "$.budgets");
  const topology = validateTopology(input.topology, "$.topology");
  const materials = validateMaterials(input.materials, "$.materials");
  const render = validateRenderPlan(input.render, "$.render", { topology, materials });
  const deformation = validateDeformation(input.deformation, "$.deformation", topology);
  if (
    (profile === "static-prepared" || profile === "prepared-playback")
      ? deformation.kind !== "none"
      : deformation.kind !== profile
  ) {
    fail("profile-mismatch", "$.deformation.kind", `does not match profile ${profile}`);
  }
  const targetIds = new Set(deformation.kind === "morph-regions"
    ? deformation.targets.map((target) => target.id)
    : []);
  const jointIds = new Set(deformation.kind === "joint-skin"
    ? deformation.joints.map((joint) => joint.id)
    : []);
  const controls = validateControls(input.controls, "$.controls", targetIds);
  const controlIds = new Set(controls.map((control) => control.id));
  const springs = validateSprings(input.springs, "$.springs", controlIds);
  const shapeIds = new Set(render.shapes.map((shape) => shape.id));
  const animations = validateAnimations(input.animations, "$.animations", {
    controlIds,
    jointIds,
    shapeIds,
    targetIds,
  });
  const playback = input.playback === null
    ? null
    : validatePlayback(
      input.playback,
      "$.playback",
      new Set(render.leaves.map((leaf) => leaf.id)),
      shapeIds,
    );
  if ((profile === "prepared-playback") !== (playback !== null)) {
    fail("profile-mismatch", "$.playback", "playback is required only by the prepared-playback profile");
  }
  const provenance = validateProvenance(input.provenance, "$.provenance");
  validateRequiredCapabilities(profile, capabilities, { controls, springs, animations }, "$.capabilities");
  validateBudgetLimits(budgets, {
    vertices: topology.vertices.length,
    polygons: topology.polygons.length,
    leaves: render.leaves.length,
    frames: playback?.frames.length ?? 0,
    joints: deformation.kind === "joint-skin" ? deformation.joints.length : 0,
  }, "$.budgets");
  return {
    schema: POLY_MORPH_MODEL_SCHEMA,
    identity,
    profile,
    capabilities,
    budgets,
    topology,
    materials,
    render,
    deformation,
    controls,
    springs,
    animations,
    playback,
    provenance,
  };
}
