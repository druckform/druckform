import fs from "node:fs";
import path from "node:path";

/** A minimal declarative component file for temp kits and templates. */
export function componentYaml(name: string, extra = ""): string {
  return `name: ${name}\ndescription: ${name}\nparams: {}\n${extra}emits: "${name}"\n`;
}

/** Writes `files` (relative path → content) below `root`, creating folders as needed. */
export function writeFiles(root: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

/** Writes a kit named `name` into `<root>/<folder>`. */
export function writeKit(
  root: string,
  folder: string,
  name: string,
  files: Record<string, string> = {},
): void {
  writeFiles(path.join(root, folder), { "package.json": JSON.stringify({ name }), ...files });
}
