import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Most tests read the composed LaTeX instead of compiling it.
const composed = vi.hoisted(() => ({ tex: "" }));
vi.mock("../../src/latex/tectonic.js", () => ({
  runTectonic: vi.fn((texPath: string) => {
    composed.tex = fs.readFileSync(texPath, "utf8");
    return { ok: true, log: "" };
  }),
}));

import { componentsCommand } from "../../src/commands/components.js";
import { doctorCommand } from "../../src/commands/doctor.js";
import { lintCommand } from "../../src/commands/lint.js";
import { previewComponentCommand } from "../../src/commands/preview-component.js";
import { renderCommand } from "../../src/commands/render.js";
import { templatesCommand } from "../../src/commands/templates.js";
import { runTectonic } from "../../src/latex/tectonic.js";
import type {
  ComponentsContract,
  Finding,
  LintContract,
  RenderContract,
  TemplatesContract,
} from "../../src/sdk/types.js";
import { componentYaml, writeFiles, writeKit } from "../helpers/temp-kit.js";

const hasTectonic = spawnSync("tectonic", ["--version"]).status === 0;
const FIXTURE_KITS = path.resolve(import.meta.dirname, "../fixtures/kits");
const SAMPLE = "@druckform/sample-kit";
const FINDING =
  "name: finding\ndescription: A finding.\nparams: { title: { type: string, required: true } }\n" +
  'slots: { children: true }\nemits: "SAMPLEFINDING {{title}} {{children}}"\n';
const TAG =
  'name: tag\ndescription: A tag.\nform: inline\nparams: {}\nslots: { children: true }\nemits: "SAMPLETAG {{children}}"\n';

let root: string;
let kits: string;
beforeEach(() => {
  Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  root = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-use-"));
  kits = path.join(root, "kits");
  writeKit(kits, "sample", SAMPLE, {
    "components/finding.component.yaml": FINDING,
    "components/tag.component.yaml": TAG,
  });
  composed.tex = "";
});
afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
  fs.rmSync(root, { recursive: true, force: true });
});

/** Runs a command with --json and returns its output and exit code. */
async function run<T>(command: () => void | Promise<void>): Promise<{ out: T; code: number }> {
  let written = "";
  let code = 0;
  const write = vi.spyOn(process.stdout, "write").mockImplementation((s) => {
    written += String(s);
    return true;
  });
  const stopped = new Error("exit");
  const exit = vi.spyOn(process, "exit").mockImplementation((n) => {
    code = Number(n ?? 0);
    throw stopped;
  });
  try {
    await command();
  } catch (err) {
    if (err !== stopped) throw err;
  } finally {
    write.mockRestore();
    exit.mockRestore();
  }
  return { out: JSON.parse(written) as T, code };
}

function writeDoc(frontmatter: string, body: string, name = "doc.md"): string {
  writeFiles(root, { [name]: `---\n${frontmatter}\n---\n\n${body}\n` });
  return path.join(root, name);
}

interface DocOpts {
  kitDirs?: string[];
  style?: string;
  strict?: boolean;
  template?: string;
  profile?: string;
}

const lint = (file: string, o: DocOpts = {}) =>
  run<LintContract>(() =>
    lintCommand(o.template, file, o.style, true, o.strict ?? false, {
      kitDirs: o.kitDirs ?? [kits],
      ...(o.profile ? { profile: o.profile } : {}),
    }),
  );
const render = (file: string, o: DocOpts = {}) =>
  run<RenderContract>(() =>
    renderCommand(o.template, o.style, file, root, path.join(root, "out.pdf"), true, {
      kitDirs: o.kitDirs ?? [kits],
      ...(o.profile ? { profile: o.profile } : {}),
    }),
  );

const USES_FINDING = ":::finding{title=Leak}\nBody\n:::";
const HINT = `Unknown component 'finding'. It is part of ${SAMPLE}: add \`use: [sample]\`.`;

/** The one error both lint and render report for `file`. */
async function onlyError(file: string, o: DocOpts = {}): Promise<Finding> {
  const linted = await lint(file, o);
  const rendered = await render(file, o);
  expect(linted.code).toBe(1);
  expect(linted.out.ok).toBe(false);
  expect(rendered.code).toBe(1);
  expect(rendered.out).toMatchObject({ status: "error", pdf: null });
  const errors = linted.out.findings.filter((f) => f.severity === "error");
  expect(errors).toHaveLength(1);
  expect(rendered.out.error?.findings).toEqual(errors);
  expect(rendered.out.error?.summary).toBe(errors[0]?.message);
  expect(JSON.stringify([linted.out, rendered.out])).not.toMatch(/\n\s+at |\\n\s+at /);
  return errors[0] as Finding;
}

