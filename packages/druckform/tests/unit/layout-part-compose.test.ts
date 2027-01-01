import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { KitUse } from "../../src/kit/use.js";
import { composeDocument } from "../../src/latex/composer.js";
import { mapErrors, summarizeFinding } from "../../src/latex/error-mapper.js";
import { parseMarkdownString } from "../../src/parse/parser.js";
import { Sandbox } from "../../src/sandbox/sandbox.js";
import type { ResolvedTemplate, StyleConfig } from "../../src/sdk/types.js";
import { BUNDLED_TEMPLATES_DIR, loadCatalog } from "../../src/template/catalog.js";
import { resolveTemplate } from "../../src/template/resolver.js";
import { componentYaml, writeFiles, writeKit } from "../helpers/temp-kit.js";

let root: string;
const sandboxes: Sandbox[] = [];

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-part-compose-")));
});
afterEach(() => {
  for (const s of sandboxes.splice(0)) s.close();
  fs.rmSync(root, { recursive: true, force: true });
});

/** A YAML page layout with `middle` between the start of the document and the body. */
function layoutYaml(middle: string): string {
  return [
    "name: document",
    "description: D",
    "params: {}",
    "emits: |",
    "  {{stylePreamble}}",
    "  {{componentPreamble}}",
    "  \\begin{document}",
    `  ${middle}`,
    "  {{body}}",
    "  \\end{document}",
    "",
  ].join("\n");
}

/** A TypeScript page layout that prints `expression` before the body, after `setup`. */
function layoutTs(expression: string, setup = ""): string {
  return `import { z } from "zod";
export const schema = z.object({});
export const meta = { name: "document", description: "D", acceptsChildren: true };
export const render = (_p, _c, ctx, element) => {
  ${setup}
  return [
    element.stylePreamble,
    element.componentPreamble,
    "\\\\begin{document}",
    ${expression},
    "DRUCKFORM_BODY",
    "\\\\end{document}",
  ].join("\\n");
};
`;
}

/** A YAML part that prints `latex`. */
function partYaml(name: string, latex: string, extra = ""): string {
  return `name: ${name}\ndescription: ${name}\nform: part\n${extra}emits: |-\n  ${latex}\n`;
}

/** A TypeScript part whose render is `render`. */
function partTs(render: string, before = ""): string {
  return `import { z } from "zod";
${before}
export const schema = z.object({});
export const meta = { name: "letterhead", description: "L", form: "part", acceptsChildren: false };
export const render = ${render};
`;
}

/** Writes templates: `<template>/<file>` → content. `base` is extended unless the file says more. */
function templates(files: Record<string, string>): void {
  const all: Record<string, string> = {};
  for (const [file, content] of Object.entries(files)) {
    const name = file.split("/")[0] ?? "";
    all[`templates/${name}/template.yaml`] ??= `name: ${name}\nextends: base\n`;
    all[`templates/${file}`] = content;
  }
  writeFiles(root, all);
}

type Where = "in this process" | "in a restricted process";

/** Resolves `template`, its code running in this process or as a user's in a process of its own. */
async function resolve(
  template: string,
  where: Where = "in this process",
  use: KitUse[] = [],
): Promise<ResolvedTemplate> {
  const dir = path.join(root, "templates");
  const catalog = loadCatalog({ userTemplatesDir: dir, kitDirs: [path.join(root, "kits")] });
  const sandbox = new Sandbox({
    bundledDirs: [BUNDLED_TEMPLATES_DIR, ...(where === "in this process" ? [dir] : [])],
    kits: [...catalog.kits.values()],
    userTemplatesDir: dir,
    mode: "none",
  });
  sandboxes.push(sandbox);
  return resolveTemplate(template, catalog.templates, { kits: catalog.kits, use, sandbox });
}

function compose(template: ResolvedTemplate, markdown = "Body text") {
  const doc = parseMarkdownString(markdown);
  return composeDocument(doc, template, template.style as StyleConfig, new Map(), root, root);
}

async function tex(template: string, where?: Where, markdown?: string): Promise<string> {
  return compose(await resolve(template, where), markdown).tex;
}

const EVERYWHERE: Where[] = ["in this process", "in a restricted process"];

