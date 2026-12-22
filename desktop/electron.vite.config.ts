import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";
import { version } from "./package.json";

export default defineConfig({
  main: {},
  // A sandboxed window can load only a CommonJS preload script
  preload: { build: { rollupOptions: { output: { format: "cjs", entryFileNames: "[name].cjs" } } } },
  renderer: { plugins: [react()], define: { __APP_VERSION__: JSON.stringify(version) } },
});
