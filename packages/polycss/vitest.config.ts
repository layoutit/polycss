import { createVitestConfig } from "../vitest.base.mjs";

export default createVitestConfig({
  environment: "happy-dom",
  workspaceAliases: true,
});