describe("placing parts", () => {
  it.each(EVERYWHERE)("passes every part to a TypeScript layout %s", async (where) => {
    templates({
      "acme/components/document.ts": layoutTs(
        '"[" + element.parts.letterhead + element.parts.footer + "]" + Object.keys(element.parts)',
      ),
      "acme/components/letterhead.component.yaml": partYaml("letterhead", "\\textbf{Head}"),
      "acme/components/footer.component.yaml": partYaml("footer", "\\textit{Foot}"),
    });
    const out = await tex("acme", where);
    expect(out).toContain("[\\textbf{Head}\\textit{Foot}]");
    expect(out).toMatch(/\](footer,letterhead|letterhead,footer)\n/);
  });

  it.each(["{{part.letterhead}}", "{{ part.letterhead }}"])(
    "fills %s in a YAML layout with raw LaTeX",
    async (slot) => {
      // `$$` and `$&` have a meaning in a replacement text of JavaScript.
      const latex = "\\hbox{$$x$$ $& {{body}}}";
      templates({
        "acme/components/document.component.yaml": layoutYaml(`<${slot}>`),
        "acme/components/letterhead.component.yaml": partYaml("letterhead", latex),
      });
      const out = await tex("acme");
      expect(out).toContain(`<${latex}>\nBody text`);
    },
  );

  it("leaves {{part.x}} alone in other components", async () => {
    templates({
      "acme/components/stamp.component.yaml":
        'name: stamp\ndescription: S\nparams: {}\nemits: "<{{ part.letterhead }}>"\n',
      "acme/components/letterhead.component.yaml": partYaml("letterhead", "HEAD"),
    });
    expect(await tex("acme", undefined, ":::stamp\n:::")).toContain("<{{ part.letterhead }}>");
  });

  it("gives a template without parts an empty object", async () => {
    templates({
      "acme/components/document.ts": layoutTs('"[" + JSON.stringify(element.parts) + "]"'),
    });
    expect(await tex("acme")).toContain("[{}]");
  });

  it("does not change a template whose layout places no part", async () => {
    templates({
      "plain/template.yaml": "name: plain\nextends: base\n",
      "acme/components/letterhead.component.yaml": partYaml("letterhead", "HEAD"),
    });
    const markdown = "---\ntitle: T\ntoc: true\n---\n\n# A\n\n- b";
    expect(await tex("acme", undefined, markdown)).toBe(await tex("plain", undefined, markdown));
  });
});

describe("rendering a part", () => {
  it.each(EVERYWHERE)("gives it the frontmatter with defaults, %s", async (where) => {
    templates({
      "acme/template.yaml":
        "name: acme\nextends: base\nfrontmatter: { email: { default: a_b@acme.test } }\n",
      "acme/components/document.component.yaml": layoutYaml("{{part.letterhead}}{{part.footer}}"),
      "acme/components/letterhead.ts": partTs(
        '(p, c, ctx, element) => JSON.stringify([p, c, element === undefined]) + ctx.frontmatter.email + "/" + ctx.frontmatter.phone',
      ),
      "acme/components/footer.component.yaml": partYaml("footer", "<{{fm.email}} {{fm.phone}}>"),
    });
    const out = await tex("acme", where, "---\nphone: '12'\n---\n\nText");
    expect(out).toContain('[{},"",true]a_b@acme.test/12<a\\_b@acme.test 12>');
  });

  it.each(EVERYWHERE)("gives it the files of its own template, %s", async (where) => {
    templates({
      "parent/components/document.ts": layoutTs("element.parts.letterhead"),
      "parent/components/letterhead.component.yaml": partYaml("letterhead", "PARENT"),
      "parent/logo.pdf": "parent",
      "child/template.yaml": "name: child\nextends: parent\n",
      "child/components/letterhead.ts": partTs('(p, c, ctx) => "<" + ctx.asset("logo.pdf") + ">"'),
      "child/logo.pdf": "child",
    });
    const { tex: out, readable } = compose(await resolve("child", where));
    const logo = path.join(root, "templates/child/logo.pdf");
    expect(out).toContain(`<${logo}>`);
    // What contained LaTeX may read.
    expect([...readable]).toContain(logo);
  });

  it("lets a template redraw one part and inherit the layout and the others", async () => {
    templates({
      "parent/components/document.component.yaml": layoutYaml("{{part.letterhead}}{{part.footer}}"),
      "parent/components/letterhead.component.yaml": partYaml("letterhead", "HEAD"),
      "parent/components/footer.component.yaml": partYaml("footer", "FOOT"),
      "child/template.yaml": "name: child\nextends: parent\n",
      "child/components/letterhead.component.yaml": partYaml("letterhead", "OWN"),
    });
    expect(await tex("parent")).toContain("HEADFOOT");
    expect(await tex("child")).toContain("OWNFOOT");
  });

  it("places the parts of a kit's template when the document gives the kit a prefix", async () => {
    writeKit(path.join(root, "kits"), "x", "@x/kit", {
      "templates/default/template.yaml": "name: t\nextends: base\n",
      "templates/default/components/document.component.yaml": layoutYaml("<{{part.letterhead}}>"),
      "templates/default/components/letterhead.component.yaml": partYaml("letterhead", "HEAD"),
      "components/stamp.component.yaml": componentYaml("stamp"),
    });
    const resolved = await resolve("@x/kit", undefined, [{ kit: "@x/kit", prefix: "p" }]);
    expect(compose(resolved).tex).toContain("<HEAD>");
  });

  it("puts its preamble into the preamble of the components", async () => {
    templates({
      "acme/components/document.ts": layoutTs(
        "element.parts.letterhead",
        'if (!element.componentPreamble.includes("\\\\newcommand{\\\\own}{}")) throw new Error("missing");',
      ),
      "acme/components/letterhead.component.yaml": partYaml(
        "letterhead",
        "\\own",
        'preamble: "\\\\newcommand{\\\\own}{}"\n',
      ),
    });
    const out = await tex("acme");
    expect(out.indexOf("\\newcommand{\\own}{}")).toBeLessThan(out.indexOf("\\begin{document}"));
  });

  it("happens once, however often the layout places it", async () => {
    templates({
      "acme/components/document.component.yaml": layoutYaml(
        "{{part.letterhead}}{{part.letterhead}}",
      ),
      "acme/components/letterhead.ts": partTs('() => "N" + ++count + ";"', "let count = 0;"),
    });
    expect(await tex("acme")).toContain("\nN1;N1;\n");
  });

  it.each(EVERYWHERE)("fails when it returns no text, and names the part, %s", async (where) => {
    const message = "The part 'letterhead' must return text; return \"\" to print nothing.";
    for (const value of ["undefined", "null", "7", "['x']"]) {
      templates({ "acme/components/letterhead.ts": partTs(`() => (${value})`) });
      await expect(tex("acme", where), value).rejects.toThrow(message);
    }
    templates({ "acme/components/letterhead.ts": partTs('() => ""') });
    await expect(tex("acme", where)).resolves.toContain("Body text");
  });

  it("fails when it prints the place of the body, and names the part", async () => {
    templates({
      "acme/components/document.component.yaml": layoutYaml("{{part.letterhead}}"),
      "acme/components/letterhead.component.yaml": partYaml("letterhead", "DRUCKFORM_BODY"),
    });
    await expect(tex("acme")).rejects.toThrow(/^The part 'letterhead' .*DRUCKFORM_BODY/);
  });
});

