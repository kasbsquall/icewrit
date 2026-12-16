import { defineConfig } from "vite";

export default defineConfig({
  root: "web",
  base: "./",
  build: { outDir: "../dist-web", emptyOutDir: true },
  server: { host: "127.0.0.1", port: 5177 },
});
