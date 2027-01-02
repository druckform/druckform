import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeDocument } from "../../src/latex/composer.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import { escapeTeX } from "../../src/sdk/tex.js";
import type { ResolvedTemplate, StyleConfig } from "../../src/sdk/types.js";
import { loadCatalog } from "../../src/template/catalog.js";
import { resolveTemplate } from "../../src/template/resolver.js";
import { writeFiles } from "../helpers/temp-kit.js";

/** Each has a meaning in the replacement text of JavaScript's `replace`. */
const PATTERNS = ["$$", "$&", "$`", "$'", "$1"];
const PLAIN = "QXQ";
const FENCE = "```mermaid\ngraph TD; A-->B\n```";

let root: string;
let template: ResolvedTemplate;

beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-literal-")));
  writeFiles(root, {
    "acme/template.yaml": "name: acme\nextends: base\n",
    "acme/components/document.component.yaml": [
      "name: document",
      "description: D",
      "params: {}",
      "emits: |",
      "  {{stylePreamble}}",
      "  {{componentPreamble}}",
      "  \\begin{document}",
      "  <{{fm.layout}}>{{part.head}}",
      "  {{body}}",
      "  {{fm.subject}}",
      "  \\end{document}",
      "",
    ].join("\n"),
    "acme/components/head.component.yaml":
      "name: head\ndescription: H\nform: part\nemits: '({{fm.part}})'\n",
    "acme/components/stamp.component.yaml": [
      "name: stamp",
      "description: S",
      "params:",
      "  first: { type: string, default: '' }",
      "  second: { type: string, default: SECOND }",
      "slots: { children: true }",
      "preamble: '%{{body}} $$'",
      "emits: '<{{first}}|{{children}}|{{second}}|{{fm.subject}}>'",
      "",
    ].join("\n"),
  });
  template = await resolveTemplate("acme", loadCatalog({ userTemplatesDir: root }).templates);
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

function compose(markdown: string, pdfPath?: string): string {
  const diagrams = new Map(pdfPath === undefined ? [] : [[FENCE, { pdfPath }]]);
  const style = template.style as StyleConfig;
  return composeDocument(parseMarkdownString(markdown), template, style, diagrams, root, root).tex;
}

/** A document with `text` at the top and a paragraph after it. */
const doc = (text: string, frontmatter = "subject: SUBJECT") =>
  `---\n${frontmatter}\n---\n\n${text}\n\nLast paragraph\n`;
/** As a quoted YAML value. */
const yaml = (text: string) => `'${text.replaceAll("'", "''")}'`;

const literal = (text: string) => text;

describe("text that looks like a replacement pattern is printed as written", () => {
  it.each<[string, (text: string) => string, (text: string) => string]>([
    ["the body", (t) => doc(`Cost: 5${t}s`), escapeTeX],
    ["a heading", (t) => doc(`# Cost ${t}s`), escapeTeX],
    ["a table cell", (t) => doc(`| a |\n|---|\n| x${t}s |`), escapeTeX],
    ["inline code", (t) => doc(`\`\`a ${t}s b\`\``), escapeTeX],
    ["a code block", (t) => doc(`\`\`\`text\na ${t}s\n\`\`\``), literal],
    ["raw LaTeX", (t) => doc(`:::raw{format=latex}\na ${t}s\n:::`), literal],
    ["the param of a callout", (t) => doc(`:::note{title="A ${t}s"}\nx\n:::`), escapeTeX],
    ["the content of a callout", (t) => doc(`:::note{title=A}\nx ${t}s\n:::`), escapeTeX],
    ["the param of a YAML component", (t) => doc(`:::stamp{first="A ${t}s"}\nx\n:::`), escapeTeX],
    ["the content of a YAML component", (t) => doc(`:::stamp\nx ${t}s\n:::`), escapeTeX],
    [
      "raw LaTeX in a YAML component",
      (t) => doc(`::::stamp\n:::raw{format=latex}\na ${t}s\n:::\n::::`),
      literal,
    ],
    ["frontmatter in a YAML layout", (t) => doc("x", `layout: ${yaml(t)}`), escapeTeX],
    ["frontmatter in a YAML part", (t) => doc("x", `part: ${yaml(t)}`), escapeTeX],
  ])("in %s", (_, markdown, printed) => {
    const plain = compose(markdown(PLAIN));
    expect(plain).toContain(PLAIN);
    for (const pattern of PATTERNS) {
      const tex = compose(markdown(pattern));
      expect(tex, pattern).toBe(plain.replaceAll(PLAIN, () => printed(pattern)));
      expect(tex.split("Last paragraph"), pattern).toHaveLength(2);
    }
  });

  it.each(PATTERNS)("in the path of a diagram: %s", (pattern) => {
    const pdf = `/tmp/a${pattern}b/m.pdf`;
    expect(compose(doc(FENCE), pdf)).toContain(`keepaspectratio]{${pdf}}\\end{center}`);
  });

  it("in the preamble of a component", () => {
    expect(compose(doc("x"))).toContain("%{{body}} $$\n");
  });
});

describe("text that looks like a slot or a marker is printed as written", () => {
  it("in raw LaTeX inside a YAML component", () => {
    const slots = "{{fm.subject}} {{children}} {{second}} {{body}} DRUCKFORM_BODY";
    const tex = compose(doc(`::::stamp\n:::raw{format=latex}\n${slots}\n:::\n::::`));
    expect(tex).toContain(slots);
    expect(tex).toContain("|SECOND|SUBJECT>");
  });

  it.each(["{{children}}", "{{fm.subject}}", "{{second}}", "{{body}}", "DRUCKFORM_BODY"])(
    "in text, content and frontmatter: %s",
    (slot) => {
      const tex = compose(
        doc(
          `Text ${slot}\n\n:::stamp\nx ${slot}\n:::`,
          `subject: SUBJECT\nlayout: ${yaml(slot)}\npart: ${yaml(slot)}`,
        ),
      );
      const printed = escapeTeX(slot);
      expect(tex).toContain(`<${printed}>(${printed})\n`);
      expect(tex).toContain(`Text ${printed}\n`);
      expect(tex).toContain(`<|x ${printed}`);
      expect(tex).toContain("|SECOND|SUBJECT>");
    },
  );

  it("when it is the stand-in for a diagram", () => {
    const tex = compose(doc(`Text DRUCKFORMDIAGRAM0END\n\n${FENCE}`), "/tmp/m.pdf");
    expect(tex).toContain("Text DRUCKFORMDIAGRAM0END\n");
    expect(tex.split("/tmp/m.pdf")).toHaveLength(2);
  });
});
