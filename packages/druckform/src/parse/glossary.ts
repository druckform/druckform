import fs from "node:fs";
import path from "node:path";
import type { Finding, FrontmatterValue } from "../sdk/types.js";
import { FRONTMATTER_SCHEMA } from "./frontmatter.js";
import { type YAMLException, loadYaml } from "./yaml.js";

export interface GlossaryDefinition {
  definition: string;
  /** Path as written in the frontmatter. */
  file: string;
}

export interface LoadedGlossary {
  /** The frontmatter has a glossary key. */
  configured: boolean;
  /** Merged definitions; a later file wins. */
  definitions: Map<string, GlossaryDefinition>;
  findings: Finding[];
}

export function normalizeGlossaryText(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

export function loadGlossary(
  data: Record<string, FrontmatterValue>,
  rootDir: string,
): LoadedGlossary {
  const definitions = new Map<string, GlossaryDefinition>();
  const findings: Finding[] = [];
  const err = (message: string, line?: number): void => {
    findings.push({
      severity: "error",
      component: "glossary",
      message,
      ...(line !== undefined ? { line } : {}),
    });
  };

  const raw = data.glossary;
  if (raw === undefined) return { configured: false, definitions, findings };

  const paths =
    typeof raw === "string"
      ? [raw]
      : Array.isArray(raw) && raw.every((p) => typeof p === "string")
        ? (raw as string[])
        : null;
  if (!paths) {
    err("glossary must be a file path or a list of file paths");
    return { configured: true, definitions, findings };
  }

  for (const p of paths) {
    let text: string;
    try {
      text = fs.readFileSync(path.resolve(rootDir, p), "utf8");
    } catch (e) {
      err(
        (e as NodeJS.ErrnoException).code === "ENOENT"
          ? `glossary file not found: ${p}`
          : `glossary file cannot be read: ${p}`,
      );
      continue;
    }

    let parsed: unknown;
    try {
      parsed = loadYaml(text, { schema: FRONTMATTER_SCHEMA });
    } catch (e) {
      const ye = e as YAMLException;
      err(
        `glossary file ${p} is not valid YAML: ${ye.reason ?? ye.message}`,
        ye.mark ? ye.mark.line + 1 : undefined,
      );
      continue;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      err(`glossary file ${p} must map each term to its definition`);
      continue;
    }

    const fileDefs = new Map<string, string>();
    let bad = false;
    for (const [key, value] of Object.entries(parsed)) {
      const term = normalizeGlossaryText(key);
      const definition =
        typeof value === "string" || typeof value === "boolean"
          ? normalizeGlossaryText(String(value))
          : "";
      if (definition === "") {
        err(`glossary term '${term}' in ${p} must have a text definition`);
        bad = true;
        continue;
      }
      fileDefs.set(term, definition);
    }
    if (bad) continue;

    for (const [term, definition] of fileDefs) {
      const earlier = definitions.get(term);
      if (earlier) {
        findings.push({
          severity: "warning",
          component: "glossary",
          message: `glossary term '${term}' in ${p} overrides ${earlier.file}`,
        });
      }
      definitions.set(term, { definition, file: p });
    }
  }

  return { configured: true, definitions, findings };
}
