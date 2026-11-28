import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { builtinModules } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv, type Plugin } from "vite";
import { defineConfig, type ViteUserConfig } from "vitest/config";
import manifest from "./manifest.json" with { type: "json" };

export default defineConfig(({ mode }): ViteUserConfig => {
  const isProduction = mode === "production";
  const env = loadEnv(mode, process.cwd(), "");
  const vaultPluginDir = isProduction
    ? undefined
    : resolveVaultPluginDir(env["OBSIDIAN_VAULT"]);

  return {
    define: {
      "process.env.NODE_ENV": JSON.stringify(mode),
    },
    build: {
      lib: {
        entry: "src/main.ts",
        formats: ["cjs"],
        fileName: "main.js",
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
      emitObsidianStaticAssets(),
      ...(vaultPluginDir ? [copyPluginToVault(vaultPluginDir)] : []),
    ],
    test: {
      include: ["test/**/*.test.ts"],
      alias: {
        obsidian: fileURLToPath(
          new URL("test/obsidian-mock.ts", import.meta.url),
        ),
      },
    },
  };
});

function resolveVaultPluginDir(
  vaultPath: string | undefined,
): string | undefined {
  if (!vaultPath) return undefined;
  return path.join(vaultPath, ".obsidian", "plugins", manifest.id);
}

function emitObsidianStaticAssets(): Plugin {
  const presentObsidianStaticAssets = OBSIDIAN_STATIC_ASSETS.filter((file) =>
    existsSync(file),
  );
  return {
    name: "emit-obsidian-static-assets",
    buildStart() {
      presentObsidianStaticAssets.forEach((file) => this.addWatchFile(file));
    },
    async generateBundle() {
      for (const asset of presentObsidianStaticAssets) {
        this.emitFile({
          type: "asset",
          fileName: asset,
          source: await readFile(asset),
        });
      }
    },
  };
}

function copyPluginToVault(pluginDir: string): Plugin {
  return {
    name: "copy-plugin-to-vault",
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
// Obsidian requires these files (+ main.js) to be present.
const OBSIDIAN_STATIC_ASSETS = ["manifest.json", "styles.css"];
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
