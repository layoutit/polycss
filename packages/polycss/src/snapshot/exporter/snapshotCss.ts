import type { SnapshotCssFeatures } from "./cssFeatures";
import { POLY_LEAF_TAGS, selectorList } from "./cssFeatures";
import { buildDynamicLightingCss } from "./dynamicLightingCss";

const SNAPSHOT_DOCUMENT_CSS = `
html,
body {
  width: 100%;
  height: 100%;
  margin: 0;
}

body {
  position: relative;
  overflow: hidden;
}
`;

export function buildPolySnapshotCss(features: SnapshotCssFeatures): string {
  const parts = [SNAPSHOT_DOCUMENT_CSS];

  if (features.hasScene) {
    parts.push(`
.polycss-scene,
.polycss-scene *,
.polycss-scene *::before,
.polycss-scene *::after {
  box-sizing: border-box;
}

.polycss-scene {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 0;
  height: 0;
  transform-style: preserve-3d;
}
`);
  }

  if (features.hasCamera) {
    parts.push(`
.polycss-camera {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
}
`);
  }

  if (features.hasFpvHost) {
    parts.push(`
.polycss-fpv-host {
  perspective: var(--polycss-fpv-perspective, 2000px) !important;
  transform-style: preserve-3d !important;
}
`);
  }

  if (features.hasMesh) {
    parts.push(`
.polycss-mesh {
  position: absolute;
  transform-style: preserve-3d;
}
`);
  }

  if (features.hasBucket) {
    parts.push(`
.polycss-bucket {
  position: absolute;
  transform-style: preserve-3d;
}
`);
  }

  if (features.leafTags.length > 0) {
    parts.push(`
${selectorList(features.leafTags)} {
  position: absolute;
  display: block;
  transform-origin: 0 0;
  transform-style: preserve-3d;
  margin: 0;
  padding: 0;
  font: inherit;
  font-weight: normal;
  font-style: normal;
  line-height: 0;
  text-decoration: none;
  backface-visibility: hidden;
  background-repeat: no-repeat;
}
`);
  }

  if (features.solidLeafTags.length > 0 && !features.hasDynamicLighting) {
    parts.push(`
${selectorList(features.solidLeafTags)} {
  color: currentColor;
}
`);
  }

  if (features.leafTags.includes("b")) {
    parts.push(`
.polycss-scene b {
  background: currentColor;
  width: 64px;
  height: 64px;
}
`);
  }

  if (features.hasVoxelMesh) {
    parts.push(`
.polycss-mesh.polycss-voxel-mesh > .polycss-voxel-face {
  position: absolute;
  display: block;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  transform-style: preserve-3d;
  transform-origin: 0 0;
  margin: 0;
  padding: 0;
  font: inherit;
  line-height: 0;
  pointer-events: none;
}

.polycss-mesh.polycss-voxel-mesh > .polycss-voxel-face > b {
  top: 0;
  left: 0;
  width: var(--polycss-voxel-primitive, 1px);
  height: var(--polycss-voxel-primitive, 1px);
  backface-visibility: visible;
  pointer-events: none;
}
`);
  }

  if (features.leafTags.includes("i")) {
    parts.push(`
.polycss-scene i {
  width: 16px;
  height: 16px;
  border-color: currentColor;
}
`);
  }

  if (features.leafTags.includes("s")) {
    parts.push(`
.polycss-scene s {
  width: 64px;
  height: 64px;
}
`);
  }

  if (features.leafTags.includes("u")) {
    parts.push(`
.polycss-scene u {
  width: 0;
  height: 0;
  background: transparent;
  box-sizing: content-box;
  border: 0 solid transparent;
  border-color: transparent transparent currentColor transparent;
  border-width: 0 calc(var(--polycss-tri-size, 32px) * 0.5) var(--polycss-tri-size, 32px) calc(var(--polycss-tri-size, 32px) * 0.5);
}

@supports (corner-top-left-shape: bevel) and (corner-top-right-shape: bevel) {
  .polycss-scene > u,
  .polycss-mesh > u,
  .polycss-bucket > u,
  .polycss-poly-wrapper > u {
    border-width: 0;
    width: var(--polycss-tri-size, 32px);
    height: var(--polycss-tri-size, 32px);
    background-color: currentColor;
    border-top-left-radius: 50% 100%;
    border-top-right-radius: 50% 100%;
    corner-top-left-shape: bevel;
    corner-top-right-shape: bevel;
  }

  .polycss-scene > u.polycss-corner-shape-solid,
  .polycss-mesh > u.polycss-corner-shape-solid,
  .polycss-bucket > u.polycss-corner-shape-solid,
  .polycss-poly-wrapper > u.polycss-corner-shape-solid {
    width: 16px;
    height: 16px;
    box-sizing: border-box;
    border: 0;
    background: currentColor;
    border-radius: 0;
    corner-top-left-shape: initial;
    corner-top-right-shape: initial;
    corner-bottom-right-shape: initial;
    corner-bottom-left-shape: initial;
  }
}
`);
  }

  if (features.hasQ) {
    parts.push(`
.polycss-scene q {
  position: absolute;
  display: block;
  transform-origin: 0 0;
  transform-style: preserve-3d;
  margin: 0;
  padding: 0;
  font: inherit;
  font-weight: normal;
  font-style: normal;
  line-height: 0;
  text-decoration: none;
  backface-visibility: visible;
  border-color: currentColor;
  pointer-events: none;
}

.polycss-scene q::before,
.polycss-scene q::after {
  content: none;
}
`);
  }

  if (features.hasTransformGizmo) {
    const tags = features.leafTags.length > 0 ? features.leafTags : POLY_LEAF_TAGS;
    parts.push(`
${selectorList(tags, ".polycss-mesh.polycss-transform-gizmo ")} {
  backface-visibility: visible;
  transition: color 150ms ease-out, border-color 150ms ease-out, background-color 150ms ease-out;
}
`);
  }

  if (features.hasTransformRing) {
    const tags = features.leafTags.length > 0 ? features.leafTags : POLY_LEAF_TAGS;
    parts.push(`
${selectorList(tags, ".polycss-mesh.polycss-transform-ring ")} {
  --ring-inner-r: calc(var(--ring-inner-ratio, 0.92) * 50%);
  --ring-outer-r: calc(var(--ring-outer-ratio, 1) * 50%);
  mask: radial-gradient(circle at 50% 50%,
    transparent 0%,
    transparent var(--ring-inner-r),
    black var(--ring-inner-r),
    black var(--ring-outer-r),
    transparent var(--ring-outer-r));
}
`);
  }

  if (features.hasDynamicLighting) {
    parts.push(buildDynamicLightingCss(features));
  }

  return parts.map((part) => part.trim()).filter(Boolean).join("\n\n");
}
