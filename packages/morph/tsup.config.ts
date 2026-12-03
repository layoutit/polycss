import { createLibraryConfig } from "../tsup.base.mjs";

export default createLibraryConfig({
  entry: {
    index: "src/index.ts",
    prepare: "src/prepare.ts",
  },
  splitting: false,
});
