import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { composeDocument } from "../../src/latex/composer.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import { visibilityFindings } from "../../src/parse/visibility-findings.js";
import { filterVisible } from "../../src/parse/visibility.js";
import type {
  ProfileInfo,
  ResolvedTemplate,
  StyleConfig,
  Visibility,
} from "../../src/sdk/types.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

// Directive syntax inside fenced code is literal text and must not change visibility.
const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const style: StyleConfig = { $schema: "style-v1", tokens: { colors: { accent: "#111111" } } };
const client: Visibility = { profile: "client", includeDrafts: false };
const internal: Visibility = { profile: "internal", includeDrafts: false };
const clientProfile: ProfileInfo = {
  name: "client",
  source: "default",
  includeDrafts: false,
  draftsSource: "default",
};
let report: ResolvedTemplate;

beforeAll(async () => {
  report = await resolveTemplate("report", loadAllTemplates(BUNDLED, undefined));
});

function body(md: string, v: Visibility = client): string {
  const doc = parseMarkdownString(md);
  const filtered = { ...doc, nodes: filterVisible(doc.nodes, v) };
  const tex = composeDocument(filtered, report, style, new Map(), "/a", undefined, v).tex;
  return tex.slice(tex.indexOf("\\begin{document}"));
}

function findings(md: string) {
  return visibilityFindings(parseMarkdownString(md), clientProfile, {
    checkTodos: true,
    severity: "error",
  });
}

describe("directive lines inside fenced code", () => {
  it("does not close a hidden container at a ::: line inside a fence", () => {
    const md = ":::internal\n```\n:::\n```\nFENCESECRET\n:::\n\nPublic";
    const b = body(md);
    expect(b).not.toContain("FENCESECRET");
    expect(b).toContain("Public");
    expect(body(md, internal)).toContain("FENCESECRET");
  });

  it("keeps a fenced :::internal example as literal code", () => {
    const md = "~~~md\n:::internal\nEXAMPLEBODY\n:::\n~~~\n";
    const b = body(md);
    expect(b).toContain("EXAMPLEBODY");
    expect(b).toContain(":::internal");
  });

  it("keeps a fenced ::todo leaf as literal text and does not report it", () => {
    const md = "```\n::todo[LITERAL]\n```\n";
    expect(body(md)).toContain("::todo[LITERAL]");
    expect(findings(md)).toEqual([]);
  });
});
