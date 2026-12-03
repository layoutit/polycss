import { defineConfig } from "vitest/config";
import { createWorkspaceSourceAliases } from "./workspace-aliases.mjs";

export function createVitestConfig({
  environment,
  include = ["src/**/*.test.ts"],
  setupFiles,
  coverageInclude = ["src/**/*.ts"],
  coverageExclude = ["src/**/*.test.ts", "src/**/index.ts", "src/**/*.d.ts"],
  thresholds = { statements: 80, branches: 75, functions: 80, lines: 80 },
  workspaceAliases = false,
  alias,
} = {}) {
  const resolvedAlias =
    workspaceAliases || alias
      ? {
          ...(workspaceAliases ? createWorkspaceSourceAliases() : {}),
          ...(alias ?? {}),
        }
      : undefined;
  return defineConfig({
    test: {
      // Bound the worker pool: vitest defaults to one worker per CPU core,
      // which on many-core machines costs ~0.5-1 GB RSS per worker.
      maxWorkers: 8,
      testTimeout: 15_000,
      include,
      ...(environment ? { environment } : {}),
      ...(setupFiles ? { setupFiles } : {}),
      coverage: {
        provider: "v8",
        reporter: ["text", "html", "json-summary"],
        include: coverageInclude,
        exclude: coverageExclude,
        thresholds,
      },
    },
    ...(resolvedAlias ? { resolve: { alias: resolvedAlias } } : {}),
  });
}
