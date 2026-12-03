import { defineConfig } from "tsup";

export function createLibraryConfig(overrides) {
  return defineConfig({
    format: ["esm"],
    dts: true,
    splitting: true,
    sourcemap: false,
    clean: true,
    minify: true,
    target: "es2020",
    tsconfig: "tsconfig.json",
    ...overrides,
  });
}
