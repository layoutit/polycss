import { createLibraryConfig } from "../tsup.base.mjs";

export default createLibraryConfig({
  entry: {
    index: "src/index.ts",
    three: "src/three/index.ts",
  },
  tsconfig: "tsconfig.build.json",
  external: [
    "vue",
    "@layoutit/polycss",
    "@layoutit/polycss/runtime",
    "@layoutit/polycss/internal",
    "@layoutit/polycss-core",
    "@layoutit/polycss-core/three",
  ],
});
