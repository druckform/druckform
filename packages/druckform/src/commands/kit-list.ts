import { type KitEntry, kitComponentNames } from "../kit/loader.js";
import { kitNeedsApproval } from "../sandbox/approvals.js";
import { describePermissions } from "../sandbox/permissions.js";
import type { KitsContract } from "../sdk/types.js";
import { type Catalog, loadCatalog } from "../template/catalog.js";
import { formatFinding } from "./finding-format.js";
import { resolveErrorFinding } from "./resolve-document.js";

/** Whether the kit needs no approval; an unreadable approvals file counts as not approved. */
function approvedNow(kit: KitEntry): boolean {
  try {
    return !kitNeedsApproval(kit);
  } catch {
    return false;
  }
}

/** Lists the kits a document can name in `use:`. */
export function kitListCommand(
  json: boolean,
  options: {
    /** TEST ONLY: folders of kits to load in place. Never set from the command line. */
    kitDirs?: string[];
    cwd?: string;
  } = {},
): void {
  let catalog: Catalog;
  try {
    catalog = loadCatalog({
      ...options,
      projectFrom: options.cwd ?? process.cwd(),
      noteMissingUserKits: true,
    });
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
        // Only kits that tests load in place have no install.
        source: kit.install ? (kit.install.spec ?? kit.install.source) : "bundled",
        version: kit.version ?? null,
        cachedAt:
          kit.install && (kit.install.user?.source ?? kit.install.source) !== "folder"
            ? kit.dir
            : null,
        permissions: kit.permissions,
        approved: approvedNow(kit),
      })),
    ...(catalog.notes !== undefined ? { notes: catalog.notes } : {}),
  };

  if (json) {
    process.stdout.write(`${JSON.stringify(contract, null, 2)}\n`);
  } else if (contract.kits.length === 0) {
    console.log("No kits are available.");
  } else {
    for (const kit of contract.kits) {
      const { name, shortName, description } = kit;
      const names = shortName !== undefined ? `${shortName} (${name})` : name;
      console.log(`  ${names}${description !== undefined ? ` — ${description}` : ""}`);
      if (kit.source === "bundled") continue;
      const version = kit.version !== null ? `version ${kit.version}, ` : "";
      const where = kit.cachedAt !== null ? `cached at ${kit.cachedAt}` : "used in place";
      const wants = describePermissions(kit.permissions);
      const permissions =
        wants.length === 0
          ? "asks for no permissions"
          : `wants to: ${wants.join("; ")} (${kit.approved ? "approved" : "not approved; run druck approve"})`;
      console.log(`    ${kit.source}, ${version}${where}; ${permissions}`);
    }
  }
  if (!json) for (const note of contract.notes ?? []) console.error(note);
}
