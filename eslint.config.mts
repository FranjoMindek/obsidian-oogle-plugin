import obsidianmd from "eslint-plugin-obsidianmd";
import { defineConfig, globalIgnores } from "eslint/config";
import type { Linter } from "eslint";
import solidV2 from "eslint-plugin-solid/configs/v2";
import globals from "globals";
import tseslint from "typescript-eslint";

/** The preset's own types don't match `defineConfig`'s; it is a plain config. */
const solid = solidV2 as Linter.Config;

export default defineConfig(
  globalIgnores([
    "**/node_modules",
    "**/dist",
    "**/.wrangler",
    "**/package.json",
    "pnpm-lock.yaml",
    "**/tsconfig*.json",
    "**/wrangler.jsonc",
    "plans",
  ]),
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ["manifest.json", "versions.json"],
        },
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: [".json"],
      },
    },
  },
  {
    files: ["packages/plugin/**", "*.ts", "*.mts", "manifest.json", "LICENSE"],
    extends: [obsidianmd.configs.recommended],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ["packages/plugin/*.ts", "*.ts", "*.mts"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Strict type-aware rules: they catch conditions that are always true,
    // unhandled cases in switches, and other bugs the compiler lets through.
    files: ["packages/*/src/**/*.{ts,tsx}", "packages/*/test/**/*.ts"],
    extends: [tseslint.configs.strictTypeChecked],
    rules: {
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      // `onClick={() => save()}` is fine.
      "@typescript-eslint/no-confusing-void-expression": [
        "error",
        { ignoreArrowShorthand: true },
      ],
      "@typescript-eslint/restrict-template-expressions": [
        "error",
        { allowNumber: true },
      ],
    },
  },
  {
    // The Obsidian mock stubs classes with empty ones.
    files: ["packages/plugin/test/obsidian-mock.ts"],
    rules: { "@typescript-eslint/no-extraneous-class": "off" },
  },
  {
    // Solid 2's recommended rules, as its official templates ship them.
    files: ["packages/plugin/**/*.tsx"],
    ...solid,
    rules: {
      ...solid.rules,
      // TypeScript already reports undefined names.
      "solid/jsx-no-undef": ["error", { typescriptEnabled: true }],
    },
  },
  {
    files: ["packages/auth-worker/**/*.ts"],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
);
