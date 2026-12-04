import type {
  PolyMorphAnimationChannel,
  PolyMorphAnimationClip,
  PolyMorphAnimationTarget,
  PolyMorphControl,
  PolyMorphPlayback,
  PolyMorphSpring,
} from "../types.js";
import {
  array,
  boolean,
  fail,
  id,
  integer,
  mat4,
  number,
  record,
  string,
  uniqueIds,
  vec3,
} from "./primitives.js";

const ANIMATION_TARGETS = new Set<PolyMorphAnimationTarget>([
  "control-value",
  "joint-rotation",
  "joint-scale",
  "joint-translation",
  "morph-weight",
  "shape-matrix",
]);

export function validateControls(
  value: unknown,
  path: string,
  targetIds: ReadonlySet<string>,
): readonly PolyMorphControl[] {
  const controls = array(value, path).map((entry, controlIndex): PolyMorphControl => {
    const controlPath = `${path}[${controlIndex}]`;
    const control = record(entry, controlPath, [
      "anchor",
      "axis",
      "id",
      "initial",
      "maximum",
      "minimum",
      "radius",
      "targets",
    ]);
    const minimum = number(control.minimum, `${controlPath}.minimum`);
    const maximum = number(control.maximum, `${controlPath}.maximum`);
    const initial = number(control.initial, `${controlPath}.initial`);
    if (minimum > maximum || initial < minimum || initial > maximum) {
      fail("invalid-control-bounds", controlPath, "expected minimum <= initial <= maximum");
    }
    const anchor = vec3(control.anchor, `${controlPath}.anchor`);
    const axis = vec3(control.axis, `${controlPath}.axis`);
    const axisLength = Math.hypot(...axis);
    if (axisLength < 1e-9) fail("invalid-control-axis", `${controlPath}.axis`, "axis must be non-zero");
    const radius = number(control.radius, `${controlPath}.radius`);
    if (radius <= 0) fail("invalid-control-radius", `${controlPath}.radius`, "radius must be positive");
    const targets = array(control.targets, `${controlPath}.targets`).map((entryTarget, targetIndex) => {
      const targetPath = `${controlPath}.targets[${targetIndex}]`;
      const target = record(entryTarget, targetPath, ["scale", "targetId"]);
      const targetId = id(target.targetId, `${targetPath}.targetId`);
      if (!targetIds.has(targetId)) fail("unknown-reference", `${targetPath}.targetId`, targetId);
      return { targetId, scale: number(target.scale, `${targetPath}.scale`) };
    });
    uniqueIds(targets.map((target) => target.targetId), `${controlPath}.targets`);
    return {
      id: id(control.id, `${controlPath}.id`),
      anchor,
      axis,
      radius,
      minimum,
      maximum,
      initial,
      targets,
    };
  });
  uniqueIds(controls.map((control) => control.id), path);
  return controls;
}

export function validateSprings(
  value: unknown,
  path: string,
  controlIds: ReadonlySet<string>,
): readonly PolyMorphSpring[] {
  const springs = array(value, path).map((entry, springIndex) => {
    const springPath = `${path}[${springIndex}]`;
    const spring = record(entry, springPath, ["controlId", "damping", "id", "stiffness"]);
    const controlId = id(spring.controlId, `${springPath}.controlId`);
    if (!controlIds.has(controlId)) fail("unknown-reference", `${springPath}.controlId`, controlId);
    const stiffness = number(spring.stiffness, `${springPath}.stiffness`);
    const damping = number(spring.damping, `${springPath}.damping`);
    if (stiffness <= 0 || damping < 0) {
      fail("invalid-spring", springPath, "expected stiffness > 0 and damping >= 0");
    }
    return { id: id(spring.id, `${springPath}.id`), controlId, stiffness, damping };
  });
  uniqueIds(springs.map((spring) => spring.id), path);
  return springs;
}

