import { createLibraryConfig } from "../tsup.base.mjs";

export default createLibraryConfig({
  entry: {
    index: "src/index.ts",
    three: "src/three/index.ts",
  },
  external: [
    "react",
    "react-dom",
    "@layoutit/polycss",
    "@layoutit/polycss/runtime",
    "@layoutit/polycss-core",
    "@layoutit/polycss-core/three",
  ],
});
