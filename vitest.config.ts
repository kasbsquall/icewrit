import { defineConfig } from "vitest/config";

// Separate from vite.config.ts, whose root is the web desk.
export default defineConfig({
  test: {
    root: ".",
    include: ["test/**/*.test.ts"],
    coverage: { provider: "v8", include: ["src/**/*.ts", "web/src/check.ts", "web/src/model.ts"], exclude: ["src/cli.ts"], reporter: ["text-summary", "text"] },
  },
});
