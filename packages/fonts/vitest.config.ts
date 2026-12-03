import { createVitestConfig } from "../vitest.base.mjs";

export default createVitestConfig({
  environment: "node",
  workspaceAliases: true,
});
