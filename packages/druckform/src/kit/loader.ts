import fs from "node:fs";
import path from "node:path";
import { LATEX_PACKAGE_NAME } from "../latex/prewarmed.js";
import { RESERVED_DIRECTIVES } from "../parse/visibility.js";
import { loadYaml, YAMLException } from "../parse/yaml.js";
import { type Permissions, parsePermissions } from "../sandbox/permissions.js";
import type { ComponentOverrideSpec, FrontmatterSpec } from "../sdk/types.js";
import { scanComponentFiles } from "../template/discover.js";
import { loadTemplateEntry, type TemplateEntry } from "../template/loader.js";
import type { KitSource } from "./install/sources.js";

/** The contents of `kit.yaml`. */
export interface KitConfig {
  tokens?: { colors?: Record<string, string>; spacing?: Record<string, string> };
  frontmatter?: FrontmatterSpec;
  components?: Record<string, ComponentOverrideSpec>;
}

export interface KitEntry {
  /** Package name, e.g. "@druckform/consulting-kit". */
  name: string;
  /** Only for official kits: `x` for `@druckform/x-kit`. */
  shortName?: string;
  version?: string;
  description?: string;
  /** The druckform versions (`<major>.<minor>`) the kit says it supports. */
  versions?: string[];
  dir: string;
  /** What the kit's code components ask to be allowed; none when not declared. */
  permissions: Permissions;
  /** LaTeX packages the kit's components need; empty when not declared. */
  latex: string[];
  config: KitConfig;
  /** The kit's templates, by the address a document uses. */
  templates: Map<string, TemplateEntry>;
  /** Set for a kit installed from a project's or the user-wide list; absent for kits that tests load in place. */
  install?: {
    /**
     * What an approval is tied to: registry URL, `git+<url>` or `file:<real path>`; for a
     * `user` reference, the user-wide kit's.
     */
    origin: string;
    /** `user` for a project's reference to the user-wide list; `user` then says the rest. */
    source: KitSource["kind"];
    /** The source as the list writes it. */
    spec?: string;
    /** For a `user` reference: the source kind and text the user-wide list gives. */
    user?: { source: Exclude<KitSource["kind"], "user">; spec: string };
    /** The short name the list gives the kit for `use:`. */
    alias?: string;
    /** Whether the kit has a code component, in a folder or named by a `source:`. */
    hasCode: boolean;
  };
  /** Problems that do not stop loading, reported by renders that use the kit. */
  warnings?: string[];
}

type YamlMap = Record<string, unknown>;

const OFFICIAL_NAME_RE = /^@druckform\/(.+)-kit$/;
const COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const DESIGN_HINT =
  "A kit can set only tokens.colors and tokens.spacing; page, fonts and other style settings belong in a template.";

/** Checks one kit's `kit.yaml`; every message names the kit and the key. */
class KitYaml {
  constructor(private readonly kit: string) {}

  fail(message: string): never {
    throw new Error(`Kit '${this.kit}', kit.yaml: ${message}`);
  }

  /** A map, or an empty one when nothing is written. */
  map(value: unknown, key: string): YamlMap {
    if (value === undefined || value === null) return {};
    if (typeof value !== "object" || Array.isArray(value)) this.fail(`'${key}' must be a map.`);
    return value as YamlMap;
  }

  keys(map: YamlMap, parent: string, allowed: string[], hint = ""): void {
    for (const key of Object.keys(map)) {
      if (allowed.includes(key)) continue;
      const list = allowed.map((k) => `'${k}'`).join(", ");
      this.fail(`unknown key '${parent}${key}'. Allowed: ${list}.${hint && ` ${hint}`}`);
    }
  }