function channelArity(target: PolyMorphAnimationTarget): number {
  if (target === "control-value" || target === "morph-weight") return 1;
  if (target === "joint-rotation") return 4;
  if (target === "shape-matrix") return 16;
  return 3;
}

function validateAnimationChannel(
  value: unknown,
  path: string,
  references: {
    readonly controlIds: ReadonlySet<string>;
    readonly jointIds: ReadonlySet<string>;
    readonly shapeIds: ReadonlySet<string>;
    readonly targetIds: ReadonlySet<string>;
  },
  durationMs: number,
): PolyMorphAnimationChannel {
  const input = record(value, path, ["interpolation", "target", "targetId", "timesMs", "values"]);
  const target = string(input.target, `${path}.target`) as PolyMorphAnimationTarget;
  if (!ANIMATION_TARGETS.has(target)) fail("invalid-animation-target", `${path}.target`, target);
  const targetId = id(input.targetId, `${path}.targetId`);
  const referenceSet = target === "control-value"
    ? references.controlIds
    : target === "morph-weight"
      ? references.targetIds
      : target === "shape-matrix"
        ? references.shapeIds
        : references.jointIds;
  if (!referenceSet.has(targetId)) fail("unknown-reference", `${path}.targetId`, targetId);
  const interpolation = string(input.interpolation, `${path}.interpolation`);
  if (interpolation !== "linear" && interpolation !== "step") {
    fail("invalid-interpolation", `${path}.interpolation`, interpolation);
  }
  if (target === "shape-matrix" && interpolation !== "step") {
    fail(
      "invalid-interpolation",
      `${path}.interpolation`,
      "shape matrices require step interpolation",
    );
  }
  const timesMs = array(input.timesMs, `${path}.timesMs`).map((entry, index) =>
    number(entry, `${path}.timesMs[${index}]`));
  const values = array(input.values, `${path}.values`).map((entry, valueIndex) => {
    const parts = array(entry, `${path}.values[${valueIndex}]`);
    const arity = channelArity(target);
    if (parts.length !== arity) {
      fail("invalid-animation-value", `${path}.values[${valueIndex}]`, `expected ${arity} components`);
    }
    const result = parts.map((part, partIndex) =>
      number(part, `${path}.values[${valueIndex}][${partIndex}]`));
    if (target === "joint-rotation" && Math.hypot(...result) <= 1e-12) {
      fail(
        "invalid-animation-value",
        `${path}.values[${valueIndex}]`,
        "quaternion must be non-zero",
      );
    }
    return result;
  });
  if (timesMs.length === 0 || timesMs.length !== values.length) {
    fail("invalid-animation-samples", path, "times and values must have the same non-zero length");
  }
  if (timesMs[0] !== 0 || timesMs.some((time, index) =>
    time < 0 || time > durationMs || (index > 0 && time <= timesMs[index - 1]!))) {
    fail("invalid-animation-time", `${path}.timesMs`, "times must start at zero and increase within the clip");
  }
  return {
    target,
    targetId,
    interpolation,
    timesMs,
    values,
  };
}

export function validateAnimations(
  value: unknown,
  path: string,
  references: {
    readonly controlIds: ReadonlySet<string>;
    readonly jointIds: ReadonlySet<string>;
    readonly shapeIds: ReadonlySet<string>;
    readonly targetIds: ReadonlySet<string>;
  },
): readonly PolyMorphAnimationClip[] {
  const animations = array(value, path).map((entry, clipIndex) => {
    const clipPath = `${path}[${clipIndex}]`;
    const clip = record(entry, clipPath, ["channels", "durationMs", "id", "loop"]);
    const durationMs = number(clip.durationMs, `${clipPath}.durationMs`);
    if (durationMs <= 0) fail("invalid-duration", `${clipPath}.durationMs`, "expected a positive duration");
    const channels = array(clip.channels, `${clipPath}.channels`).map((channel, channelIndex) =>
      validateAnimationChannel(channel, `${clipPath}.channels[${channelIndex}]`, references, durationMs));
    if (channels.length === 0) fail("missing-channels", `${clipPath}.channels`, "expected at least one channel");
    const channelKeys = channels.map((channel) => `${channel.target}:${channel.targetId}`);
    uniqueIds(channelKeys, `${clipPath}.channels`);
    return {
      id: id(clip.id, `${clipPath}.id`),
      durationMs,
      loop: boolean(clip.loop, `${clipPath}.loop`),
      channels,
    };
  });
  uniqueIds(animations.map((clip) => clip.id), path);
  return animations;
}

