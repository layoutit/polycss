import { createLibraryConfig } from "../tsup.base.mjs";

export default createLibraryConfig({
  entry: {
    index: "src/index.ts",
    runtime: "src/runtime.ts",
    internal: "src/internal.ts",
    elements: "src/elements/index.ts",
    three: "src/three.ts",
  },
  splitting: true,
  tsconfig: "tsconfig.build.json",
  external: ["@layoutit/polycss-core", "@layoutit/polycss-core/three"],
});