  parse(raw: unknown): KitConfig {
    const root = this.map(raw, "kit.yaml");
    this.keys(root, "", ["tokens", "frontmatter", "components"], DESIGN_HINT);

    const tokens = this.map(root.tokens, "tokens");
    this.keys(tokens, "tokens.", ["colors", "spacing"], DESIGN_HINT);
    const colors = this.map(tokens.colors, "tokens.colors");
    for (const [name, value] of Object.entries(colors)) {
      if (typeof value !== "string" || !COLOR_RE.test(value)) {
        this.fail(`'tokens.colors.${name}' must be a quoted hex colour such as "#B00020".`);
      }
    }
    const spacing = this.map(tokens.spacing, "tokens.spacing");
    for (const [name, value] of Object.entries(spacing)) {
      if (typeof value !== "string") {
        this.fail(`'tokens.spacing.${name}' must be a length with a unit such as "0.8em".`);
      }
    }

    const frontmatter = this.map(root.frontmatter, "frontmatter");
    for (const [name, field] of Object.entries(frontmatter)) {
      const key = `frontmatter.${name}`;
      if (name === "use") {
        this.fail(`'${key}': druckform reads the kits of a document from 'use'. Rename the field.`);
      }
      if (field === null) this.fail(`'${key}' must be a map, e.g. { type: string }.`);
      this.keys(this.map(field, key), `${key}.`, ["type", "required", "default"]);
    }

    const components = this.map(root.components, "components");
    for (const [name, value] of Object.entries(components)) {
      const key = `components.${name}`;
      const spec = this.map(value, key);
      this.keys(spec, `${key}.`, ["source", "extends", "defaults", "description", "example"]);
      if (typeof spec.source !== "string" && typeof spec.extends !== "string") {
        this.fail(
          `'${key}' needs 'source' (a component file) or 'extends' (the component it is an alias of).`,
        );
      }
    }

    // Every part was checked above.
    return {
      tokens: { colors, spacing } as NonNullable<KitConfig["tokens"]>,
      frontmatter: frontmatter as FrontmatterSpec,
      components: components as Record<string, ComponentOverrideSpec>,
    };
  }
}

function readPackage(dir: string): {
  name: string;
  version?: string;
  description?: string;
  versions?: string[];
  permissions: Permissions;
  latex: string[];
} {
  const file = path.join(dir, "package.json");
  if (!fs.existsSync(file)) {
    throw new Error(`Kit folder ${dir} has no package.json. Add one with the kit's 'name'.`);
  }
  let pkg: YamlMap | null;
  try {
    pkg = JSON.parse(fs.readFileSync(file, "utf8")) as YamlMap | null;
  } catch {
    throw new Error(`Kit folder ${dir}: package.json is not valid JSON.`);
  }
  const { name, version, description } = pkg ?? {};
  if (typeof name !== "string" || name.trim() === "") {
    throw new Error(
      `Kit folder ${dir}: package.json has no 'name'. Add one, e.g. "name": "@acme/report-kit".`,
    );
  }
  const declared = (
    pkg as { druckform?: { permissions?: unknown; versions?: unknown; latex?: unknown } } | null
  )?.druckform;
  const versions = declared?.versions;
  if (
    versions !== undefined &&
    (!Array.isArray(versions) ||
      !versions.every((v) => typeof v === "string" && /^\d+\.\d+$/.test(v)))
  ) {
    throw new Error(
      `Kit '${name}', ${file}: 'druckform.versions' must be a list of "<major>.<minor>" strings, e.g. ["0.8"].`,
    );
  }
  const permissions = parsePermissions(declared?.permissions, `Kit '${name}', ${file}`);
  const latex = declared?.latex ?? [];
  if (!Array.isArray(latex) || !latex.every((p) => typeof p === "string")) {
    throw new Error(
      `Kit '${name}', ${file}: 'druckform.latex' must be a list of LaTeX package names.`,
    );
  }
  for (const entry of latex as string[]) {
    if (!LATEX_PACKAGE_NAME.test(entry)) {
      throw new Error(
        `Kit '${name}', ${file}: 'druckform.latex' entry '${entry}' is not a LaTeX package name (letters, digits and '-').`,
      );
    }
  }
  return {
    name,
    permissions,
    latex: latex as string[],
    ...(typeof version === "string" ? { version } : {}),
    ...(typeof description === "string" ? { description } : {}),
    ...(versions !== undefined ? { versions: versions as string[] } : {}),
  };
}

