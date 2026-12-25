import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist-web/", "node_modules/", "anchor/", ".cache/", "coverage/"] },
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      eqeqeq: "error",
      "no-console": "off",
    },
  },
);
