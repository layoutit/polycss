import { defineConfig } from "vite";
import { createExampleRollupInputs } from "../shared-inputs.mjs";

export default defineConfig({
  build: {
    rollupOptions: {
      input: createExampleRollupInputs(__dirname),
    },
  },
});
