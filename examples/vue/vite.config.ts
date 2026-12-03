import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { createExampleRollupInputs } from "../shared-inputs.mjs";

export default defineConfig({
  plugins: [vue()],
  build: {
    rollupOptions: {
      input: createExampleRollupInputs(__dirname),
    },
  },
});
