import obsidianmd from "eslint-plugin-obsidianmd";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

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
    files: ["packages/auth-worker/**/*.ts"],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
);
