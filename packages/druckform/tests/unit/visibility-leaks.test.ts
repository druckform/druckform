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

// Regression tests: internal content must never reach a client render unasked.
const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const FIXTURES = path.resolve(import.meta.dirname, "../fixtures/templates");
const style: StyleConfig = {
  $schema: "style-v1",
  tokens: { colors: { accent: "#111111", todo: "#F5C518" } },
};
const client: Visibility = { profile: "client", includeDrafts: false };
const internal: Visibility = { profile: "internal", includeDrafts: false };
const clientProfile = (includeDrafts = false): ProfileInfo => ({
  name: "client",
  source: "default",
  includeDrafts,
  draftsSource: "default",
});
const internalProfile: ProfileInfo = { ...clientProfile(), name: "internal" };
let report: ResolvedTemplate;
let tpl: ResolvedTemplate;

beforeAll(async () => {
  const all = loadAllTemplates(BUNDLED, FIXTURES);
  report = await resolveTemplate("report", all);
  tpl = await resolveTemplate("aliasvis", all);
});

/** Body of the composed document, filtered as the render path does. */
function body(md: string, template: ResolvedTemplate, v: Visibility = client): string {
  const doc = parseMarkdownString(md);
  const filtered = { ...doc, nodes: filterVisible(doc.nodes, v, template.components) };
  const tex = composeDocument(filtered, template, style, new Map(), "/a", undefined, v).tex;
  return tex.slice(tex.indexOf("\\begin{document}"));
}

/** Body composed from the unfiltered tree: the composer must not leak on its own. */
function bodyUnfiltered(md: string, template: ResolvedTemplate, v: Visibility = client): string {
  const tex = composeDocument(
    parseMarkdownString(md),
    template,
    style,
    new Map(),
    "/a",
    undefined,
    v,
  ).tex;
  return tex.slice(tex.indexOf("\\begin{document}"));
}

function findings(md: string, template: ResolvedTemplate, p: ProfileInfo = clientProfile()) {
  return visibilityFindings(parseMarkdownString(md), p, {
    checkTodos: true,
    severity: "error",
    components: template.components,
  });
}

describe("C1: block and leaf todos", () => {
  const leaf = "Public\n\n::todo[LEAFSECRET]{who=ana}\n";
  const container = "Public\n\n:::todo{who=bo}\nBLOCKSECRET\n:::\n";

  it("drops a leaf todo in client and renders it in internal", () => {
    expect(body(leaf, report)).not.toContain("LEAFSECRET");
    expect(bodyUnfiltered(leaf, report)).not.toContain("LEAFSECRET");
    expect(body(leaf, report)).toContain("Public");
    expect(body(leaf, report, internal)).toContain("LEAFSECRET");
  });

  it("drops a container todo in client and renders it in internal", () => {
    expect(body(container, report)).not.toContain("BLOCKSECRET");
    expect(bodyUnfiltered(container, report)).not.toContain("BLOCKSECRET");
    expect(body(container, report, internal)).toContain("BLOCKSECRET");
  });

  it("reports leaf and container todos in client, including hidden ones", () => {
    expect(findings(leaf, report)).toEqual([
      {
        severity: "error",
        component: "todo",
        message: "open todo: LEAFSECRET (ana)",
        line: 3,
      },
    ]);
    expect(findings(container, report)).toEqual([
      { severity: "error", component: "todo", message: "open todo: BLOCKSECRET (bo)", line: 3 },
    ]);
    const hidden = ":::internal\n::todo[deep]\n:::\n";
    expect(findings(hidden, report).map((f) => f.message)).toEqual(["open todo: deep"]);
    expect(findings(leaf, report, internalProfile)).toEqual([]);
  });
});

describe("I2: aliases of todo", () => {
  const inline = "Public :task[ALIASSECRET]{who=x} end";

  it("drops an inline todo alias in client", () => {
    expect(body(inline, tpl)).not.toContain("ALIASSECRET");
    expect(body(inline, tpl)).toContain("Public");
    expect(body(inline, tpl, internal)).toContain("ALIASSECRET");
  });

  it("drops leaf and container todo aliases in client", () => {
    expect(body("::task[LEAFALIAS]\n", tpl)).not.toContain("LEAFALIAS");
    expect(bodyUnfiltered(":::task\nBLOCKALIAS\n:::\n", tpl)).not.toContain("BLOCKALIAS");
    expect(body(":::task\nBLOCKALIAS\n:::\n", tpl, internal)).toContain("BLOCKALIAS");
  });

  it("reports todo aliases in client", () => {
    expect(findings(inline, tpl)).toEqual([
      { severity: "error", component: "todo", message: "open todo: ALIASSECRET (x)", line: 1 },
    ]);
    expect(findings("::task[leafy]\n", tpl).map((f) => f.message)).toEqual(["open todo: leafy"]);
  });

  it("renders a todo-summary alias as nothing in client", () => {
    expect(body("::tasklist\n", tpl)).not.toContain("\\@starttoc{tdo}");
    expect(body("::tasklist\n", tpl, internal)).toContain("\\@starttoc{tdo}");
  });
});

describe("I3: engine attributes from alias defaults", () => {
  it("hides a block whose alias defaults set audience=internal", () => {
    const md = ':::privatenote{title="T"}\nDEFAULTSECRET\n:::\n\nPublic';
    expect(body(md, tpl)).not.toContain("DEFAULTSECRET");
    expect(bodyUnfiltered(md, tpl)).not.toContain("DEFAULTSECRET");
    expect(body(md, tpl)).toContain("Public");
    expect(body(md, tpl, internal)).toContain("DEFAULTSECRET");
  });

  it("lets explicit block params override defaulted engine attributes", () => {
    const md = ':::privatenote{title="T" audience=all}\nSHARED\n:::';
    expect(body(md, tpl)).toContain("SHARED");
  });

  it("hides a block whose alias defaults set draft", () => {
    const md = ':::wip{title="T"}\nDRAFTSECRET\n:::';
    expect(body(md, tpl)).not.toContain("DRAFTSECRET");
    expect(body(md, tpl, { profile: "client", includeDrafts: true })).toContain("DRAFTSECRET");
    expect(body(':::wip{title="T" draft=false}\nFINAL\n:::', tpl)).toContain("FINAL");
  });

  it("hides an inline directive whose alias defaults set audience=internal", () => {
    const md = "Public :privatebadge[INLINESECRET] end";
    expect(body(md, tpl)).not.toContain("INLINESECRET");
    expect(body(md, tpl, internal)).toContain("INLINESECRET");
  });

  it("never passes a defaulted engine attribute to the component", () => {
    expect(body(":::spyall\nhi\n:::", tpl, internal)).toContain("KEYS=label\n");
  });

  it("reports client drafts that come from alias defaults", () => {
    const f = visibilityFindings(
      parseMarkdownString(':::wip{title="T"}\nx\n:::\n'),
      clientProfile(true),
      {
        checkTodos: true,
        severity: "error",
        components: tpl.components,
      },
    );
    expect(f.map((x) => x.component)).toEqual(["draft"]);
  });
});