describe("a document's use:", () => {
  it.each(["use: [sample]", "use: sample", `use: ["${SAMPLE}"]`, "use: [{ kit: sample }]"])(
    "%s makes the kit's components available",
    async (use) => {
      const file = writeDoc(`template: base\n${use}`, `${USES_FINDING}\n\nAn :tag[x].`);
      expect(await lint(file)).toMatchObject({ code: 0, out: { ok: true, findings: [] } });
      expect(await render(file)).toMatchObject({ code: 0, out: { status: "ok" } });
      expect(composed.tex).toContain("SAMPLEFINDING Leak");
      expect(composed.tex).toContain("SAMPLETAG x");
    },
  );

  it("works with a template given by -t", async () => {
    const file = writeDoc("use: [sample]", USES_FINDING);
    expect((await render(file, { template: "report" })).out.status).toBe("ok");
    expect((await lint(file, { template: "report" })).out.ok).toBe(true);
  });

  it("applies a prefix", async () => {
    const file = writeDoc(
      "template: base\nuse: [{ kit: sample, prefix: c }]",
      ":::c-finding{title=Leak}\nBody\n:::",
    );
    expect((await lint(file)).out.findings).toEqual([]);
    expect((await render(file)).out.status).toBe("ok");
    expect(composed.tex).toContain("SAMPLEFINDING Leak");
  });

  it("selects a kit's template by the kit's name, without its components", async () => {
    const file = writeDoc('template: "@fixture/alpha-kit"', "Text");
    expect((await render(file, { kitDirs: [FIXTURE_KITS] })).out.status).toBe("ok");
    const other = writeDoc("title: x", ":::impact\nx\n:::", "other.md");
    const error = await onlyError(other, {
      kitDirs: [FIXTURE_KITS],
      template: "@fixture/alpha-kit/letter",
    });
    expect(error.component).toBe("impact");
  });
});

describe("errors in use:", () => {
  it.each([
    ["an unknown kit", "use: [nope]", /Kit 'nope' is not available/],
    ["an entry without kit", "use: [{ prefix: c }]", /needs 'kit'/],
    ["an unknown key", "use: [{ kit: sample, as: c }]", /Unknown key 'as'/],
    ["a bad prefix", "use: [{ kit: sample, prefix: 1c }]", /prefix '1c'/],
    ["two prefixes for one kit", "use: [sample, { kit: sample, prefix: c }]", /different prefixes/],
  ])("%s is one finding in lint and render", async (_, use, message) => {
    const error = await onlyError(writeDoc(`template: base\n${use}`, "Text"));
    expect(error).toEqual({
      severity: "error",
      component: "use",
      message: expect.stringMatching(message),
    });
  });

  it("two kits with the same component", async () => {
    const file = writeDoc('template: base\nuse: ["@fixture/alpha-kit", "@fixture/beta-kit"]', "x");
    const error = await onlyError(file, { kitDirs: [FIXTURE_KITS] });
    expect(error.component).toBe("use");
    expect(error.message).toContain("both define 'finding', 'impact'");
  });

  it("a kit that clashes with the template's own component", async () => {
    process.env.DRUCKFORM_TEMPLATES_DIR = path.join(root, "templates");
    writeFiles(path.join(root, "templates/mine"), {
      "template.yaml": "name: mine\nextends: base\n",
      "components/finding.component.yaml": componentYaml("finding"),
    });
    const error = await onlyError(writeDoc("template: mine\nuse: [sample]", "x"));
    expect(error.component).toBe("use");
    expect(error.message).toContain("overrides");
  });

  it("a kit that cannot be read is a finding, with or without use:", async () => {
    writeFiles(kits, { "broken/package.json": "{" });
    const error = await onlyError(writeDoc("template: base", "x"));
    expect(error).toMatchObject({ component: "template" });
    expect(error.message).toContain("package.json is not valid JSON");
  });

  it("a broken template is a finding", async () => {
    process.env.DRUCKFORM_TEMPLATES_DIR = path.join(root, "templates");
    writeFiles(root, { "templates/mine/template.yaml": "name: mine\nextends: gone\n" });
    const error = await onlyError(writeDoc("template: mine", "x"));
    expect(error).toMatchObject({ component: "template", message: "Template not found: gone" });
  });

  it("an invalid --style is a finding", async () => {
    writeFiles(root, { "style.yaml": "tokens: 3\n" });
    const error = await onlyError(writeDoc("template: base", "x"), {
      style: path.join(root, "style.yaml"),
    });
    expect(error).toMatchObject({ component: "style" });
    expect(error.message).toContain("Invalid style.yaml");
  });
});

