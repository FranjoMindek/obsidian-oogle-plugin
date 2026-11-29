import { writeFile } from "node:fs/promises";
import semver from "semver";
import manifest from "./manifest.json" with { type: "json" };
import packageJson from "./package.json" with { type: "json" };
import pluginPackageJson from "./packages/plugin/package.json" with { type: "json" };
import oogleToMinObsidianVersionMap from "./versions.json" with { type: "json" };

const targetVersion = resolveTargetVersion(process.argv[2], manifest.version);

packageJson.version = targetVersion;
pluginPackageJson.version = targetVersion;
manifest.version = targetVersion;
// @ts-expect-error Explicitly typed
oogleToMinObsidianVersionMap[targetVersion] ??= manifest.minAppVersion;

await Promise.all([
  writeJson("./package.json", packageJson),
  writeJson("./packages/plugin/package.json", pluginPackageJson),
  writeJson("./manifest.json", manifest),
  writeJson("./versions.json", oogleToMinObsidianVersionMap),
]);

console.log(
  `Bumped to ${targetVersion}. Commit, then tag with: git tag ${targetVersion}`,
);

/** Paths are relative to this script, like the imports above. */
async function writeJson(path: string, data: object): Promise<void> {
  await writeFile(
    new URL(path, import.meta.url),
    `${JSON.stringify(data, null, 2)}\n`,
  );
}

/** Accepts `major`, `minor`, `patch` or an exact `x.y.z` above the current one. */
function resolveTargetVersion(
  argument: string | undefined,
  currentVersion: string,
): string {
  const target =
    argument === "major" || argument === "minor" || argument === "patch"
      ? semver.inc(currentVersion, argument)
      : semver.valid(argument);
  // Obsidian only accepts plain x.y.z versions.
  if (!target || semver.prerelease(target)) {
    fail();
  }
  if (!semver.gt(target, currentVersion)) {
    fail(`Version must be above the current ${currentVersion}.`);
  }
  return target;
}

function fail(reason?: string): never {
  if (reason) console.error(reason);
  console.error("Usage: pnpm bump <major|minor|patch|x.y.z>");
  process.exit(1);
}
