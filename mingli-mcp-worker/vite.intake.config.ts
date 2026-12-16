import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  root: "ui-intake",
  plugins: [viteSingleFile()],
  build: {
    outDir: "../dist-intake",
    emptyOutDir: true,
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
    rollupOptions: {
      input: "ui-intake/index.html",
    },
  },
});
