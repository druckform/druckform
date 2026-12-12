import type { ASTNode, Finding, ParsedDocument } from "../sdk/types.js";

const KEYS = new Set(["version", "date", "change", "author"]);

function usesChangelog(nodes: ASTNode[]): boolean {
  return nodes.some(
    (n) =>
      n.type === "component" && (n.block.name === "changelog" || usesChangelog(n.block.children)),
  );
}

/**
 * Problems in the `changelog` frontmatter list, and `::changelog` used without entries.
 * `visibleDoc` has its nodes already filtered for the profile.
 */
export function changelogFindings(visibleDoc: ParsedDocument): Finding[] {
  const data = visibleDoc.frontmatterData ?? {};
  const raw = data.changelog;
  const used = usesChangelog(visibleDoc.nodes);
  const f = (severity: Finding["severity"], message: string): Finding => ({
    severity,
    component: "changelog",
    message,
  });

  if (raw === undefined) {
    return used
      ? [f("warning", "::changelog is used but the frontmatter has no changelog entries")]
      : [];
  }
  if (!Array.isArray(raw)) return [f("error", "changelog must be a list of entries")];
  if (raw.length === 0) {
    return used ? [f("warning", "::changelog is used but the changelog list is empty")] : [];
  }

  const findings: Finding[] = [];
  raw.forEach((entry, i) => {
    const pos = i + 1;
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      findings.push(f("error", `changelog entry ${pos} must be a map with version and change`));
      return;
    }
    const version = typeof entry.version === "string" && entry.version !== "" ? entry.version : "";
    const name = version ? `changelog entry ${pos} (${version})` : `changelog entry ${pos}`;
    for (const key of ["version", "change"] as const) {
      const v = entry[key];
      if (v === undefined || v === "") {
        findings.push(f("error", `${name} has no '${key}'`));
      } else if (typeof v !== "string") {
        findings.push(f("error", `${name}: '${key}' must be text`));
      }
    }
    for (const key of ["date", "author"] as const) {
      const v = entry[key];
      const ok =
        v === undefined ||
        typeof v === "string" ||
        (Array.isArray(v) && v.every((x) => typeof x === "string"));
      if (!ok) findings.push(f("warning", `${name}: '${key}' must be text or a list of text`));
    }
    for (const key of Object.keys(entry)) {
      if (!KEYS.has(key)) findings.push(f("warning", `${name} has unknown key '${key}'`));
    }
  });
  return findings;
}
