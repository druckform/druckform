import { legacyUses, legacyWarning } from "../kit/legacy.js";
import { parseUse, UseError } from "../kit/use.js";
import { ProjectError } from "../project/project.js";
import { ApprovalError } from "../sandbox/approvals.js";
import type { Sandbox } from "../sandbox/sandbox.js";
import type { Finding, ParsedDocument, ResolvedTemplate } from "../sdk/types.js";
import type { Catalog } from "../template/catalog.js";
import { resolveTemplate } from "../template/resolver.js";
import { type ExternalStyle, loadExternalStyle, StyleError } from "./external-style.js";

/** The finding for an error while loading or resolving the project, its style, templates and kits. */
export function resolveErrorFinding(err: unknown): Finding {
  let component = "template";
  if (err instanceof UseError) component = "use";
  if (err instanceof ProjectError || err instanceof ApprovalError) component = "project";
  if (err instanceof StyleError) component = "style";
  return {
    severity: "error",
    component,
    message: err instanceof Error ? err.message : String(err),
  };
}

/**
 * Resolves the template a document is rendered with: `templateArg` (`-t`), else its
 * `template:`, else the project's, else `base`, with the kits its `use:` names. Also loads
 * the project's style and the one given by `--style`. Components are loaded through `sandbox`.
 */
export async function resolveForDocument(
  doc: ParsedDocument,
  templateArg: string | undefined,
  catalog: Catalog,
  sandbox: Sandbox,
  stylePath?: string,
): Promise<{ resolved: ResolvedTemplate; external: ExternalStyle } | { error: Finding }> {
  const error = (component: string, message: string) => ({
    error: { severity: "error" as const, component, message },
  });
  const { project } = catalog;
  // Written, but without a text value, e.g. a map.
  const unusable =
    doc.frontmatterData?.template !== undefined && doc.frontmatter.template === undefined;
  if (!templateArg && unusable) {
    return error(
      "template",
      "'template' in the document's frontmatter must be the name of a template.",
    );
  }
  // `||`: an empty value counts as not set.
  const ownTemplate = templateArg || doc.frontmatter.template;
  const name = ownTemplate || project?.template || "base";
  if (!catalog.templates.has(name)) {
    const source = project && !ownTemplate ? ` (named in ${project.file})` : "";
    return error("template", `Template not found: '${name}'${source}`);
  }

  try {
    const external = loadExternalStyle(stylePath, project);
    const use = parseUse(doc.frontmatterData?.use);
    const resolved = await resolveTemplate(name, catalog.templates, {
      kits: catalog.kits,
      use,
      ...(external.style ? { externalStyle: external.style } : {}),
      ...(project ? { project } : {}),
      sandbox,
    });
    const legacy = legacyUses(resolved.extendsChain, catalog.templates, use, catalog.kits);
    resolved.warnings.push(...legacy.map((kit) => legacyWarning(name, kit)));
    return { resolved, external };
  } catch (err) {
    return { error: resolveErrorFinding(err) };
  }
}
