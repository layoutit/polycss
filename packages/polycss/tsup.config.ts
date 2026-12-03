import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    elements: "src/elements/index.ts",
    three: "src/three.ts",
  },
  format: ["esm", "cjs"],
  dts: true,
  splitting: true,
  sourcemap: false,
  clean: true,
  minify: true,
  target: "es2020",
  tsconfig: "tsconfig.build.json",
  external: ["@layoutit/polycss-core", "@layoutit/polycss-core/three"],
});
