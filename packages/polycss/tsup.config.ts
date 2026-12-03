import { createLibraryConfig } from "../tsup.base.mjs";

export default createLibraryConfig({
  entry: {
    index: "src/index.ts",
    runtime: "src/runtime.ts",
    elements: "src/elements/index.ts",
    three: "src/three.ts",
  },
  // esbuild drops `export * from "@layoutit/polycss-core"` when splitting: true
  // with an external package, stripping all core re-exports from dist/index.js.
  splitting: false,
  tsconfig: "tsconfig.build.json",
  external: ["@layoutit/polycss-core", "@layoutit/polycss-core/three"],
});
