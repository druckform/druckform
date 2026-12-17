import { legacyUses, legacyWarning } from "../kit/legacy.js";
import { parseUse, UseError } from "../kit/use.js";
import type { Finding, ParsedDocument, ResolvedTemplate, StyleConfig } from "../sdk/types.js";
import { loadStyle } from "../style/validate.js";
import type { Catalog } from "../template/catalog.js";
import { resolveTemplate } from "../template/resolver.js";

/** The finding for an error while loading or resolving templates and kits. */
export function resolveErrorFinding(err: unknown): Finding {
  return {
    severity: "error",
    component: err instanceof UseError ? "use" : "template",
    message: err instanceof Error ? err.message : String(err),
  };
}

/**
 * Resolves the template a document is rendered with: `templateArg` (`-t`), else its
 * `template:`, with the kits its `use:` names. Also loads the style given by `--style`.
 */
export async function resolveForDocument(
  doc: ParsedDocument,
  templateArg: string | undefined,
  catalog: Catalog,
  stylePath?: string,
): Promise<{ resolved: ResolvedTemplate; externalStyle?: StyleConfig } | { error: Finding }> {
  const error = (component: string, message: string) => ({
    error: { severity: "error" as const, component, message },
  });
  const name = templateArg ?? doc.frontmatter.template;
  if (!name) {
    return error(
      "template",
      "No template specified — pass --template or set 'template' in the document frontmatter.",
    );
  }
  if (!catalog.templates.has(name)) return error("template", `Template not found: '${name}'`);

  let externalStyle: StyleConfig | undefined;
  try {
    externalStyle = stylePath ? loadStyle(stylePath) : undefined;
  } catch (err) {
    return error("style", err instanceof Error ? err.message : String(err));
  }
  const style = externalStyle ? { externalStyle } : {};
  try {
    const use = parseUse(doc.frontmatterData?.use);
    const resolved = await resolveTemplate(name, catalog.templates, {
      kits: catalog.kits,
      use,
      ...style,
    });
    const legacy = legacyUses(resolved.extendsChain, catalog.templates, use, catalog.kits);
    resolved.warnings.push(...legacy.map((kit) => legacyWarning(name, kit)));
    return { resolved, ...style };
  } catch (err) {
    return { error: resolveErrorFinding(err) };
  }
}
