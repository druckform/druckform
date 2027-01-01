import fs from "node:fs";
import path from "node:path";
import { templateYamlText, tsComponentText } from "../../commands/scaffold.js";
import { DRUCKFORM_VERSION } from "../install/check.js";
import { checkNpmName } from "../install/fetch.js";
import { checkBundledSkill, writePluginFiles } from "./plugin.js";

/** `@acme/druckform-kit` gives `druckform`; `druckform-legal-kit` gives `druckform-legal`. */
function shortName(name: string): string {
  return name.replace(/^@[^/]+\//, "").replace(/-kit$/, "");
}

function write(created: string[], file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, "utf8");
  created.push(file);
}

function isNonEmptyDir(dir: string): boolean {
  return fs.existsSync(dir) && (!fs.statSync(dir).isDirectory() || fs.readdirSync(dir).length > 0);
}

const KIT_YAML = `# What the kit adds to every document that uses it:
#   tokens:      default colours and spacing for the kit's components
#   frontmatter: fields documents may set
#   components:  components listed by name, with a source file or an alias
# Components in components/ are found without being listed here.
components: {}
`;

function readme(name: string, short: string): string {
  return `# ${name}

A druckform kit: ${short}-box is its component, and a template named after the kit.

## Try it

In a project (a folder with a druckform.yaml), add the kit from this folder and render the example:

\`\`\`
druck kit add file:<path to this folder>
druck render <path to this folder>/example.md
\`\`\`

## Check it

\`\`\`
druck kit check
\`\`\`

## Pack it

\`\`\`
druck kit pack
\`\`\`
`;
}

function skillText(name: string, short: string): string {
  return `---
name: ${short}-kit
description: Render documents with the ${name} kit.
---

# ${name}

This skill carries the ${name} druckform kit as kit.tgz next to this file.

Before rendering:

1. Install the kit user-wide: \`druck kit add -g file:<this skill's base directory>/kit.tgz\`
2. Inside a project whose druckform.yaml does not list the kit, also run:
   \`druck kit add user:${name}\`

Then render with the kit: put \`use: "${name}"\` in the document's frontmatter, or
\`template: "${name}"\` to use its template.
`;
}

/**
 * Creates a kit folder that passes `checkKit`; with `skill`, a skill folder around it, with
 * `plugin`, a Claude Code plugin around it (`standalone`: one that carries druckform's skill).
 */
export function kitNew(opts: {
  name: string;
  dir?: string;
  skill: boolean;
  plugin?: boolean;
  standalone?: boolean;
  cwd: string;
}): {
  created: string[];
} {
  if (opts.skill && opts.plugin) throw new Error("Use --plugin or --skill, not both.");
  if (opts.standalone && !opts.plugin) throw new Error("--standalone needs --plugin.");
  checkNpmName(opts.name);
  if (opts.standalone) checkBundledSkill();
  const short = shortName(opts.name);
  const unscoped = opts.name.replace(/^@[^/]+\//, "");
  const root = path.resolve(opts.cwd, opts.dir ?? unscoped);
  if (isNonEmptyDir(root)) throw new Error(`${root} already exists and is not empty.`);
  const kit = opts.skill || opts.plugin ? path.join(root, "kit") : root;
  const component = `${short}-box`;
  const created: string[] = [];

  const [major, minor] = DRUCKFORM_VERSION.split(".");
  const pkg = {
    name: opts.name,
    version: "0.1.0",
    files: ["templates", "components", "kit.yaml"],
    druckform: { versions: [`${major}.${minor}`], permissions: {}, latex: [] },
  };
  write(created, path.join(kit, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
  write(created, path.join(kit, "kit.yaml"), KIT_YAML);
  write(
    created,
    path.join(kit, "templates", short, "template.yaml"),
    templateYamlText(short, "base"),
  );
  write(created, path.join(kit, "components", `${component}.ts`), tsComponentText(component, true));
  write(
    created,
    path.join(kit, "example.md"),
    `---\ntitle: Example\nuse: "${opts.name}"\ntemplate: "${opts.name}"\n---\n\n:::${component}{}\nHello from ${opts.name}.\n:::\n`,
  );
  write(created, path.join(kit, "README.md"), readme(opts.name, short));
  if (opts.skill) write(created, path.join(root, "skill", "SKILL.md"), skillText(opts.name, short));
  if (opts.plugin) {
    created.push(
      ...writePluginFiles(root, {
        name: opts.name,
        short,
        version: pkg.version,
        standalone: opts.standalone === true,
      }),
    );
  }
  return { created };
}