describe("a layout that uses an unknown part", () => {
  const UNKNOWN =
    "The page layout uses the part 'letterhaed', but the template has no such part. Correct the name in the page layout, or add the part to the template.";
  const LETTERHEAD = {
    "acme/components/letterhead.component.yaml": partYaml("letterhead", "HEAD"),
  };

  it("fails in YAML", async () => {
    templates({
      ...LETTERHEAD,
      "acme/components/document.component.yaml": layoutYaml("{{part.letterhaed}}"),
    });
    await expect(tex("acme")).rejects.toThrow(UNKNOWN);
  });

  it("fails in YAML for the name of a method that every object has", async () => {
    templates({
      "acme/components/document.component.yaml": layoutYaml("{{part.constructor}}"),
    });
    await expect(tex("acme")).rejects.toThrow("uses the part 'constructor'");
  });

  describe.each(EVERYWHERE)("in TypeScript %s", (where) => {
    it.each([
      ["a property", "element.parts.letterhaed", ""],
      ["destructuring", "letterhaed", "const { letterhaed } = element.parts;"],
      ["nested destructuring", "letterhaed", "const { parts: { letterhaed } } = element;"],
      ["a default value", "letterhaed", 'const { letterhaed = "" } = element.parts;'],
      ["a copy of the element", "copy.parts.letterhaed", "const copy = { ...element };"],
    ])("fails through %s", async (_, expression, setup) => {
      templates({ ...LETTERHEAD, "acme/components/document.ts": layoutTs(expression, setup) });
      await expect(tex("acme", where)).rejects.toThrow(UNKNOWN);
    });

    it("does not fail when it only asks whether the part exists", async () => {
      const setup = `const { parts } = element;
  const asked = [
    "letterhead" in parts,
    "letterhaed" in parts,
    Object.keys(parts).includes("letterhaed"),
    Object.hasOwn(parts, "letterhaed"),
    parts.hasOwnProperty("letterhaed"),
    Object.entries(parts).length,
    JSON.stringify(parts),
  ];`;
      templates({
        ...LETTERHEAD,
        "acme/components/document.ts": layoutTs('"<" + asked.join() + ">"', setup),
      });
      expect(await tex("acme", where)).toContain(
        '<true,false,false,false,false,1,{"letterhead":"HEAD"}>',
      );
    });
  });
});