describe("the hint for unknown components", () => {
  it("names the kit for a block", async () => {
    const error = await onlyError(writeDoc("template: base", USES_FINDING));
    expect(error).toEqual({
      severity: "error",
      component: "finding",
      message: HINT,
      file: "doc.md",
      line: 5,
    });
  });

  it("names the kit for an inline component, also inside another block", async () => {
    const error = await onlyError(
      writeDoc("template: base", ":::infobox{title=Note}\nA :finding[x]\n:::"),
    );
    expect(error).toMatchObject({ message: HINT, line: 6 });
  });

  it("points to the main document when an included file has the component", async () => {
    writeDoc("use: [sample]", USES_FINDING, "part.md");
    const error = await onlyError(writeDoc("template: base", "::include[part.md]"));
    expect(error.file).toBe("part.md");
    expect(error.message).toBe(HINT.replace(/\.$/, " to the main document."));
  });

  it("gives the prefixed name in the component's own form when the kit is active", async () => {
    const use = "template: base\nuse: [{ kit: sample, prefix: c }]";
    const block = await onlyError(writeDoc(use, USES_FINDING));
    expect(block.message).toContain(SAMPLE);
    expect(block.message).toContain("`:::c-finding`");
    expect(block.message).not.toMatch(/\badd\b/);
    const inline = await onlyError(writeDoc(use, "A :tag[x]"));
    expect(inline.message).toContain("`:c-tag`");
  });

  it("names every kit that has the component", async () => {
    writeKit(kits, "other", "@acme/other-kit", { "components/finding.component.yaml": FINDING });
    const both = await onlyError(writeDoc("template: base", USES_FINDING));
    expect(both.message).toBe(
      `Unknown component 'finding'. It is part of @acme/other-kit and ${SAMPLE}: ` +
        'add `use: ["@acme/other-kit"]` or `use: [sample]`.',
    );
    const one = await onlyError(
      writeDoc("template: base\nuse: [{ kit: sample, prefix: c }]", USES_FINDING),
    );
    expect(one.message).toContain("`:::c-finding`");
    expect(one.message).toContain('also part of @acme/other-kit: add `use: ["@acme/other-kit"]`');
  });

  it("finds components that kit.yaml declares", async () => {
    writeFiles(kits, { "sample/kit.yaml": "components: { issue: { extends: finding } }\n" });
    const error = await onlyError(writeDoc("template: base", ":::issue{title=x}\n:::"));
    expect(error.message).toContain(`part of ${SAMPLE}`);
  });

  it("is absent when no kit has the component", async () => {
    const error = await onlyError(writeDoc("template: base", ":::nope\nx\n:::"));
    expect(error.message).toBe("Unknown component 'nope'");
  });

  it("render lists all unknown components at once", async () => {
    const { out } = await render(writeDoc("template: base", `${USES_FINDING}\n\n:tag[x] :nope[y]`));
    expect(out.error?.findings.map((f) => f.component)).toEqual(["finding", "tag", "nope"]);
  });

  it("render ignores unknown components it does not typeset", async () => {
    const file = writeDoc(
      "template: base",
      [
        ":::internal\n:::nope\nx\n:::\n:::",
        "A :nope[x]{audience=internal} and :todo[ask :nope[x]]",
        "![:nope[x]](a.png)",
        "```\n:::nope\n:nope[x]\n```",
      ].join("\n\n"),
    );
    expect((await render(file)).out.status).toBe("ok");
    const internal = await render(file, { profile: "internal" });
    expect(internal.out.error?.findings.map((f) => f.line)).toEqual([6, 11, 11]);
  });
});

