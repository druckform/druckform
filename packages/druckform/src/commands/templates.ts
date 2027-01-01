import type { TemplatesContract } from "../sdk/types.js";
import { type Catalog, loadCatalog } from "../template/catalog.js";
import { formatFinding } from "./finding-format.js";
import { resolveErrorFinding } from "./resolve-document.js";

export function templatesCommand(
  json: boolean,
  options: {
    /** TEST ONLY: folders of kits to load in place. Never set from the command line. */
    kitDirs?: string[];
    cwd?: string;
  } = {},
): void {
  let catalog: Catalog;
  try {
    catalog = loadCatalog({ ...options, projectFrom: options.cwd ?? process.cwd() });
  } catch (err) {
    const finding = resolveErrorFinding(err);
    if (json) {
      const failed: TemplatesContract = {
        schemaVersion: "1",
        templates: [],
        error: { summary: finding.message, findings: [finding] },
      };
      process.stdout.write(`${JSON.stringify(failed, null, 2)}\n`);
    } else {
      console.error(formatFinding(finding));
    }
    process.exit(1);
  }

  const contract: TemplatesContract = {
    schemaVersion: "1",
    // An installed kit's alias names the same template again; list it once.
    templates: [...new Set(catalog.templates.values())].map(({ config, origin }) => ({
      name: config.name,
      extends: config.extends ?? null,
      origin,
      ...(config.description !== undefined ? { description: config.description } : {}),
    })),
  };

  if (json) {
    process.stdout.write(`${JSON.stringify(contract, null, 2)}\n`);
  } else {
    for (const t of contract.templates) {
      const ext = t.extends ? ` (extends: ${t.extends})` : "";
      console.log(`  ${t.name}${ext} [${t.origin}]`);
    }
  }
}
