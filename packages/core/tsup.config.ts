import { createLibraryConfig } from "../tsup.base.mjs";

export default createLibraryConfig({
  entry: {
    index: "src/index.ts",
    three: "src/three/index.ts",
  },
});
