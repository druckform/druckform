import fs from "node:fs";
import path from "node:path";
import { loadYaml } from "../parse/yaml.js";
import type { TemplateConfig, TemplateOrigin } from "../sdk/types.js";

export interface TemplateEntry {
  config: TemplateConfig;
  dir: string;
  origin: TemplateOrigin;
}

const KNOWN_BLOCK_COMPONENTS = new Set([
  "block:heading",
  "block:blockquote",
  "block:hr",
  "block:image",
  "block:codeblock",
  "block:table",
  "block:list",
]);

/** Throws when a template in `templateDir` would take the name of the built-in one. */
export function assertNotBase(name: string, templateDir: string): void {
  if (name === "base") {
    throw new Error(
      `Template name 'base' in ${templateDir}: 'base' is the built-in template; choose another name.`,
    );
  }
}

/**
 * Loads and checks one template folder; undefined when it has no template.yaml.
 * `address` replaces the name in template.yaml (kit templates).
 */
export function loadTemplateEntry(
  templateDir: string,
  origin: TemplateOrigin,
  address?: string,
): TemplateEntry | undefined {
  const configPath = path.join(templateDir, "template.yaml");
  if (!fs.existsSync(configPath)) return undefined;

  const raw = fs.readFileSync(configPath, "utf8");
  const written = loadYaml(raw) as TemplateConfig;
  const config = address === undefined ? written : { ...written, name: address };
  for (const [compName, spec] of Object.entries(config.components ?? {})) {
    if (compName.startsWith("block:") && spec === null) {
      throw new Error(
        `Template '${config.name}' cannot remove built-in block component '${compName}' (set to null). 'block:' components are required by the Markdown renderer.`,
      );
    }
  }
  if (origin !== "bundled") {
    assertNotBase(config.name, templateDir);
    for (const compName of Object.keys(config.components ?? {})) {
      if (compName.startsWith("block:") && !KNOWN_BLOCK_COMPONENTS.has(compName)) {
        throw new Error(
          `Template '${config.name}' uses the reserved 'block:' namespace for unknown ` +
            `component '${compName}'. Only built-in block components may use this prefix.`,
        );
      }
    }
  }
  return { config, dir: templateDir, origin };
}

/** Bundled templates first, then each folder in `userDirs`; a later folder wins for an equal name. */
export function loadAllTemplates(
  bundledDir: string,
  ...userDirs: Array<string | undefined>
): Map<string, TemplateEntry> {
  const templates = new Map<string, TemplateEntry>();

  const sources = [
    { dir: bundledDir, origin: "bundled" as const },
    ...userDirs.map((dir) => ({ dir, origin: "user" as const })),
  ];
  for (const { dir, origin } of sources) {
    if (!dir || !fs.existsSync(dir)) continue;

    for (const folder of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!folder.isDirectory()) continue;
      const entry = loadTemplateEntry(path.join(dir, folder.name), origin);
      if (entry) templates.set(entry.config.name, entry);
    }
  }

  return templates;
}
