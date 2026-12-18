import fs from "node:fs";
import path from "node:path";
import { componentKind } from "../../component/loader.js";
import { resolveVersion } from "../../engine/docker-relay.js";
import { BundleError, bundleRestricted } from "../../sandbox/bundle.js";
import type { Permissions } from "../../sandbox/permissions.js";
import { scanComponentFiles } from "../../template/discover.js";
import { type KitEntry, loadKitFolder } from "../loader.js";
import { checkVersions } from "../versions.js";
import { linkStaysInside } from "./unpack.js";

export class KitCheckError extends Error {}

/** druckform's own version. */
export const DRUCKFORM_VERSION = resolveVersion();

export interface KitCheckResult {
  name: string;
  version?: string;
  permissions: Permissions;
  hasCode: boolean;
  warnings: string[];
}

/** Refuses a link that points outside the kit folder `root`; `node_modules/.bin` is skipped. */
export function checkSymlinks(root: string): void {
  const walk = (rel: string): void => {
    for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const entryRel = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entryRel === "node_modules/.bin") continue;
      const abs = path.join(root, entryRel);
      if (entry.isSymbolicLink()) {
        const target = fs.readlinkSync(abs);
        if (!linkStaysInside(entryRel, target)) {
          throw new KitCheckError(
            `The kit contains the link '${entryRel}' -> '${target}', which points outside the kit. Remove it.`,
          );
        }
      } else if (entry.isDirectory()) {
        walk(entryRel);
      }
    }
  };
  walk("");
}

/** The error for a kit folder that holds another kit than the one listed. */
export function nameMismatch(expected: string, dir: string, actual: string): string {
  return `Kit '${expected}' is listed, but ${dir} contains '${actual}'.`;
}

/** The package a bare import specifier names: `@scope/name` or `name`. */
function packageOf(spec: string): string {
  const parts = spec.split("/");
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? spec);
}

/** The kit's code component files: those in the kit and in each of its templates. */
export function codeComponents(kit: KitEntry): string[] {
  const files = new Set<string>();
  for (const source of [kit, ...kit.templates.values()]) {
    for (const file of scanComponentFiles(source).values()) files.add(file);
    const config = source.config as {
      components?: Record<string, { source?: string } | null>;
      overrides?: Record<string, Record<string, { source?: string } | null>>;
    };
    for (const group of [config.components ?? {}, ...Object.values(config.overrides ?? {})]) {
      for (const spec of Object.values(group)) {
        if (spec?.source) files.add(path.resolve(source.dir, spec.source));
      }
    }
  }
  return [...files].filter((f) => {
    try {
      return componentKind(f) === "code";
    } catch {
      return false;
    }
  });
}

/** Checks a fetched kit folder before it is recorded. Reads files and bundles; runs nothing. */
export async function checkKit(
  dir: string,
  expectedName: string | undefined,
): Promise<KitCheckResult> {
  checkSymlinks(dir);
  const kit = loadKitFolder(dir);
  if (expectedName !== undefined && kit.name !== expectedName) {
    throw new KitCheckError(nameMismatch(expectedName, dir, kit.name));
  }
  const warnings: string[] = [];
  const verdict = checkVersions(kit.name, kit.versions, DRUCKFORM_VERSION);
  if (verdict.level === "error") throw new KitCheckError(verdict.message ?? "");
  if (verdict.level === "warning" && verdict.message) warnings.push(verdict.message);

  const code = codeComponents(kit);
  for (const file of code) {
    try {
      await bundleRestricted(file, dir);
    } catch (err) {
      if (!(err instanceof BundleError)) throw err;
      const spec = /[Pp]ackage "([^"]+)"/.exec(err.message)?.[1];
      if (spec === undefined) throw new KitCheckError(`Kit '${kit.name}': ${err.message}`);
      throw new KitCheckError(
        `Kit '${kit.name}': ${path.relative(dir, file)} imports '${packageOf(spec)}', which is not in the kit. Add it to "dependencies" and "bundleDependencies" in the kit's package.json, then pack or publish the kit again.`,
      );
    }
  }
  return {
    name: kit.name,
    ...(kit.version !== undefined ? { version: kit.version } : {}),
    permissions: kit.permissions,
    hasCode: code.length > 0,
    warnings,
  };
}
