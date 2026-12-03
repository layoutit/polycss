import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createExampleRollupInputs } from "../shared-inputs.mjs";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: createExampleRollupInputs(__dirname),
    },
  },
});
