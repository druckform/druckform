import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const IMAGE = "ghcr.io/druckform/druckform";

/**
 * Returns the Docker image of a druckform version. Throws if the version has none, or if that
 * can't be found out.
 */
export function releasedImage(version: string, docker = "docker"): string {
  const image = `${IMAGE}:${version}`;
  const result = spawnSync(docker, ["manifest", "inspect", image], { encoding: "utf8" });
  if (result.error) throw new Error(`cannot run ${docker}: ${result.error.message}`);
  if (result.status === 0) return image;
  const output = result.stderr.trim();
  if (/manifest unknown|no such manifest/i.test(output)) {
    throw new Error(`druckform ${version} has no Docker image. Choose a released version.`);
  }
  throw new Error(`cannot check ${image}: ${output}`);
}

// Prints the image of the given version, or of the version in this checkout.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const packageJson = new URL("../../packages/druckform/package.json", import.meta.url);
  try {
    const version = process.argv[2] ?? JSON.parse(readFileSync(packageJson, "utf8")).version;
    console.log(releasedImage(version));
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
