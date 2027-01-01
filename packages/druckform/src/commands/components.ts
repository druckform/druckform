import fs from "node:fs";
import { parseUseOption } from "../kit/use.js";
import { Sandbox } from "../sandbox/sandbox.js";
import {
  COMPONENT_CONTRACT_VERSION,
  type ComponentsContract,
  type ResolvedTemplate,
} from "../sdk/types.js";
import { loadCatalog } from "../template/catalog.js";
import { resolveTemplate } from "../template/resolver.js";
import { loadExternalStyle } from "./external-style.js";
import { formatFinding } from "./finding-format.js";
import { resolveErrorFinding } from "./resolve-document.js";

export async function componentsCommand(
  template: string,
  json: boolean,
  options: {
    use?: string;
    /** TEST ONLY: folders of kits to load in place. Never set from the command line. */
    kitDirs?: string[];
    cwd?: string;
  } = {},
): Promise<void> {
  let sandbox: Sandbox | undefined;
  try {
    let resolved: ResolvedTemplate;
    try {
      const projectFrom = options.cwd ?? process.cwd();
      const catalog = loadCatalog({ ...options, projectFrom });
      const { templates, kits, project } = catalog;
      const { style } = loadExternalStyle(undefined, project);
      // Listing needs no approval: the code runs without permissions.
      sandbox = Sandbox.fromCatalog(catalog, "none", projectFrom);
      resolved = await resolveTemplate(template, templates, {
        kits,
        use: parseUseOption(options.use),
        ...(style ? { externalStyle: style } : {}),
        ...(project ? { project } : {}),
        sandbox,
      });
    } catch (err) {
      const finding = resolveErrorFinding(err);
      if (json) {
        const failed: ComponentsContract = {
          schemaVersion: "1",
          template,
          components: [],
          error: { summary: finding.message, findings: [finding] },
        };
        process.stdout.write(`${JSON.stringify(failed, null, 2)}\n`);
      } else {
        console.error(formatFinding(finding));
      }
      process.exit(1);
    }

    const contract: ComponentsContract = {
      schemaVersion: "1",
      template,
      components: Object.entries(resolved.components).map(
        ([name, { def, defaults, sourcePath, description, example, refType, kit }]) => {
          const source = (() => {
            try {
              return fs.readFileSync(sourcePath, "utf8");
            } catch {
              return undefined;
            }
          })();
          // A registration (e.g. an alias's `template.yaml` entry) may override the
          // underlying component's own description/example — that is how `note`
          // advertises itself instead of `callout`'s generic copy.
          const effectiveDescription = description ?? def.meta.description;
          const effectiveExample = example ?? def.meta.example;
          return {
            name,
            description: effectiveDescription,
            params: def.jsonSchema,
            acceptsChildren: def.meta.acceptsChildren,
            // Heuristic: TS components read `element`; declarative document shells use {{body}}.
            acceptsElement: source
              ? /\belement\b/.test(source) || source.includes("{{body}}")
              : false,
            form: def.meta.form ?? "container",
            contractVersion: COMPONENT_CONTRACT_VERSION,
            defaults,
            ...(refType !== undefined ? { ref: refType } : {}),
            ...(kit !== undefined ? { kit } : {}),
            ...(effectiveExample !== undefined ? { example: effectiveExample } : {}),
            ...(source !== undefined ? { source } : {}),
          };
        },
      ),
    };

    if (json) {
      process.stdout.write(`${JSON.stringify(contract, null, 2)}\n`);
    } else {
      for (const c of contract.components) {
        console.log(`  ${c.name} [${c.form}] — ${c.description}`);
      }
    }
  } finally {
    sandbox?.close();
  }
}