describe("warnings about kits", () => {
  const WARNING = { severity: "warning", component: "use" };
  let file: string;
  beforeEach(() => {
    writeFiles(kits, { "sample/kit.yaml": 'tokens: { colors: { mark: "#111111" } }\n' });
    writeKit(kits, "other", "@acme/other-kit", {
      "kit.yaml": 'tokens: { colors: { mark: "#222222" } }\n',
    });
    file = writeDoc('template: base\nuse: [sample, "@acme/other-kit"]', USES_FINDING);
  });

  it("are findings in lint and fail it only with --strict", async () => {
    const { out, code } = await lint(file);
    expect(out).toMatchObject({ ok: true, findings: [WARNING] });
    expect(out.findings[0]?.message).toContain("'mark'");
    expect(code).toBe(0);
    expect((await lint(file, { strict: true })).code).toBe(1);
  });

  it("are in render's warnings", async () => {
    const { out, code } = await render(file);
    expect(out).toMatchObject({ status: "ok", warnings: [WARNING] });
    expect(code).toBe(0);
  });

  it("are gone when --style sets the token", async () => {
    writeFiles(root, { "style.yaml": 'tokens: { colors: { mark: "#333333" } }\n' });
    const style = path.join(root, "style.yaml");
    expect((await lint(file, { style })).out.findings).toEqual([]);
    expect((await render(file, { style })).out.warnings).toBeUndefined();
    expect(composed.tex).toContain("333333");
  });
});

