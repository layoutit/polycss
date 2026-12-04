export type PolyLeafTag = "b" | "i" | "s" | "u";

export interface SnapshotCssFeatures {
  hasCamera: boolean;
  hasScene: boolean;
  hasMesh: boolean;
  hasFpvHost: boolean;
  hasBucket: boolean;
  hasVoxelMesh: boolean;
  hasTransformGizmo: boolean;
  hasTransformRing: boolean;
  hasDynamicLighting: boolean;
  hasQ: boolean;
  leafTags: PolyLeafTag[];
  solidLeafTags: PolyLeafTag[];
}

export const POLY_LEAF_TAGS: PolyLeafTag[] = ["b", "i", "s", "u"];
const SOLID_POLY_LEAF_TAGS: PolyLeafTag[] = ["b", "i", "u"];

function matchesOrContains(root: Element, selector: string): boolean {
  return root.matches(selector) || !!root.querySelector(selector);
}

function containsTag(root: Element, tagName: string): boolean {
  return root.tagName.toLowerCase() === tagName || !!root.querySelector(tagName);
}

export function collectSnapshotCssFeatures(root: Element): SnapshotCssFeatures {
  const leafTags = POLY_LEAF_TAGS.filter((tag) => containsTag(root, tag));
  const solidLeafTags = SOLID_POLY_LEAF_TAGS.filter((tag) => leafTags.includes(tag));
  return {
    hasCamera: matchesOrContains(root, ".polycss-camera"),
    hasScene: matchesOrContains(root, ".polycss-scene"),
    hasMesh: matchesOrContains(root, ".polycss-mesh"),
    hasFpvHost: matchesOrContains(root, ".polycss-fpv-host"),
    hasBucket: matchesOrContains(root, ".polycss-bucket"),
    hasVoxelMesh: matchesOrContains(root, ".polycss-voxel-mesh"),
    hasTransformGizmo: matchesOrContains(root, ".polycss-transform-gizmo"),
    hasTransformRing: matchesOrContains(root, ".polycss-transform-ring"),
    hasDynamicLighting: matchesOrContains(root, '.polycss-scene[data-polycss-lighting="dynamic"]'),
    hasQ: containsTag(root, "q"),
    leafTags,
    solidLeafTags,
  };
}

export function selectorList(tags: readonly string[], prefix = ".polycss-scene "): string {
  return tags.map((tag) => `${prefix}${tag}`).join(",\n");
}
