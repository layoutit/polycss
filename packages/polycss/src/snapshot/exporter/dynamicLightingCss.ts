import type { SnapshotCssFeatures } from "./cssFeatures";
import { selectorList } from "./cssFeatures";

function directLeafSelectorList(tags: readonly string[]): string {
  return tags
    .map((tag) => `.polycss-scene[data-polycss-lighting="dynamic"] :not(.polycss-bucket) > ${tag}`)
    .join(",\n");
}

function dynamicPropertyCss(includeShadowProjection: boolean): string {
  const props = [
    '@property --plx { syntax: "<number>"; inherits: true; initial-value: 0; }',
    '@property --ply { syntax: "<number>"; inherits: true; initial-value: 0; }',
    '@property --plz { syntax: "<number>"; inherits: true; initial-value: 1; }',
    '@property --plr { syntax: "<number>"; inherits: true; initial-value: 1; }',
    '@property --plg { syntax: "<number>"; inherits: true; initial-value: 1; }',
    '@property --plb { syntax: "<number>"; inherits: true; initial-value: 1; }',
    '@property --pli { syntax: "<number>"; inherits: true; initial-value: 1; }',
    '@property --par { syntax: "<number>"; inherits: true; initial-value: 1; }',
    '@property --pag { syntax: "<number>"; inherits: true; initial-value: 1; }',
    '@property --pab { syntax: "<number>"; inherits: true; initial-value: 1; }',
    '@property --pai { syntax: "<number>"; inherits: true; initial-value: 0.4; }',
    '@property --pnx { syntax: "<number>"; inherits: true; initial-value: 0; }',
    '@property --pny { syntax: "<number>"; inherits: true; initial-value: 0; }',
    '@property --pnz { syntax: "<number>"; inherits: true; initial-value: 1; }',
    '@property --psr { syntax: "<number>"; inherits: true; initial-value: 1; }',
    '@property --psg { syntax: "<number>"; inherits: true; initial-value: 1; }',
    '@property --psb { syntax: "<number>"; inherits: true; initial-value: 1; }',
    '@property --plam { syntax: "<number>"; inherits: true; initial-value: 0; }',
  ];
  if (includeShadowProjection) {
    props.push(
      '@property --clx { syntax: "<number>"; inherits: true; initial-value: 0.01; }',
      '@property --cly { syntax: "<number>"; inherits: true; initial-value: 0; }',
      '@property --clz { syntax: "<number>"; inherits: true; initial-value: 1; }',
      '@property --shadow-ground-cssz { syntax: "<number>"; inherits: true; initial-value: 0; }',
    );
  }
  return props.join("\n");
}

export function buildDynamicLightingCss(features: SnapshotCssFeatures): string {
  const parts = [dynamicPropertyCss(features.hasQ)];

  if (features.hasBucket) {
    parts.push(`
.polycss-scene[data-polycss-lighting="dynamic"] .polycss-bucket {
  --plam: max(0, calc(
    var(--pnx) * var(--plx) +
    var(--pny) * var(--ply) +
    var(--pnz) * var(--plz)
  ));
}
`);
  }

  if (features.leafTags.length > 0) {
    parts.push(`
${directLeafSelectorList(features.leafTags)} {
  --plam: max(0, calc(
    var(--pnx) * var(--plx) +
    var(--pny) * var(--ply) +
    var(--pnz) * var(--plz)
  ));
}
`);
  }

  if (features.leafTags.includes("s")) {
    parts.push(`
.polycss-scene[data-polycss-lighting="dynamic"] s {
  contain: strict;
  background-color: rgb(
    calc(255 * (var(--par) * var(--pai)
         + var(--plr) * var(--pli) * var(--plam)))
    calc(255 * (var(--pag) * var(--pai)
         + var(--plg) * var(--pli) * var(--plam)))
    calc(255 * (var(--pab) * var(--pai)
         + var(--plb) * var(--pli) * var(--plam)))
  );
  background-blend-mode: multiply;
  background-image: var(--polycss-atlas-url);
  background-position: var(--polycss-atlas-position);
  background-repeat: no-repeat;
  background-size: var(--polycss-atlas-image-size);
  mask-image: var(--polycss-atlas-url);
  mask-mode: alpha;
  mask-position: var(--polycss-atlas-position);
  mask-repeat: no-repeat;
  mask-size: var(--polycss-atlas-image-size);
  -webkit-mask-image: var(--polycss-atlas-url);
  -webkit-mask-position: var(--polycss-atlas-position);
  -webkit-mask-repeat: no-repeat;
  -webkit-mask-size: var(--polycss-atlas-image-size);
}
`);
  }

  if (features.solidLeafTags.length > 0) {
    parts.push(`
${selectorList(features.solidLeafTags)} {
  color: rgb(
    calc(255 * var(--psr) * (var(--par) * var(--pai)
         + var(--plr) * var(--pli) * var(--plam)))
    calc(255 * var(--psg) * (var(--pag) * var(--pai)
         + var(--plg) * var(--pli) * var(--plam)))
    calc(255 * var(--psb) * (var(--pab) * var(--pai)
         + var(--plb) * var(--pli) * var(--plam)))
  );
}
`);
  }

  if (features.hasQ) {
    parts.push(`
.polycss-scene[data-polycss-lighting="dynamic"] {
  --shadow-proj: matrix3d(
    1, 0, 0, 0,
    0, 1, 0, 0,
    calc(-1 * var(--clx) / var(--clz)),
    calc(-1 * var(--cly) / var(--clz)),
    0.01,
    0,
    calc(var(--shadow-ground-cssz) * var(--clx) / var(--clz)),
    calc(var(--shadow-ground-cssz) * var(--cly) / var(--clz)),
    calc(var(--shadow-ground-cssz) * 0.99),
    1
  );
}

.polycss-scene[data-polycss-lighting="dynamic"] q {
  opacity: clamp(0, calc((var(--pnx) * var(--clx) + var(--pny) * var(--cly) + var(--pnz) * var(--clz)) * 10), 1);
}
`);
  }

  return parts.join("\n");
}
