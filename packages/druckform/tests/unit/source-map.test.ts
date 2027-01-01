import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { copiesOf } from "../../src/latex/child-lines.js";
import { composeDocument } from "../../src/latex/composer.js";
import { parseDocument } from "../../src/parse/parser.js";
import type { ResolvedTemplate, StyleConfig, Visibility } from "../../src/sdk/types.js";
import { loadCatalog } from "../../src/template/catalog.js";
import { resolveTemplate } from "../../src/template/resolver.js";
import { writeFiles } from "../helpers/temp-kit.js";

let root: string;
let template: ResolvedTemplate;

const component = (name: string, render: string) => `import { z } from "zod";
export const schema = z.object({});
export const meta = { name: "${name}", description: "D", acceptsChildren: true };
export const render = (_p, children) => ${render};
`;

beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-source-map-")));
  writeFiles(root, {
    "t/acme/template.yaml": "name: acme\nextends: base\n",
    "t/acme/components/twice.ts": component(
      "twice",
      '"BEGIN\\n" + children + "\\nMIDDLE\\n" + children + "\\nEND"',
    ),
    "t/acme/components/inbraces.ts": component(
      "inbraces",
      '"BEGIN\\n\\\\emph{" + children + "}\\nEND"',
    ),
    "t/acme/components/omits.ts": component("omits", '"BEGIN\\nEND"'),
    "t/acme/components/changes.ts": component(
      "changes",
      '"BEGIN\\n" + children.replaceAll("\\n", "\\n  ") + "\\nEND"',
    ),
    "t/acme/components/sametext.ts": component(
      "sametext",
      '"\\\\begin{x}{Same}\\n" + children + "\\n\\\\end{x}"',
    ),
  });
  const catalog = loadCatalog({ userTemplatesDir: path.join(root, "t") });
  template = await resolveTemplate("acme", catalog.templates);
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** Where the lines of the LaTeX of `markdown` come from, as `component line [file]`. */
function places(markdown: string, files: Record<string, string> = {}, visibility?: Visibility) {
  writeFiles(root, { "doc.md": markdown, ...files });
  const doc = parseDocument(path.join(root, "doc.md"));
  const style = template.style as StyleConfig;
  const { tex, sourceMap } = composeDocument(
    doc,
    template,
    style,
    new Map(),
    root,
    root,
    visibility,
  );
  const lines = tex.split("\n");
  const place = (line: number) => {
    const entry = sourceMap.get(line);
    if (!entry) return undefined;
    const file = entry.sourceFile ? path.relative(root, entry.sourceFile) : "";
    return `${entry.componentName} ${entry.sourceLine ?? ""} ${file}`.trim();
  };
  // No line of the text is without a place.
  const gaps = lines.filter((l, i) => l !== "" && !sourceMap.has(i + 1));
  expect(gaps).toEqual([]);
  /** The places of every line of the text that contains `text`. */
  return (text: string) => {
    const body = lines.indexOf("\\begin{document}");
    return lines.flatMap((l, i) => (i > body && l.includes(text) ? [place(i + 1)] : []));
  };
}

const raw = (latex: string) => `:::raw{format=latex}\n${latex}\n:::`;
const NOTE = ":::note{title=T}\n";

