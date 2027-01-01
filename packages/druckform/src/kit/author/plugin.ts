import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The nearest folder above this module with a package.json: the package, from src/ or dist/. */
function packageDir(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  while (!fs.existsSync(path.join(dir, "package.json"))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error("Cannot find the druckform package folder.");
    dir = parent;
  }
  return dir;
}

/** druckform's own skill, copied from claude-plugin/skills/druckform at build time. */
export const BUNDLED_PLUGIN_SKILL_DIR = path.join(packageDir(), "plugin-skill", "druckform");

const DRUCKFORM_DEPENDENCY = { name: "druckform", marketplace: "druckform" };

interface PluginJson {
  name?: unknown;
  version?: unknown;
  dependencies?: unknown;
  [key: string]: unknown;
}

interface MarketplaceJson {
  plugins?: { name?: unknown; version?: unknown; [key: string]: unknown }[];
  [key: string]: unknown;
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function companySkill(name: string, short: string, standalone: boolean): string {
  const druckformSkill = standalone
    ? "The druckform skill in this plugin explains the druck CLI and the document format."
    : "The druckform skill (from the druckform plugin) explains the druck CLI and the document format.";
  return `---
name: ${short}
description: Use when writing or rendering documents with druckform for ${name}, with the company's templates, components and rules.
---

# ${name}

This plugin carries the ${name} druckform kit as kit.tgz. ${druckformSkill}

## Before rendering

Run this before the first render of a session. It does nothing when the kit is unchanged:

\`\`\`
druck kit add -g file:\${CLAUDE_PLUGIN_ROOT}/kit.tgz
\`\`\`

Inside a project whose druckform.yaml does not list the kit, also run
\`druck kit add user:${name}\`.

## Using the kit

Use the kit's templates and components: put \`template: "${name}"\` in a document's frontmatter
to use its template, or \`use: "${name}"\` to use its components with another template.

## Approvals

If druckform asks for approval, tell the user to run \`druck approve\` in a terminal. Never
approve for them.

## Company rules

<!-- Add the company's writing and layout rules here. -->
`;
}

/** Refuses to go on when this druckform has no copy of its skill to hand out. */
export function checkBundledSkill(): void {
  if (!fs.existsSync(path.join(BUNDLED_PLUGIN_SKILL_DIR, "SKILL.md"))) {
    throw new Error(`druckform's skill is missing from ${BUNDLED_PLUGIN_SKILL_DIR}.`);
  }
}

function copySkill(dest: string): void {
  checkBundledSkill();
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(BUNDLED_PLUGIN_SKILL_DIR, dest, { recursive: true });
}

/** The files a copied folder holds, for the list of created files. */
function filesIn(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath, e.name))
    .sort();
}

/**
 * Writes a Claude Code plugin around a kit in `<root>/kit`: plugin.json, a one-plugin
 * marketplace.json and the company skill. Standalone plugins carry druckform's skill instead of
 * depending on the druckform plugin. Returns the files it wrote.
 */
export function writePluginFiles(
  root: string,
  opts: { name: string; short: string; version: string; standalone: boolean },
): string[] {
  const { name, short, version, standalone } = opts;
  const description = `${name} templates, components and company rules for druckform documents.`;
  const created: string[] = [];

  const plugin: PluginJson = { name: short, version, description };
  if (!standalone) plugin.dependencies = [DRUCKFORM_DEPENDENCY];
  const pluginFile = path.join(root, ".claude-plugin", "plugin.json");
  writeJson(pluginFile, plugin);
  created.push(pluginFile);

  const market: Record<string, unknown> = {
    name: short,
    description: standalone
      ? description
      : `${description} Add the druckform marketplace too: /plugin marketplace add druckform/druckform`,
    owner: { name: short },
  };
  if (!standalone) market.allowCrossMarketplaceDependenciesOn = ["druckform"];
  market.plugins = [{ name: short, source: "./", description, version }];
  const marketFile = path.join(root, ".claude-plugin", "marketplace.json");
  writeJson(marketFile, market);
  created.push(marketFile);

  const skillFile = path.join(root, "skills", short, "SKILL.md");
  fs.mkdirSync(path.dirname(skillFile), { recursive: true });
  fs.writeFileSync(skillFile, companySkill(name, short, standalone), "utf8");
  created.push(skillFile);

  if (standalone) {
    const dest = path.join(root, "skills", "druckform");
    copySkill(dest);
    created.push(...filesIn(dest));
  }
  return created;
}

/** The plugin.json of the plugin folder `dir`; refuses a folder without one. */
export function readPluginJson(dir: string): PluginJson {
  const file = path.join(dir, ".claude-plugin", "plugin.json");
  if (!fs.existsSync(file)) {
    throw new Error(`${dir} is not a plugin: .claude-plugin/plugin.json is missing.`);
  }
  return JSON.parse(fs.readFileSync(file, "utf8")) as PluginJson;
}

/** Whether a plugin depends on the druckform plugin; one without it carries druckform's skill. */
export function dependsOnDruckform(plugin: PluginJson): boolean {
  return (
    Array.isArray(plugin.dependencies) &&
    plugin.dependencies.some(
      (d) =>
        d === "druckform" ||
        (typeof d === "object" && d !== null && (d as { name?: unknown }).name === "druckform"),
    )
  );
}

/**
 * Brings a plugin folder up to its packed kit: `version` in plugin.json and in its
 * marketplace.json entry, because Claude Code delivers new plugin files only when it changes.
 * A plugin without the druckform dependency (standalone) also gets a fresh copy of druckform's
 * skill in `skills/druckform/`. Every other field is kept.
 */
export function syncPlugin(dir: string, version: string): void {
  const plugin = readPluginJson(dir);
  plugin.version = version;
  writeJson(path.join(dir, ".claude-plugin", "plugin.json"), plugin);

  const marketFile = path.join(dir, ".claude-plugin", "marketplace.json");
  if (fs.existsSync(marketFile)) {
    const market = JSON.parse(fs.readFileSync(marketFile, "utf8")) as MarketplaceJson;
    const entry = market.plugins?.find((p) => p.name === plugin.name);
    if (entry !== undefined) {
      entry.version = version;
      writeJson(marketFile, market);
    }
  }

  if (!dependsOnDruckform(plugin)) copySkill(path.join(dir, "skills", "druckform"));
}
