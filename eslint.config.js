import js from "@eslint/js";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "backend/dist", "backend/public", "coverage", "playwright-report", "test-results", "src/components/ui/**"] },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended, jsxA11y.flatConfigs.recommended],
    languageOptions: { ecmaVersion: 2023, globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      // autofocus is used on purpose: opening a form puts the cursor in its first field
      "jsx-a11y/no-autofocus": "off",
      // radio cards keep their text a few elements deep inside the label
      "jsx-a11y/label-has-associated-control": ["error", { depth: 4 }],
    },
  },
  { files: ["scripts/**", "backend/**", "*.config.{js,ts}"], languageOptions: { globals: globals.node } },
);
