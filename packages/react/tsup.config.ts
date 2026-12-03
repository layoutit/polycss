import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    three: "src/three/index.ts",
  },
  format: ["esm", "cjs"],
  dts: true,
  splitting: false,
  sourcemap: false,
  clean: true,
  minify: true,
  target: "es2020",
  tsconfig: "tsconfig.json",
  external: [
    "react",
    "react-dom",
    "@layoutit/polycss-core",
    "@layoutit/polycss-core/three",
  ],
});
