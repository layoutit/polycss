import type {
  PolyMorphBudgets,
  PolyMorphCapability,
  PolyMorphModelIdentity,
  PolyMorphProfile,
  PolyMorphProvenance,
  PolyMorphProvenanceSource,
} from "../types.js";
import { array, fail, id, integer, record, string, uniqueIds } from "./primitives.js";

const REVISION = /^\d+\.\d+\.\d+$/;
const SHA256 = /^[a-f0-9]{64}$/;

const PROFILES = new Set<PolyMorphProfile>([
  "joint-skin",
  "morph-regions",
  "prepared-playback",
  "static-prepared",
]);

const CAPABILITIES = new Set<PolyMorphCapability>([
  "animation",
  "joint-skinning",
  "morph-targets",
  "prepared-playback",
  "retained-render",
  "semantic-controls",
  "sparse-updates",
  "springs",
]);

export function validateIdentity(value: unknown, path: string): PolyMorphModelIdentity {
  const identityInput = record(value, path, ["id", "name", "revision"]);
  const identity = {
    id: id(identityInput.id, `${path}.id`),
    name: string(identityInput.name, `${path}.name`),
    revision: string(identityInput.revision, `${path}.revision`),
  };
  if (!REVISION.test(identity.revision)) {
    fail("invalid-revision", `${path}.revision`, "expected x.y.z");
  }
  return identity;
}

export function validateProfile(value: unknown, path: string): PolyMorphProfile {
  const profile = string(value, path) as PolyMorphProfile;
  if (!PROFILES.has(profile)) fail("invalid-profile", path, profile);
  return profile;
}

export function validateCapabilities(value: unknown, path: string): readonly PolyMorphCapability[] {
  const capabilities = array(value, path).map((entry, index) => {
    const capability = string(entry, `${path}[${index}]`) as PolyMorphCapability;
    if (!CAPABILITIES.has(capability)) {
      fail("invalid-capability", `${path}[${index}]`, capability);
    }
    return capability;
  });
  uniqueIds(capabilities, path);
  if (capabilities.some((capability, index) => index > 0 && capability <= capabilities[index - 1]!)) {
    fail("non-canonical-order", path, "capabilities must be sorted");
  }
  return capabilities;
}

export function validateBudgets(value: unknown, path: string): PolyMorphBudgets {
  const budgetInput = record(value, path, [
    "maxBytes",
    "maxFrames",
    "maxJoints",
    "maxLeaves",
    "maxPolygons",
    "maxResources",
    "maxVertices",
  ]);
  return {
    maxVertices: integer(budgetInput.maxVertices, `${path}.maxVertices`),
    maxPolygons: integer(budgetInput.maxPolygons, `${path}.maxPolygons`),
    maxLeaves: integer(budgetInput.maxLeaves, `${path}.maxLeaves`),
    maxFrames: integer(budgetInput.maxFrames, `${path}.maxFrames`),
    maxJoints: integer(budgetInput.maxJoints, `${path}.maxJoints`),
    maxResources: integer(budgetInput.maxResources, `${path}.maxResources`),
    maxBytes: integer(budgetInput.maxBytes, `${path}.maxBytes`),
  };
}

export function validateProvenance(value: unknown, path: string): PolyMorphProvenance {
  const provenanceInput = record(value, path, [
    "generator",
    "generatorVersion",
    "sources",
  ]);
  const sources = array(provenanceInput.sources, `${path}.sources`).map((entry, sourceIndex) => {
    const sourcePath = `${path}.sources[${sourceIndex}]`;
    const source = record(entry, sourcePath, ["id", "kind", "license", "sha256", "uri"]);
    const kind = string(source.kind, `${sourcePath}.kind`) as PolyMorphProvenanceSource["kind"];
    if (kind !== "authored" && kind !== "generated" && kind !== "open-data") {
      fail("invalid-source-kind", `${sourcePath}.kind`, kind);
    }
    const uri = string(source.uri, `${sourcePath}.uri`);
    if (uri.startsWith("/") || uri.startsWith("file:") || uri.includes("\\")) {
      fail("invalid-source-uri", `${sourcePath}.uri`, "local filesystem paths are forbidden");
    }
    const sha256 = source.sha256 === null ? null : string(source.sha256, `${sourcePath}.sha256`);
    if (sha256 !== null && !SHA256.test(sha256)) {
      fail("invalid-hash", `${sourcePath}.sha256`, "expected lowercase SHA-256");
    }
    return {
      id: id(source.id, `${sourcePath}.id`),
      kind,
      uri,
      sha256,
      license: string(source.license, `${sourcePath}.license`),
    };
  });
  if (sources.length === 0) fail("missing-provenance", `${path}.sources`, "expected at least one source");
  uniqueIds(sources.map((source) => source.id), `${path}.sources`);
  const provenance = {
    generator: id(provenanceInput.generator, `${path}.generator`),
    generatorVersion: string(provenanceInput.generatorVersion, `${path}.generatorVersion`),
    sources,
  };
  if (!REVISION.test(provenance.generatorVersion)) {
    fail("invalid-revision", `${path}.generatorVersion`, "expected x.y.z");
  }
  return provenance;
}

function requiredCapabilities(
  profile: PolyMorphProfile,
  model: {
    readonly controls: readonly unknown[];
    readonly springs: readonly unknown[];
    readonly animations: readonly unknown[];
  },
): readonly PolyMorphCapability[] {
  const required: PolyMorphCapability[] = ["retained-render"];
  if (profile === "morph-regions") required.push("morph-targets", "sparse-updates");
  if (profile === "joint-skin") required.push("joint-skinning", "sparse-updates");
  if (profile === "prepared-playback") required.push("prepared-playback", "sparse-updates");
  if (model.controls.length > 0) required.push("semantic-controls");
  if (model.springs.length > 0) required.push("springs");
  if (model.animations.length > 0) required.push("animation");
  return required;
}

export function validateRequiredCapabilities(
  profile: PolyMorphProfile,
  capabilities: readonly PolyMorphCapability[],
  model: {
    readonly controls: readonly unknown[];
    readonly springs: readonly unknown[];
    readonly animations: readonly unknown[];
  },
  path: string,
): void {
  const required = requiredCapabilities(profile, model);
  for (const capability of required) {
    if (!capabilities.includes(capability)) {
      fail("missing-capability", path, `profile requires ${capability}`);
    }
  }
}

export function validateBudgetLimits(
  budgets: PolyMorphBudgets,
  counts: {
    readonly vertices: number;
    readonly polygons: number;
    readonly leaves: number;
    readonly frames: number;
    readonly joints: number;
  },
  path: string,
): void {
  const actualBudgets = [
    ["maxVertices", counts.vertices, budgets.maxVertices],
    ["maxPolygons", counts.polygons, budgets.maxPolygons],
    ["maxLeaves", counts.leaves, budgets.maxLeaves],
    ["maxFrames", counts.frames, budgets.maxFrames],
    ["maxJoints", counts.joints, budgets.maxJoints],
  ] as const;
  for (const [key, actual, maximum] of actualBudgets) {
    if (actual > maximum) fail("budget-exceeded", `${path}.${key}`, `${actual} exceeds ${maximum}`);
  }
}
