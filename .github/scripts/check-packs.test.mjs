import test from "node:test";
import assert from "node:assert/strict";
import {
  collectBarrelValueExports,
  collectDeclaredEntryPaths,
  extractNamedImportsFromDist,
  validateInternalSubpathContract,
  validateTarballInventory,
} from "./check-packs.mjs";

test("collectDeclaredEntryPaths collects main, module, types, bin, exports, and typesVersions", () => {
  const entries = collectDeclaredEntryPaths({
    main: "dist/index.cjs",
    module: "./dist/index.js",
    types: "dist/index.d.ts",
    bin: { cli: "bin/cli.mjs" },
    exports: {
      ".": {
        types: "./dist/index.d.ts",
        import: "./dist/index.js",
        require: "./dist/index.cjs",
      },
      "./three": {
        types: "./dist/three.d.ts",
        import: "./dist/three.js",
      },
    },
    typesVersions: {
      "*": {
        three: ["./dist/three.d.ts"],
      },
    },
  });
  assert.deepEqual(entries, [
    "bin/cli.mjs",
    "dist/index.cjs",
    "dist/index.d.ts",
    "dist/index.js",
    "dist/three.d.ts",
    "dist/three.js",
  ]);
});

test("validateTarballInventory passes on a complete, clean tarball", () => {
  const manifest = {
    name: "@layoutit/example",
    main: "dist/index.cjs",
    types: "dist/index.d.ts",
    exports: { ".": { import: "./dist/index.js", types: "./dist/index.d.ts" } },
    dependencies: { "@layoutit/polycss-core": "^0.2.11" },
  };
  const errors = validateTarballInventory(manifest.name, manifest, [
    "package/package.json",
    "package/README.md",
    "package/dist/index.cjs",
    "package/dist/index.js",
    "package/dist/index.d.ts",
  ]);
  assert.deepEqual(errors, []);
});

test("validateTarballInventory catches missing entries, missing README, unresolved workspace specs, and leaked tests", () => {
  const manifest = {
    name: "@layoutit/broken",
    main: "dist/index.cjs",
    types: "dist/index.d.ts",
    exports: { "./three": { types: "./dist/three.d.ts", import: "./dist/three.js" } },
    dependencies: { "@layoutit/polycss-core": "workspace:^" },
  };
  const errors = validateTarballInventory(manifest.name, manifest, [
    "package/package.json",
    "package/dist/index.cjs",
    "package/dist/index.d.ts",
    "package/dist/three.js",
    "package/dist/foo.test.js",
  ]);
  assert.equal(errors.length, 4);
  assert.ok(errors.some((e) => e.includes('missing declared entry "dist/three.d.ts"')));
  assert.ok(errors.some((e) => e.includes("missing README.md")));
  assert.ok(errors.some((e) => e.includes("unresolved workspace specifier")));
  assert.ok(errors.some((e) => e.includes("test file leaked")));
});

test("extractNamedImportsFromDist and collectBarrelValueExports catch new core imports missing from published barrel", () => {
  const distJs = 'import{crossVec as a,transformPointMat4 as b}from"@layoutit/polycss-core";';
  const imported = extractNamedImportsFromDist(distJs, "@layoutit/polycss-core");
  assert.deepEqual(imported, ["crossVec", "transformPointMat4"]);

  const baseBarrel = `
    export type { Vec3 } from "./types";
    export { crossVec, type Foo, bar as baz } from "./math";
    export const BASE_TILE = 50;
  `;
  const exported = collectBarrelValueExports(baseBarrel);
  assert.equal(exported.has("crossVec"), true);
  assert.equal(exported.has("baz"), true);
  assert.equal(exported.has("BASE_TILE"), true);
  assert.equal(exported.has("Foo"), false);
  assert.equal(exported.has("transformPointMat4"), false);
  assert.deepEqual(
    imported.filter((name) => !exported.has(name)),
    ["transformPointMat4"],
  );
});

test("validateInternalSubpathContract rejects .d.ts leaks and non-exact lockstep dependencies", () => {
  const ok = validateInternalSubpathContract(
    "@layoutit/polycss-react",
    { dependencies: { "@layoutit/polycss": "0.3.0" } },
    [
      { name: "chunk-abc.js", content: 'import { foo } from "@layoutit/polycss/internal";' },
      { name: "index.d.ts", content: 'export { pointInMeshElement } from "@layoutit/polycss/runtime";' },
    ],
  );
  assert.deepEqual(ok, []);

  const bad = validateInternalSubpathContract(
    "@layoutit/polycss-react",
    { dependencies: { "@layoutit/polycss": "^0.3.0" } },
    [
      { name: "chunk-abc.js", content: 'import { foo } from "@layoutit/polycss/internal";' },
      { name: "index.d.ts", content: 'import { GizmoMode } from "@layoutit/polycss/internal";' },
    ],
  );
  assert.equal(bad.length, 2);
  assert.ok(bad.some((e) => e.includes('public declaration dist/index.d.ts leaks "@layoutit/polycss/internal"')));
  assert.ok(bad.some((e) => e.includes('instead of an exact lockstep version')));
});
