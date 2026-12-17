import fs from "node:fs";
import path from "node:path";
import { loadYaml, YAMLException } from "../parse/yaml.js";
import type { ComponentOverrideSpec } from "../sdk/types.js";

/** The `name` in a declarative component file, or null when it has none. */
function readComponentName(file: string): string | null {
  let parsed: { name?: unknown } | null;
  try {
    parsed = loadYaml(fs.readFileSync(file, "utf8")) as { name?: unknown } | null;
  } catch (err) {
    if (!(err instanceof YAMLException)) throw err;
    throw new Error(`component file ${file} is not valid YAML: ${err.message}`);
  }
  const name = parsed?.name ?? null;
  if (name !== null && typeof name !== "string") {
    throw new Error(`component file ${file}: 'name' must be text.`);
  }
  return name;
}

/** A template or kit folder: its `components/` files and the entries its YAML declares. */
interface ComponentSource {
  dir: string;
  config: {
    components?: Record<string, ComponentOverrideSpec | null>;
    overrides?: Record<string, Record<string, ComponentOverrideSpec>>;
  };
}

// Derived component name → absolute source path, for files under `<dir>/components/`
// that the YAML does not already declare (by name) or reference (by source). Files named
// in a template's `overrides` belong to the kit's component, active or not.
export function discoverComponents(entry: ComponentSource): Map<string, string> {
  const found = scanComponentFiles(entry);
  for (const name of found.keys()) if (name.startsWith("block:")) found.delete(name);
  return found;
}

/** Like `discoverComponents`, but keeps `block:*` names, which are never registered by discovery. */
export function scanComponentFiles(entry: ComponentSource): Map<string, string> {
  const found = new Map<string, string>();
  const compDir = path.join(entry.dir, "components");
  if (!fs.existsSync(compDir)) return found;

  const explicitNames = new Set(Object.keys(entry.config.components ?? {}));
  const explicitSources = new Set(
    [entry.config.components ?? {}, ...Object.values(entry.config.overrides ?? {})]
      .flatMap((specs) => Object.values(specs))
      .map((o) => (o?.source ? path.resolve(entry.dir, o.source) : null))
      .filter((p): p is string => p !== null),
  );

  for (const file of fs.readdirSync(compDir)) {
    // Skip hidden files (e.g. .druckform-tmp-*.mjs scratch files created by the TS loader)
    if (file.startsWith(".")) continue;
    const abs = path.join(compDir, file);
    if (!fs.statSync(abs).isFile()) continue;
    if (explicitSources.has(abs)) continue; // already wired explicitly

    let name: string | null = null;
    if (file.endsWith(".component.yaml") || file.endsWith(".yaml") || file.endsWith(".yml")) {
      name = readComponentName(abs);
    } else if (file.endsWith(".ts") || file.endsWith(".js") || file.endsWith(".mjs")) {
      name = file.replace(/\.[^.]+$/, ""); // filename stem (convention: stem === meta.name)
    }
    if (!name || explicitNames.has(name)) continue;
    found.set(name, abs);
  }
  return found;
}
