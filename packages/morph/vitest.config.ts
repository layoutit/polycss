import { createVitestConfig } from "../vitest.base.mjs";

export default createVitestConfig({
  environment: "happy-dom",
  coverageExclude: ["src/**/*.test.ts", "src/**/index.ts", "src/**/types.ts", "src/testing/**"],
  thresholds: { statements: 90, branches: 80, functions: 95, lines: 90 },
  workspaceAliases: true,
});
