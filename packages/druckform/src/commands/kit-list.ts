import { kitComponentNames } from "../kit/loader.js";
import type { KitsContract } from "../sdk/types.js";
import { type Catalog, loadCatalog } from "../template/catalog.js";
import { formatFinding } from "./finding-format.js";
import { resolveErrorFinding } from "./resolve-document.js";

/** Lists the kits a document can name in `use:`. */
export function kitListCommand(
  json: boolean,
  options: { kitDirs?: string[]; cwd?: string } = {},
): void {
  let catalog: Catalog;
  try {
    catalog = loadCatalog({ ...options, projectFrom: options.cwd ?? process.cwd() });
  } catch (err) {
    const finding = resolveErrorFinding(err);
    if (json) {
      const failed: KitsContract = {
        schemaVersion: "1",
        kits: [],
        error: { summary: finding.message, findings: [finding] },
      };
      process.stdout.write(`${JSON.stringify(failed, null, 2)}\n`);
    } else {
      console.error(formatFinding(finding));
    }
    process.exit(1);
  }

  const contract: KitsContract = {
    schemaVersion: "1",
    kits: [...catalog.kits.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((kit) => ({
        name: kit.name,
        ...(kit.shortName !== undefined ? { shortName: kit.shortName } : {}),
        ...(kit.description !== undefined ? { description: kit.description } : {}),
        components: [...kitComponentNames(kit)].sort(),
        templates: [...kit.templates.keys()].sort(),
      })),
  };

  if (json) {
    process.stdout.write(`${JSON.stringify(contract, null, 2)}\n`);
  } else if (contract.kits.length === 0) {
    console.log("No kits are available.");
  } else {
    for (const { name, shortName, description } of contract.kits) {
      const names = shortName !== undefined ? `${shortName} (${name})` : name;
      console.log(`  ${names}${description !== undefined ? ` — ${description}` : ""}`);
    }
  }
}