export function validatePlayback(
  value: unknown,
  path: string,
  leafIds: ReadonlySet<string>,
  shapeIds: ReadonlySet<string>,
): PolyMorphPlayback {
  const input = record(value, path, ["durationMs", "frames", "loop"]);
  const durationMs = number(input.durationMs, `${path}.durationMs`);
  if (durationMs <= 0) fail("invalid-duration", `${path}.durationMs`, "expected a positive duration");
  const frames = array(input.frames, `${path}.frames`).map((entry, frameIndex) => {
    const framePath = `${path}.frames[${frameIndex}]`;
    const frame = record(entry, framePath, ["leaves", "modelMatrix", "shapes", "timeMs"]);
    const timeMs = number(frame.timeMs, `${framePath}.timeMs`);
    const shapes = array(frame.shapes, `${framePath}.shapes`).map((shapeEntry, shapeIndex) => {
      const shapePath = `${framePath}.shapes[${shapeIndex}]`;
      const shape = record(shapeEntry, shapePath, ["matrix", "shapeId"]);
      const shapeId = id(shape.shapeId, `${shapePath}.shapeId`);
      if (!shapeIds.has(shapeId)) fail("unknown-reference", `${shapePath}.shapeId`, shapeId);
      return { shapeId, matrix: mat4(shape.matrix, `${shapePath}.matrix`) };
    });
    uniqueIds(shapes.map((shape) => shape.shapeId), `${framePath}.shapes`);
    const leaves = array(frame.leaves, `${framePath}.leaves`).map((leafEntry, leafIndex) => {
      const leafPath = `${framePath}.leaves[${leafIndex}]`;
      const leaf = record(leafEntry, leafPath, ["atlasRow", "leafId", "matrix", "opacity", "visible"]);
      const leafId = id(leaf.leafId, `${leafPath}.leafId`);
      if (!leafIds.has(leafId)) fail("unknown-reference", `${leafPath}.leafId`, leafId);
      const opacity = leaf.opacity === null ? null : number(leaf.opacity, `${leafPath}.opacity`);
      if (opacity !== null && (opacity < 0 || opacity > 1)) {
        fail("out-of-range", `${leafPath}.opacity`, "expected 0 <= opacity <= 1");
      }
      return {
        leafId,
        matrix: leaf.matrix === null ? null : mat4(leaf.matrix, `${leafPath}.matrix`),
        visible: leaf.visible === null ? null : boolean(leaf.visible, `${leafPath}.visible`),
        opacity,
        atlasRow: leaf.atlasRow === null ? null : integer(leaf.atlasRow, `${leafPath}.atlasRow`),
      };
    });
    uniqueIds(leaves.map((leaf) => leaf.leafId), `${framePath}.leaves`);
    return {
      timeMs,
      modelMatrix: frame.modelMatrix === null ? null : mat4(frame.modelMatrix, `${framePath}.modelMatrix`),
      shapes,
      leaves,
    };
  });
  if (frames.length === 0) fail("missing-frames", `${path}.frames`, "expected at least one frame");
  if (frames[0]!.timeMs !== 0 || frames.some((frame, index) =>
    frame.timeMs < 0
    || frame.timeMs > durationMs
    || (index > 0 && frame.timeMs <= frames[index - 1]!.timeMs))) {
    fail("invalid-frame-time", `${path}.frames`, "frames must start at zero and increase within the timeline");
  }
  return { durationMs, loop: boolean(input.loop, `${path}.loop`), frames };
}