describe("--use on commands without a document", () => {
  const components = (use?: string) =>
    run<ComponentsContract>(() =>
      componentsCommand("report", true, { kitDirs: [kits], ...(use ? { use } : {}) }),
    );
  const preview = (name: string, use?: string, children?: string) =>
    run<RenderContract>(() =>
      previewComponentCommand(
        "report",
        name,
        name === "finding" ? '{"title":"Leak"}' : undefined,
        children,
        undefined,
        path.join(root, "p.pdf"),
        true,
        false,
        { kitDirs: [kits], ...(use ? { use } : {}) },
      ),
    );

  it("components lists the kit's components with their kit", async () => {
    const { out } = await components("sample");
    expect(out.components.find((c) => c.name === "finding")?.kit).toBe(SAMPLE);
    expect(out.components.find((c) => c.name === "callout")).not.toHaveProperty("kit");
    expect((await components()).out.components.some((c) => c.name === "finding")).toBe(false);
  });

  it("takes several kits separated by commas", async () => {
    writeKit(kits, "other", "@acme/other-kit", {
      "components/extra.component.yaml": componentYaml("extra"),
    });
    const { out } = await components("sample, @acme/other-kit");
    const names = out.components.map((c) => c.name);
    expect(names).toEqual(expect.arrayContaining(["finding", "extra"]));
  });

  it("components reports errors as JSON", async () => {
    const { out, code } = await components("nope");
    expect(code).toBe(1);
    expect(out).toMatchObject({
      schemaVersion: "1",
      template: "report",
      components: [],
      error: { findings: [{ severity: "error", component: "use" }] },
    });
    expect(out.error?.summary).toContain("Kit 'nope' is not available");
  });

  it("templates lists kit templates and reports errors as JSON", async () => {
    const list = (kitDirs: string[]) =>
      run<TemplatesContract>(() => templatesCommand(true, { kitDirs }));
    const { out } = await list([FIXTURE_KITS]);
    expect(out.templates).toContainEqual(
      expect.objectContaining({ name: "@fixture/alpha-kit/letter", origin: "kit" }),
    );
    writeFiles(kits, { "broken/package.json": "{" });
    const failed = await list([kits]);
    expect(failed.code).toBe(1);
    expect(failed.out).toMatchObject({ templates: [], error: { findings: [{}] } });
  });

  it("preview-component renders a kit's component", async () => {
    expect((await preview("finding", "sample", "Body")).out.status).toBe("ok");
    expect(composed.tex).toContain("SAMPLEFINDING Leak");
  });

  it("preview-component says which kit to add", async () => {
    const { out, code } = await preview("finding");
    expect(code).toBe(1);
    expect(out.error?.summary).toBe(
      `Component 'finding' not found in template 'report'. It is part of ${SAMPLE}: add \`--use sample\`.`,
    );
  });

  it("preview-component reports an unknown kit as JSON", async () => {
    const { out, code } = await preview("finding", "nope");
    expect(code).toBe(1);
    expect(out).toMatchObject({ status: "error", error: { findings: [{ component: "use" }] } });
  });

  it.skipIf(!hasTectonic)(
    "preview-component compiles a kit's component",
    async () => {
      const actual = await vi.importActual<typeof import("../../src/latex/tectonic.js")>(
        "../../src/latex/tectonic.js",
      );
      vi.mocked(runTectonic).mockImplementationOnce(actual.runTectonic);
      const { out } = await preview("finding", "sample", "Body");
      expect(out.error).toBeUndefined();
      expect(fs.existsSync(path.join(root, "p.pdf"))).toBe(true);
    },
    120_000,
  );

  /**
   * Resolves when `watcher` reports a change of `probe`. On macOS a new watcher can miss
   * changes made right after `fs.watch` returns: under load for some ten milliseconds.
   * The command ignores hidden files, so `probe` does not render anything.
   */
  async function delivering(watcher: fs.FSWatcher, probe: string): Promise<void> {
    let seen = false;
    watcher.on("change", (_event, file) => {
      seen ||= String(file) === path.basename(probe);
    });
    await vi.waitFor(() => {
      if (!seen) fs.writeFileSync(probe, String(Date.now()));
      expect(seen).toBe(true);
    }, 10_000);
  }

  it("preview-component --watch renders again when a kit's file changes", async () => {
    const watchers: fs.FSWatcher[] = [];
    const watchDirs: string[] = [];
    const watch = fs.watch;
    vi.spyOn(fs, "watch").mockImplementation(((...args: Parameters<typeof watch>) => {
      const watcher = watch(...args);
      watchers.push(watcher);
      watchDirs.push(String(args[0]));
      return watcher;
    }) as typeof watch);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const results: RenderContract[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((s) => {
      results.push(JSON.parse(String(s)));
      return true;
    });
    try {
      await previewComponentCommand(
        "report",
        "finding",
        '{"title":"Leak"}',
        "Body",
        undefined,
        path.join(root, "p.pdf"),
        true,
        true,
        { kitDirs: [kits], use: "sample" },
      );
      expect(composed.tex).toContain("SAMPLEFINDING");
      const watcher = watchers[watchDirs.indexOf(path.join(kits, "sample"))];
      if (!watcher) throw new Error("the kit's folder is not watched");
      await delivering(watcher, path.join(kits, "sample/.probe"));
      const file = path.join(kits, "sample/components/finding.component.yaml");
      fs.writeFileSync(file, FINDING.replace("SAMPLEFINDING", "CHANGEDFINDING"));
      await vi.waitFor(() => expect(composed.tex).toContain("CHANGEDFINDING"), 10_000);
      fs.writeFileSync(file, "name: [");
      await vi.waitFor(() => expect(results.at(-1)?.status).toBe("error"), 10_000);
    } finally {
      for (const watcher of watchers) watcher.close();
    }
  }, 30_000);

  describe("doctor", () => {
    const doctor = (template: string, use?: string) =>
      run<LintContract>(() =>
        doctorCommand(template, true, { kitDirs: [kits], ...(use ? { use } : {}) }),
      );

    it("checks the template with the kits active, in addition to without", async () => {
      process.env.DRUCKFORM_TEMPLATES_DIR = path.join(root, "templates");
      writeFiles(path.join(root, "templates/mine"), {
        "template.yaml": "name: mine\nextends: base\n",
        "components/finding.component.yaml": componentYaml("finding").replace(
          'emits: "finding"',
          'emits: "{{oops}}"',
        ),
      });
      const plain = await doctor("mine");
      expect(plain.out.findings).toEqual([
        expect.objectContaining({ component: "finding", message: expect.stringMatching(/oops/) }),
      ]);
      const { out, code } = await doctor("mine", "sample");
      expect(code).toBe(1);
      expect(out.findings).toEqual([
        ...plain.out.findings,
        expect.objectContaining({ component: "use", message: expect.stringMatching(/overrides/) }),
      ]);
    });

    it("finds problems in an active kit's components and reports each finding once", async () => {
      expect((await doctor("base", "sample")).out).toMatchObject({ ok: true, findings: [] });
      writeFiles(kits, {
        "sample/components/bad.component.yaml": componentYaml("bad").replace(
          'emits: "bad"',
          'emits: "{{oops}}"',
        ),
      });
      expect((await doctor("base")).out.ok).toBe(true);
      expect((await doctor("base", "sample")).out.findings).toHaveLength(1);
      expect((await doctor("gone", "sample")).out.findings).toHaveLength(1);
    });

    it("reports an unknown kit", async () => {
      const { out, code } = await doctor("base", "nope");
      expect(code).toBe(1);
      expect(out.findings).toEqual([expect.objectContaining({ component: "use" })]);
    });
  });
});
