import test from "node:test";
import assert from "node:assert/strict";
import { collectDeclaredEntryPaths, validateTarballInventory } from "./check-packs.mjs";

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
