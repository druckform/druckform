import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { composeDocument } from "../../src/latex/composer.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import { filterVisible } from "../../src/parse/visibility.js";
import type { ResolvedTemplate, StyleConfig, Visibility } from "../../src/sdk/types.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
const style: StyleConfig = {
  $schema: "style-v1",
  tokens: { colors: { accent: "#111111", todo: "#F5C518" } },
};
const client: Visibility = { profile: "client", includeDrafts: false };
const internal: Visibility = { profile: "internal", includeDrafts: false };
const internalDrafts: Visibility = { profile: "internal", includeDrafts: true };
const clientDrafts: Visibility = { profile: "client", includeDrafts: true };
let report: ResolvedTemplate;

beforeAll(async () => {
  report = await resolveTemplate("report", loadAllTemplates(BUNDLED, undefined));
});

function compose(md: string, v: Visibility): string {
  const doc = parseMarkdownString(md);
  const filtered = { ...doc, nodes: filterVisible(doc.nodes, v) };
  return composeDocument(filtered, report, style, new Map(), "/a", undefined, v).tex;
}

/** Only the document body, so preamble definitions do not count. */
function body(tex: string): string {
  return tex.slice(tex.indexOf("\\begin{document}"));
}

describe("todo", () => {
  const src = "Check :todo[the **numbers**]{who=ana} now";

  it("renders a todo box in the internal profile", () => {
    expect(compose(src, internal)).toContain("\\druckTodoBox{ana}{the \\textbf{numbers}}");
  });

  it("drops a todo in the client profile", () => {
    const tex = body(compose(src, client));
    expect(tex).not.toContain("\\druckTodoBox");
    expect(tex).not.toContain("numbers");
  });
});

describe("todo-summary", () => {
  it("lists todos in the internal profile", () => {
    expect(compose("::todo-summary", internal)).toContain("\\@starttoc{tdo}");
  });

  it("renders nothing in the client profile", () => {
    const tex = body(compose("::todo-summary", client));
    expect(tex).not.toContain("\\@starttoc{tdo}");
    expect(tex).not.toContain("\\druckTodoSummaryTitle");
  });
});

describe("draft note", () => {
  const src = ':::draft{note="verify figures"}\nBody\n:::';

  it("precedes the draft body in internal with drafts included", () => {
    const tex = body(compose(src, internalDrafts));
    expect(tex).toContain("\\druckTodoBox{draft}{verify figures}");
    expect(tex.indexOf("\\druckTodoBox{draft}")).toBeLessThan(tex.indexOf("Body"));
  });

  it("shows no marker in client with drafts included", () => {
    const tex = body(compose(src, clientDrafts));
    expect(tex).toContain("Body");
    expect(tex).not.toContain("\\druckTodoBox");
  });

  it("shows neither without drafts", () => {
    const tex = body(compose(src, internal));
    expect(tex).not.toContain("Body");
    expect(tex).not.toContain("\\druckTodoBox");
  });
});

describe("todo robustness", () => {
  it("defines the box as a robust command with a PDF-string alternative", () => {
    const tex = compose("x :todo[a]", internal);
    expect(tex).toContain("\\DeclareRobustCommand{\\druckTodoBox}");
    expect(tex).toContain("\\texorpdfstring");
    expect(tex).toContain("\\newif\\ifdruckTodoQuiet");
    expect(tex).toContain("\\ifdruckTodoQuiet\\else");
  });

  it("keeps the box inside a heading's argument and escapes special characters", () => {
    const tex = body(compose("# Plan :todo[check scope]{who=ana}", internal));
    expect(tex).toContain("Plan \\druckTodoBox{ana}{check scope}");
    const odd = body(compose(':todo[fix `x_y`]{who="a_b & c"}', internal));
    expect(odd).toContain("\\druckTodoBox{a\\_b \\& c}{fix \\texttt{x\\_y}}");
  });
});
