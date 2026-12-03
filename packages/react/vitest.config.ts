import { resolve } from "node:path";
import { createVitestConfig } from "../vitest.base.mjs";

export default createVitestConfig({
  environment: "happy-dom",
  include: ["src/**/*.test.tsx", "src/**/*.test.ts"],
  setupFiles: ["./vitest.setup.ts"],
  coverageInclude: ["src/**/*.{ts,tsx}"],
  coverageExclude: ["src/**/*.test.ts", "src/**/*.test.tsx", "src/**/index.ts", "src/**/*.d.ts"],
  alias: {
    "@layoutit/polycss-core/three": resolve(__dirname, "../core/src/three/index.ts"),
    "@layoutit/polycss-core": resolve(__dirname, "../core/src/index.ts"),
    "@layoutit/polycss/runtime": resolve(__dirname, "../polycss/src/runtime.ts"),
  },
});
