import { resolve } from "node:path";
import { createVitestConfig } from "../vitest.base.mjs";

export default createVitestConfig({
  environment: "happy-dom",
  alias: {
    "@layoutit/polycss-core/three": resolve(__dirname, "../core/src/three/index.ts"),
    "@layoutit/polycss-core": resolve(__dirname, "../core/src/index.ts"),
    "@layoutit/polycss/runtime": resolve(__dirname, "../polycss/src/runtime.ts"),
  },
});