describe("the place of a mistake inside a component", () => {
  it("is a raw block of one line", () => {
    const at = places(`One\n\n${NOTE}Inside\n\n${raw("\\oops")}\n:::\n\nAfter`);
    expect(at("\\oops")).toEqual(["raw 6 doc.md"]);
    expect(at("Inside")).toEqual(["text 4 doc.md"]);
    expect(at("After")).toEqual(["text 11 doc.md"]);
  });

  it("is the last line of a longer raw block", () => {
    const at = places(`One\n\n${NOTE}Inside\n\n${raw("a\nb\nc\n\\oops")}\n:::\n\nAfter`);
    expect(at("\\oops")).toEqual(["raw 6 doc.md"]);
    expect(at("After")).toEqual(["text 14 doc.md"]);
  });

  it("is a stray end of an environment in a raw block", () => {
    const at = places(`One\n\n${NOTE}Inside\n\n${raw("\\end{center}")}\n:::\n\nAfter`);
    expect(at("\\end{center}")).toEqual(["raw 6 doc.md"]);
  });

  it("is a raw block two levels deep", () => {
    const text = `One\n\n::::landscape\nOuter\n\n${NOTE}Inner\n${raw("\\begin{itemize}\n\\item a")}\n:::\n\nRest\n::::\n\nAfter`;
    const at = places(text);
    expect(at("\\begin{itemize}")).toEqual(["raw 8 doc.md"]);
    expect(at("\\item a")).toEqual(["raw 8 doc.md"]);
    expect(at("Outer")).toEqual(["text 4 doc.md"]);
    expect(at("Inner")).toEqual(["text 7 doc.md"]);
    expect(at("Rest")).toEqual(["text 14 doc.md"]);
    expect(at("After")).toEqual(["text 17 doc.md"]);
    expect(at("{landscape}")).toEqual(["landscape 3 doc.md", "landscape 3 doc.md"]);
  });

  it("is in an included file", () => {
    const at = places(`One\n\n${NOTE}::include[part.md]\n:::\n\nAfter`, {
      "part.md": `Part\n\n${raw("\\oops")}\n\nEnd of part\n`,
    });
    expect(at("\\oops")).toEqual(["raw 3 part.md"]);
    expect(at("End of part")).toEqual(["text 7 part.md"]);
    expect(at("After")).toEqual(["text 7 doc.md"]);
  });

  it("is the component itself for what it prints around its content", () => {
    const at = places(`One\n\n:::twice\nInside\n:::`);
    expect(at("BEGIN")).toEqual(["twice 3 doc.md"]);
    expect(at("MIDDLE")).toEqual(["twice 3 doc.md"]);
    expect(at("END")).toEqual(["twice 3 doc.md"]);
    expect(at("Inside")).toEqual(["text 4 doc.md", "text 4 doc.md"]);
  });

  it("is found when the component prints something on the same line", () => {
    const at = places(`:::inbraces\n${raw("a\n\\oops")}\n:::\n\nAfter`);
    expect(at("\\emph{a")).toEqual(["raw 2 doc.md"]);
    expect(at("\\oops}")).toEqual(["raw 2 doc.md"]);
    expect(at("BEGIN")).toEqual(["inbraces 1 doc.md"]);
    expect(at("END")).toEqual(["inbraces 1 doc.md"]);
    expect(at("After")).toEqual(["text 8 doc.md"]);
  });

  it("is not confused by the same text in what the component prints", () => {
    const at = places(":::sametext\nSame\n:::");
    expect(at("Same")).toEqual(["sametext 1 doc.md", "text 2 doc.md"]);
  });

  it.each(["omits", "changes", "list-of-figures"])(
    "is the component when %s leaves out or changes its content",
    (name) => {
      const at = places(`One\n\n:::${name}\n${raw("a\n\\oops\nb\nc")}\n:::\n\nAfter\n\nLast`);
      for (const place of at("\\oops")) expect(place).toBe(`${name} 3 doc.md`);
      if (name === "list-of-figures") {
        expect(at("\\listoffigures")).toEqual(["list-of-figures 3 doc.md"]);
      } else expect(at("BEGIN")).toEqual([`${name} 3 doc.md`]);
      expect(at("After")).toEqual(["text 12 doc.md"]);
      expect(at("Last")).toEqual(["text 12 doc.md"]);
    },
  );

  it.each(["", "::todo[x]", ":::raw{format=html}\nx\n:::"])(
    "is not moved by content that prints nothing: %j",
    (content) => {
      const at = places(`${NOTE}${content}\n:::\n\n${raw("\\oops")}`);
      const line = content.split("\n").length + 4;
      expect(at("\\oops")).toEqual([`raw ${line} doc.md`]);
    },
  );

  it("is not moved by blocks that print nothing, or by the marker of a draft", () => {
    const at = places(`::todo[x]\n\nOne\n\n::include[empty.md]\n\n${raw("\\oops")}`, {
      "empty.md": "",
    });
    expect(at("\\oops")).toEqual(["raw 7 doc.md"]);
    const draft = `:::draft{note=N}\n${raw("\\oops")}\n:::\n\nAfter`;
    const inside = places(draft, {}, { profile: "internal", includeDrafts: true });
    expect(inside("\\oops")).toEqual(["raw 2 doc.md"]);
    expect(inside("After")).toEqual(["text 7 doc.md"]);
    expect(inside("TodoBox")).toEqual(["draft 1 doc.md"]);
  });

  it("is right below a heading and a labelled figure, and for inline components", () => {
    const text = `# Head {#h}\n\nText :badge[x]\n\n:::figure{src=a.png caption=C id=f}\n:::\n\n${raw("\\oops")}`;
    const at = places(text);
    expect(at("\\badge").concat(at("[\\,x"))).toEqual(["text 1 doc.md"]);
    expect(at("\\label{fig:f}")).toEqual(["figure 5 doc.md"]);
    expect(at("\\oops")).toEqual(["raw 8 doc.md"]);
  });
});

describe("copiesOf", () => {
  it.each([
    ["nothing for no content", "a\nb", "", []],
    ["nothing when it is not there", "a\nb", "c", []],
    ["the line it starts in", "x\n{a\nb}\ny", "a\nb", [1]],
    ["every copy", "x\na\ny\na", "a", [1, 3]],
    ["whole lines before parts of lines", "\\begin{a}\na\n\\end{a}", "a", [1]],
    ["two copies in a row that could overlap", "a\na\na\na", "a\na", [0, 2]],
    ["a copy that overlaps one inside a line", "{a\na\na\n}", "a\na", [1]],
    [
      "an empty paragraph after the same command",
      "\\small\\par\n\\par\n\\par\n\\end{x}",
      "\\par\n\\par",
      [1],
    ],
  ])("finds %s", (_, latex, children, lines) => {
    expect(copiesOf(latex, children)).toEqual(lines);
  });
});
