import { resolve } from "node:path";
import { createVitestConfig } from "../vitest.base.mjs";

export default createVitestConfig({
  environment: "node",
  alias: {
    "@layoutit/polycss-core": resolve(__dirname, "../core/src/index.ts"),
  },
});