function readConfig(dir: string, kit: string): KitConfig {
  const file = path.join(dir, "kit.yaml");
  if (!fs.existsSync(file)) return {};
  const checker = new KitYaml(kit);
  let raw: unknown;
  try {
    raw = loadYaml(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if (!(err instanceof YAMLException)) throw err;
    checker.fail(`not valid YAML: ${err.reason}`);
  }
  return checker.parse(raw);
}

function componentFileNames(kit: KitEntry): string[] {
  try {
    return [...scanComponentFiles(kit).keys()];
  } catch (err) {
    throw new Error(`Kit '${kit.name}': ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The names of the kit's components, without a prefix. */
export function kitComponentNames(kit: KitEntry): Set<string> {
  return new Set([...Object.keys(kit.config.components ?? {}), ...componentFileNames(kit)]);
}

/** The document shell and Markdown elements, which only a template can define. */
function isTemplateOnly(name: string): boolean {
  return name === "document" || name.startsWith("block:");
}

/** Names no kit or project may define: those only for templates and the parser's directives. */
export function isReservedName(name: string): boolean {
  return isTemplateOnly(name) || RESERVED_DIRECTIVES.has(name);
}

function checkComponentNames(kit: KitEntry): void {
  for (const name of kitComponentNames(kit)) {
    if (isTemplateOnly(name)) {
      throw new Error(
        `Kit '${kit.name}' cannot define '${name}': the page and Markdown elements belong to the ` +
          "template. Define it in one of the kit's templates instead.",
      );
    }
    if (isReservedName(name)) {
      throw new Error(
        `Kit '${kit.name}' cannot define '${name}': it is a reserved directive name. Choose another name.`,
      );
    }
  }
}

/**
 * The kit's templates by address: the kit's name for its only template or the
 * one in `templates/default`, `<kit>/<folder>` for the others.
 */
function loadKitTemplates(kitDir: string, kit: string): Map<string, TemplateEntry> {
  const templates = new Map<string, TemplateEntry>();
  const dir = path.join(kitDir, "templates");
  if (!fs.existsSync(dir)) return templates;
  const folders = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, "template.yaml")))
    .map((e) => e.name);
  for (const folder of folders) {
    const address = folders.length === 1 || folder === "default" ? kit : `${kit}/${folder}`;
    const entry = loadTemplateEntry(path.join(dir, folder), "kit", address);
    if (entry) templates.set(address, entry);
  }
  return templates;
}

/** Loads one kit folder, wherever it is. */
export function loadKitFolder(dir: string): KitEntry {
  return loadKit(dir);
}

function loadKit(dir: string): KitEntry {
  const pkg = readPackage(dir);
  const shortName = OFFICIAL_NAME_RE.exec(pkg.name)?.[1];
  const kit: KitEntry = {
    ...pkg,
    ...(shortName !== undefined ? { shortName } : {}),
    dir,
    config: readConfig(dir, pkg.name),
    templates: loadKitTemplates(dir, pkg.name),
  };
  checkComponentNames(kit);
  return kit;
}

/**
 * Loads every kit folder inside `dirs`, by full name. Reports format errors only;
 * what depends on `base` is checked when a template is resolved with the kit.
 */
export function loadAllKits(dirs: string[]): Map<string, KitEntry> {
  const kits = new Map<string, KitEntry>();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const folder of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!folder.isDirectory() || folder.name.startsWith(".")) continue;
      const kit = loadKit(path.join(dir, folder.name));
      const other = kits.get(kit.name);
      if (other) {
        throw new Error(
          `Kit '${kit.name}' exists twice: in ${other.dir} and ${kit.dir}. Remove or rename one.`,
        );
      }
      kits.set(kit.name, kit);
    }
  }
  return kits;
}

/**
 * A kit by the short name of an official kit, which always wins, by its full name, or by the
 * alias its kit list gives it.
 */
export function findKit(name: string, kits: Map<string, KitEntry>): KitEntry | undefined {
  return (
    kits.get(`@druckform/${name}-kit`) ??
    kits.get(name) ??
    [...kits.values()].find((k) => k.install?.alias === name)
  );
}
