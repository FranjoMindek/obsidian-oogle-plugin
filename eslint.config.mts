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
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
);
