import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { builtinModules } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import solid from "@solidjs/vite-plugin";
import { loadEnv, type Plugin } from "vite";
import { defineConfig, type ViteUserConfig } from "vitest/config";
import manifest from "../../manifest.json" with { type: "json" };

export default defineConfig(({ mode }): ViteUserConfig => {
  const isProduction = mode === "production";
  const env = loadEnv(mode, import.meta.dirname, ["VITE_", "OBSIDIAN_"]);
  if (isProduction) requireEnv(env, REQUIRED_RELEASE_ENV);
  const testVaultPluginDir = isProduction
    ? undefined
    : resolveTestVaultPluginDir(env["OBSIDIAN_TEST_VAULT"]);

  return {
    define: {
      "process.env.NODE_ENV": JSON.stringify(mode),
    },
    build: {
      lib: {
        entry: "src/main.ts",
        formats: ["cjs"],
        fileName: () => "main.js",
      },
      outDir: OUT_DIR,
      emptyOutDir: true,
      copyPublicDir: false,
      target: "es2023",
      minify: isProduction,
      sourcemap: isProduction ? false : "inline",
      rolldownOptions: {
        external: OBSIDIAN_EXTERNAL_MODULES,
        output: { exports: "default" },
      },
    },
    plugins: [
      solid(),
      emitObsidianStaticAssets(),
      ...(testVaultPluginDir
        ? [copyPluginToTestVault(testVaultPluginDir)]
        : []),
    ],
    test: {
      include: ["test/**/*.test.ts"],
      // Each test sets its own mock implementations.
      mockReset: true,
      alias: {
        obsidian: fileURLToPath(
          new URL("test/obsidian-mock.ts", import.meta.url),
        ),
      },
    },
  };
});

function requireEnv(
  env: Record<string, string>,
  names: readonly string[],
): void {
  const missing = names.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(
      `Missing ${missing.join(", ")}. Set it in packages/plugin/.env or the environment.`,
    );
  }
}

function resolveTestVaultPluginDir(
  testVaultPath: string | undefined,
): string | undefined {
  if (!testVaultPath) return undefined;
  return path.join(testVaultPath, ".obsidian", "plugins", manifest.id);
}

function emitObsidianStaticAssets(): Plugin {
  const presentObsidianStaticAssets = OBSIDIAN_STATIC_ASSETS.filter((asset) =>
    existsSync(asset.source),
  );
  return {
    name: "emit-obsidian-static-assets",
    buildStart() {
      presentObsidianStaticAssets.forEach((asset) =>
        this.addWatchFile(asset.source),
      );
    },
    async generateBundle() {
      for (const asset of presentObsidianStaticAssets) {
        this.emitFile({
          type: "asset",
          fileName: asset.fileName,
          source: await readFile(asset.source),
        });
      }
    },
  };
}

function copyPluginToTestVault(pluginDir: string): Plugin {
  return {
    name: "copy-plugin-to-test-vault",
    async writeBundle(_options, bundle) {
      await mkdir(pluginDir, { recursive: true });
      await Promise.all(
        Object.keys(bundle).map((file) =>
          copyFile(path.join(OUT_DIR, file), path.join(pluginDir, file)),
        ),
      );
      await writeFile(path.join(pluginDir, ".hotreload"), "");
      console.log(`Copied plugin to ${pluginDir}`);
    },
  };
}

const OUT_DIR = "dist";
const REQUIRED_RELEASE_ENV = ["VITE_GOOGLE_CLIENT_ID", "VITE_OAUTH_CLIENT_URL"];
const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
// Obsidian requires these files (+ main.js) to be present.
// The manifest stays at the repo root, where Obsidian looks for it.
const OBSIDIAN_STATIC_ASSETS = [
  { fileName: "manifest.json", source: path.join(REPO_ROOT, "manifest.json") },
  { fileName: "styles.css", source: "styles.css" },
];
// Obsidian requires these to be external.
const OBSIDIAN_EXTERNAL_MODULES = [
  "obsidian",
  "electron",
  "@codemirror/autocomplete",
  "@codemirror/collab",
  "@codemirror/commands",
  "@codemirror/language",
  "@codemirror/lint",
  "@codemirror/search",
  "@codemirror/state",
  "@codemirror/view",
  "@lezer/common",
  "@lezer/highlight",
  "@lezer/lr",
  ...builtinModules.flatMap((name) => [name, `node:${name}`]),
];