describe("defaults for a part in template.yaml", () => {
  const ERROR = /'letterhead' is a part of the page layout and has no options/;
  const PART = partYaml("letterhead", "HEAD");

  it.each([
    ["with a file", "letterhead: { source: own.component.yaml, defaults: { size: big } }"],
    ["with extends", "letterhead: { extends: paper.letterhead, defaults: { size: big } }"],
    ["on their own", "letterhead: { defaults: { size: big } }"],
    [
      "with an audience",
      "letterhead: { extends: paper.letterhead, defaults: { audience: internal } }",
    ],
    ["with draft", "letterhead: { extends: paper.letterhead, defaults: { draft: 'true' } }"],
  ])("are an error %s", async (_, entry) => {
    templates({
      "paper/components/letterhead.component.yaml": PART,
      "acme/template.yaml": `name: acme\nextends: paper\ncomponents:\n  ${entry}\n`,
      "acme/own.component.yaml": PART,
    });
    await expect(resolve("acme")).rejects.toThrow(ERROR);
  });

  it("are an error for an inherited part and for an alias", async () => {
    templates({
      "acme/components/letterhead.component.yaml": PART,
      "child/template.yaml":
        "name: child\nextends: acme\ncomponents: { letterhead: { extends: acme.letterhead, defaults: { a: b } } }\n",
      "alias/template.yaml":
        "name: alias\nextends: acme\ncomponents: { head: { extends: acme.letterhead, defaults: { a: b } } }\n",
    });
    await expect(resolve("child")).rejects.toThrow(ERROR);
    await expect(resolve("alias")).rejects.toThrow(/'head' is a part of the page layout/);
  });

  it("are no error when they are empty", async () => {
    templates({
      "acme/template.yaml":
        "name: acme\nextends: base\ncomponents: { letterhead: { source: own.component.yaml, defaults: {} } }\n",
      "acme/own.component.yaml": PART,
    });
    expect((await resolve("acme")).components.letterhead?.defaults).toEqual({});
  });
});

describe("a LaTeX error outside the text", () => {
  /** What is reported when LaTeX stops with `message` at the line that contains `at`. */
  async function report(at: string, message: string) {
    templates({
      "acme/components/document.component.yaml": layoutYaml(
        "\\layoutcode{{part.letterhead}}",
      ).replace("  \\end{document}", "  \\aftercode\n  \\end{document}"),
      "acme/components/letterhead.component.yaml": partYaml(
        "letterhead",
        "\\partcode",
        'preamble: "\\\\preamblecode"\n',
      ),
    });
    const { tex: out, sourceMap } = compose(await resolve("acme"), "One\n\nTwo textcode");
    const line = out.split("\n").findIndex((l) => l.includes(at)) + 1;
    expect(line).toBeGreaterThan(0);
    return mapErrors(`error: document.tex:${line}: ${message}\n`, sourceMap, root);
  }

  it.each(["\\layoutcode", "\\partcode", "\\preamblecode", "\\aftercode", "\\end{document}"])(
    "is reported as 'document' without a line: %s",
    async (at) => {
      const findings = await report(at, "to: the line is too wide");
      expect(findings).toEqual([
        { severity: "error", component: "document", message: "to: the line is too wide" },
      ]);
      expect(summarizeFinding(findings)).toBe("document: to: the line is too wide");
    },
  );

  it("is reported with the line of a raw block and of the text after it", async () => {
    templates({ "acme/components/document.component.yaml": layoutYaml("") });
    const raw = ":::raw{format=latex}\n\\begin{itemize}\n\\item a\n:::";
    const markdown = `One\n\n${raw}\n\nTwo\n\n:::note{title=T}\n${raw}\n:::\n\nLast`;
    const { tex: out, sourceMap } = compose(await resolve("acme"), markdown);
    const lines = out.split("\n");
    /** The places of every line that is `text`. */
    const at = (text: string) =>
      lines.flatMap((l, i) => (l === text ? [sourceMap.get(i + 1)] : []));
    const place = (componentName: string, sourceLine: number) =>
      expect.objectContaining({ componentName, sourceLine });
    expect(at("\\begin{itemize}")).toEqual([place("raw", 3), place("raw", 11)]);
    expect(at("\\item a")).toEqual([place("raw", 3), place("raw", 11)]);
    expect(at("Two")).toEqual([place("text", 8)]);
    expect(at("Last")).toEqual([place("text", 17)]);
  });

  it("is still reported with its line in the text", async () => {
    expect(await report("textcode", "Oops")).toMatchObject([{ component: "text", line: 1 }]);
  });
});
