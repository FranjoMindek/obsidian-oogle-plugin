import { readFile, writeFile } from "node:fs/promises";

type JsonObject = Record<string, unknown>;

const SEMVER = /^\d+\.\d+\.\d+$/;

async function readJson<T extends JsonObject>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8")) as T;
}

async function writeJson(file: string, data: JsonObject): Promise<void> {
  await writeFile(file, `${JSON.stringify(data, null, 2)}\n`);
}

const targetVersion = process.argv[2];
if (!targetVersion || !SEMVER.test(targetVersion)) {
  console.error("Usage: pnpm bump <major.minor.patch>");
  process.exit(1);
}

const packageJson = await readJson<JsonObject>("package.json");
const manifest = await readJson<{ version: string; minAppVersion: string }>(
  "manifest.json",
);
const versions = await readJson<Record<string, string>>("versions.json");

packageJson["version"] = targetVersion;
manifest.version = targetVersion;
versions[targetVersion] ??= manifest.minAppVersion;

await Promise.all([
  writeJson("package.json", packageJson),
  writeJson("manifest.json", manifest),
  writeJson("versions.json", versions),
]);

console.log(
  `Bumped to ${targetVersion}. Commit, then tag with: git tag ${targetVersion}`,
);
