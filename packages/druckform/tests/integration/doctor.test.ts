import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { doctorCommand } from "../../src/commands/doctor.js";
import type { ProcResult, ProcRunner } from "../../src/kit/latex-image.js";
import type { Finding } from "../../src/sdk/types.js";
import { addConsultingKit } from "../helpers/consulting-kit.js";
import { installedKitProject, makeWritable } from "../helpers/installed-kit.js";
import { run } from "../helpers/run-command.js";
import { componentYaml, writeFiles, writeKit } from "../helpers/temp-kit.js";
import { templateProject } from "../helpers/template-project.js";

// A project whose templates/ folder holds the fixture templates.
const FIXTURE_PROJECT = templateProject(path.resolve(import.meta.dirname, "../fixtures/templates"));
afterAll(() => fs.rmSync(FIXTURE_PROJECT, { recursive: true, force: true }));

const nodeMajor = Number(process.versions.node.split(".")[0]);
/** For tests with `@fixture/beta-kit`: a kit's code needs Node 26 (on older Node it is refused). */
const itKitCode = it.runIf(nodeMajor >= 26);

function capture(): { writes: string[]; exits: number[]; restore: () => void } {
  const writes: string[] = [];
  const exits: number[] = [];
  const w = vi.spyOn(process.stdout, "write").mockImplementation((s) => {
    writes.push(String(s));
    return true;
  });
  const e = vi.spyOn(process, "exit").mockImplementation((n) => {
    exits.push(n ?? 0);
    throw new Error("exit");
  });
  return {
    writes,
    exits,
    restore: () => {
      w.mockRestore();
      e.mockRestore();
    },
  };
}

describe("druck doctor", () => {
  it("notes a user-wide kit the project uses that is not installed instead of failing", async () => {
    const proj = fs.mkdtempSync(path.join(os.tmpdir(), "doctor-user-kit-"));
    try {
      fs.writeFileSync(path.join(proj, "druckform.yaml"), 'kits:\n  "@acme/x-kit": user\n');
      const cap = capture();
      try {
        await doctorCommand("base", true, { cwd: proj });
      } finally {
        cap.restore();
      }
      expect(cap.exits).toEqual([]);
      const out = JSON.parse(cap.writes.join("")) as { ok: boolean; findings: Finding[] };
      expect(out.ok).toBe(true);
      expect(out.findings).toContainEqual({
        severity: "warning",
        component: "kit",
        message:
          "The project uses '@acme/x-kit' from your own kits, but it is not installed. Install it with druck kit add -g @acme/x-kit, or through the skill that provides it.",
      });
    } finally {
      fs.rmSync(proj, { recursive: true, force: true });
    }
  });

  it("reports ok for the bundled base template", async () => {
    const { writes, restore } = capture();
    await doctorCommand("base", true);
    const out = JSON.parse(writes.join(""));
    expect(out.schemaVersion).toBe("1");
    expect(out.ok).toBe(true);
    expect(out.findings).toEqual([]);
    restore();
  });

  it("flags a declarative emits slot that matches no param", async () => {
    const { writes, restore } = capture();
    await expect(doctorCommand("badslot", true, { cwd: FIXTURE_PROJECT })).rejects.toThrow("exit");
    const out = JSON.parse(writes.join(""));
    expect(out.ok).toBe(false);
    expect(
      out.findings.some((f: { message: string }) =>
        /unknown slot '\{\{titel\}\}'/i.test(f.message),
      ),
    ).toBe(true);
    restore();
  });

  it("warns when a block:heading override never reads element.id", async () => {
    const { writes, restore } = capture();
    await doctorCommand("headingdrift", true, { cwd: FIXTURE_PROJECT }).catch(() => undefined);
    const out = JSON.parse(writes.join(""));
    const hits = out.findings.filter(
      (f: { component: string; message: string }) =>
        f.component === "block:heading" && /\\label/.test(f.message),
    );
    expect(hits).toHaveLength(1);
    restore();
  });

  it("does not warn when a block:heading override reads el.id", async () => {
    const { writes, restore } = capture();
    await doctorCommand("headingok", true, { cwd: FIXTURE_PROJECT }).catch(() => undefined);
    const out = JSON.parse(writes.join(""));
    expect(out.findings.filter((f: { message: string }) => /\\label/.test(f.message))).toEqual([]);
    restore();
  });

  it("warns that a declarative block:heading override cannot emit a label", async () => {
    const { writes, restore } = capture();
    await doctorCommand("headingdecl", true, { cwd: FIXTURE_PROJECT }).catch(() => undefined);
    const out = JSON.parse(writes.join(""));
    const hits = out.findings.filter(
      (f: { component: string; message: string }) =>
        f.component === "block:heading" && /declarative/.test(f.message),
    );
    expect(hits).toHaveLength(1);
    restore();
  });

  it("warns when a TS component uses a token it does not declare", async () => {
    const { writes, restore } = capture();
    await expect(doctorCommand("tokendrift", true, { cwd: FIXTURE_PROJECT })).rejects.toThrow(
      "exit",
    );
    const out = JSON.parse(writes.join(""));
    expect(out.findings.some((f: { message: string }) => /token 'warning'/.test(f.message))).toBe(
      true,
    );
    restore();
  });

  // The scan is a plain regex over the file, so a ctx.token(...)-shaped example
  // written inside a comment used to be reported as an undeclared token. That
  // false positive cost real debugging time and pushed authors into wording
  // their comments around the linter.
  it("ignores token calls that appear only in comments", async () => {
    const { writes, restore } = capture();
    await doctorCommand("tokencomment", true, { cwd: FIXTURE_PROJECT });
    const out = JSON.parse(writes.join(""));
    expect(out.ok).toBe(true);
    expect(out.findings).toEqual([]);
    restore();
  });

  it("counts ctx.color as a declared token use", async () => {
    const { writes, restore } = capture();
    await doctorCommand("colorref", true, { cwd: FIXTURE_PROJECT });
    const out = JSON.parse(writes.join(""));
    expect(out.ok).toBe(true);
    expect(out.findings).toEqual([]);
    restore();
  });

  it("warns when ctx.color names a token the component does not declare", async () => {
    const { writes, restore } = capture();
    await expect(doctorCommand("colordrift", true, { cwd: FIXTURE_PROJECT })).rejects.toThrow(
      "exit",
    );
    const out = JSON.parse(writes.join(""));
    expect(out.findings.some((f: { message: string }) => /token 'warning'/.test(f.message))).toBe(
      true,
    );
    restore();
  });

  it("errors when a document override omits the body marker", async () => {
    const { writes, restore } = capture();
    await expect(doctorCommand("nomarker", true, { cwd: FIXTURE_PROJECT })).rejects.toThrow("exit");
    const out = JSON.parse(writes.join(""));
    expect(
      out.findings.some((f: { message: string }) => /body marker|DRUCKFORM_BODY/.test(f.message)),
    ).toBe(true);
    restore();
  });

  it("converts a throwing document-shell probe into a finding instead of crashing", async () => {
    const { writes, exits, restore } = capture();
    await expect(doctorCommand("throwingdoc", true, { cwd: FIXTURE_PROJECT })).rejects.toThrow(
      "exit",
    );
    const out = JSON.parse(writes.join(""));
    expect(out.ok).toBe(false);
    expect(exits[0]).toBe(1);
    expect(
      out.findings.some(
        (f: { severity: string; component: string; message: string }) =>
          f.severity === "error" &&
          f.component === "document" &&
          f.message.startsWith("the page layout 'document' can't be rendered: "),
      ),
    ).toBe(true);
    restore();
  });
});

describe("druck doctor: geometry option clash", () => {
  it("flags a document shell that loads geometry with options", async () => {
    const { writes, restore } = capture();
    await expect(doctorCommand("geoclash", true, { cwd: FIXTURE_PROJECT })).rejects.toThrow("exit");
    const out = JSON.parse(writes.join(""));
    restore();

    expect(out.ok).toBe(false);
    const finding = out.findings.find((f: { message: string }) => /geometry/.test(f.message));
    expect(finding).toBeDefined();
    expect(finding.severity).toBe("error");
    expect(finding.message).toMatch(/\\geometry\{/);
  });

  it("does not flag a shell that uses \\geometry{...}", async () => {
    const { writes, restore } = capture();
    await doctorCommand("customdoc", true, { cwd: FIXTURE_PROJECT });
    const out = JSON.parse(writes.join(""));
    restore();

    expect(out.findings.some((f: { message: string }) => /geometry/.test(f.message))).toBe(false);
  });
});

describe("druck doctor: reserved directive names", () => {
  it("flags a component named after a reserved directive", async () => {
    const { writes, restore } = capture();
    await expect(doctorCommand("reservedinclude", true, { cwd: FIXTURE_PROJECT })).rejects.toThrow(
      "exit",
    );
    const out = JSON.parse(writes.join(""));
    restore();
    expect(
      out.findings.some(
        (f: { severity: string; message: string }) =>
          f.severity === "error" && /'include' is a reserved directive name/.test(f.message),
      ),
    ).toBe(true);
  });

  it("flags a component named after the reserved directive 'draft'", async () => {
    const { writes, restore } = capture();
    await expect(doctorCommand("reserveddraft", true, { cwd: FIXTURE_PROJECT })).rejects.toThrow(
      "exit",
    );
    const out = JSON.parse(writes.join(""));
    restore();
    expect(
      out.findings.some(
        (f: { severity: string; message: string }) =>
          f.severity === "error" && /'draft' is a reserved directive name/.test(f.message),
      ),
    ).toBe(true);
  });

  it("flags an invalid audience in a component registration's defaults", async () => {
    const { writes, restore } = capture();
    await expect(doctorCommand("aliasaudiencebad", true, { cwd: FIXTURE_PROJECT })).rejects.toThrow(
      "exit",
    );
    const out = JSON.parse(writes.join(""));
    restore();
    expect(
      out.findings.some(
        (f: { severity: string; component: string; message: string }) =>
          f.severity === "error" &&
          f.component === "privatenote" &&
          /audience must be 'internal', 'client' or 'all' \(got 'staff'\)/.test(f.message),
      ),
    ).toBe(true);
  });

  it("accepts engine attributes in alias defaults", async () => {
    const { writes, restore } = capture();
    await doctorCommand("aliasvis", true, { cwd: FIXTURE_PROJECT }).catch(() => undefined);
    const out = JSON.parse(writes.join(""));
    restore();
    expect(
      out.findings.filter((f: { message: string }) => /audience|draft/.test(f.message)),
    ).toEqual([]);
  });

  it("flags a component declaring a param named after an engine attribute", async () => {
    const { writes, restore } = capture();
    await expect(doctorCommand("audiencedrift", true, { cwd: FIXTURE_PROJECT })).rejects.toThrow(
      "exit",
    );
    const out = JSON.parse(writes.join(""));
    restore();
    expect(
      out.findings.some(
        (f: { severity: string; component: string; message: string }) =>
          f.severity === "error" && f.component === "tagged" && /param 'audience'/.test(f.message),
      ),
    ).toBe(true);
  });
});

describe("druck doctor: overrides", () => {
  const FIXTURE_KITS = path.resolve(import.meta.dirname, "../fixtures/kits");
  const PARAMS =
    "params: { id: { type: string, required: true }, title: { type: string, required: true } }\n";
  const finding = (params: string) =>
    `name: finding\ndescription: d\n${params}slots: { children: true }\nemits: "{{children}}"\n`;

  let root: string;
  beforeEach(() => {
    // A project: its templates/ folder holds the template under test.
    root = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-doctor-"));
    fs.writeFileSync(path.join(root, "druckform.yaml"), "");
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  function writeTemplate(yaml: string, files: Record<string, string> = {}): void {
    writeFiles(path.join(root, "templates/mine"), {
      "template.yaml": `name: mine\nextends: base\n${yaml}`,
      ...files,
    });
  }

  async function doctor(
    use?: string,
    kitDirs = [FIXTURE_KITS, path.join(root, "kits")],
  ): Promise<{ findings: Finding[]; exits: number[] }> {
    const { writes, exits, restore } = capture();
    try {
      await doctorCommand("mine", true, {
        cwd: root,
        kitDirs,
        ...(use !== undefined ? { use } : {}),
      });
    } catch (err) {
      if (exits.length === 0) throw err;
    } finally {
      restore();
    }
    return { findings: JSON.parse(writes.join("")).findings, exits };
  }

  const overrideFinding = (...kits: string[]) =>
    `overrides: { ${kits.map((k) => `"${k}": { finding: { source: f.yaml } }`).join(", ")} }\n`;

  itKitCode("reports a kit override without a param of the original", async () => {
    writeTemplate(overrideFinding("@fixture/beta-kit"), {
      "f.yaml": finding("params: { id: { type: string, required: true } }\n"),
    });
    const { findings, exits } = await doctor();
    expect(findings).toEqual([
      {
        severity: "error",
        component: "finding",
        message: expect.stringMatching(/@fixture\/beta-kit.*missing param 'title'/),
      },
    ]);
    expect(exits).toEqual([1]);
  });

  itKitCode("accepts a compatible kit override", async () => {
    writeTemplate(overrideFinding("@fixture/beta-kit"), { "f.yaml": finding(PARAMS) });
    expect(await doctor()).toEqual({ findings: [], exits: [] });
  });

  it("warns when the kit is not available, also for an override of a parent template", async () => {
    writeFiles(path.join(root, "templates/parent"), {
      "template.yaml": `name: parent\nextends: base\n${overrideFinding("@x/gone-kit")}`,
    });
    writeFiles(path.join(root, "templates/mine"), {
      "template.yaml": `name: mine\nextends: parent\n${overrideFinding("@x/gone-kit")}`,
    });
    const { findings, exits } = await doctor();
    expect(findings).toEqual([
      {
        severity: "warning",
        component: "overrides",
        message: expect.stringMatching(/'@x\/gone-kit' is not available.*not checked/),
      },
    ]);
    expect(exits).toEqual([1]);
  });

  describe("aliases of kit components", () => {
    const alias = (target: string) =>
      `components: { blocker: { extends: "${target}", defaults: { title: Blocker } } }\n`;

    beforeEach(() => {
      writeKit(path.join(root, "kits"), "sample", "@druckform/sample-kit", {
        "components/finding.component.yaml": finding(PARAMS),
      });
    });

    it.each([
      ["full", "@druckform/sample-kit"],
      ["short", "sample"],
    ])("accepts an alias that gives the kit's %s name", async (_kind, kit) => {
      writeTemplate(alias(`${kit}.finding`));
      expect(await doctor()).toEqual({ findings: [], exits: [] });
      expect(await doctor("sample")).toEqual({ findings: [], exits: [] });
    });

    it("accepts an alias of a parent template", async () => {
      writeFiles(path.join(root, "templates/parent"), {
        "template.yaml": `name: parent\nextends: base\n${alias("sample.finding")}`,
      });
      writeFiles(path.join(root, "templates/mine"), {
        "template.yaml": "name: mine\nextends: parent\n",
      });
      expect(await doctor()).toEqual({ findings: [], exits: [] });
      expect(await doctor("sample")).toEqual({ findings: [], exits: [] });
    });

    it("reports an alias of a component that the kit does not have once", async () => {
      writeTemplate(alias("sample.nope"));
      for (const use of [undefined, "sample"]) {
        const { findings } = await doctor(use);
        expect(findings.map((f) => f.message)).toEqual([
          expect.stringContaining("kit '@druckform/sample-kit' has no component 'nope'"),
        ]);
      }
    });

    it("reports an alias of a kit that is not available", async () => {
      writeTemplate(alias("@x/gone-kit.finding"));
      for (const use of [undefined, "sample"]) {
        const { findings, exits } = await doctor(use);
        expect(findings.map((f) => [f.severity, f.message])).toEqual([
          ["error", expect.stringContaining("extends unknown parent '@x/gone-kit.finding'")],
        ]);
        expect(exits).toEqual([1]);
      }
    });

    it("reads the name of a template in the chain as the template, not as a kit", async () => {
      // With the kit active, the template's own 'finding' would be an error.
      writeFiles(path.join(root, "templates/sample"), {
        "template.yaml": "name: sample\nextends: base\n",
        "components/finding.component.yaml": finding(PARAMS),
      });
      writeFiles(path.join(root, "templates/mine"), {
        "template.yaml": `name: mine\nextends: sample\n${alias("sample.finding")}`,
      });
      expect(await doctor()).toEqual({ findings: [], exits: [] });
    });

    it("reports an alias under the kit's own name once and points to overrides", async () => {
      writeTemplate(
        "components: { exec-summary: { extends: consulting.exec-summary, defaults: { title: S } } }\n",
      );
      await addConsultingKit({ global: false, cwd: root });
      for (const use of [undefined, "consulting"]) {
        const { findings } = await doctor(use, []);
        expect(findings.map((f) => f.message)).toEqual([
          expect.stringMatching(/overrides.*@druckform\/consulting-kit.*exec-summary/s),
        ]);
      }
    });
  });

  it("reports an override of a base component without a param of the original", async () => {
    writeTemplate("", {
      "components/callout.component.yaml":
        "name: callout\ndescription: d\nparams: { title: { type: string }, accent: { type: string } }\n" +
        'slots: { children: true }\nemits: "{{children}}"\n',
    });
    const { findings, exits } = await doctor();
    expect(findings).toEqual([
      {
        severity: "error",
        component: "callout",
        message: expect.stringContaining("missing param 'variant'"),
      },
    ]);
    expect(exits).toEqual([1]);
  });

  itKitCode("checks overrides of kits that define the same component", async () => {
    writeKit(path.join(root, "kits"), "x", "@x/kit", {
      "components/finding.component.yaml": finding(`${PARAMS}form: leaf\n`),
    });
    writeTemplate(overrideFinding("@fixture/beta-kit", "@x/kit"), { "f.yaml": finding(PARAMS) });
    const { findings } = await doctor();
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toMatch(/@x\/kit.*form 'container' instead of 'leaf'/);
  });

  it.each(["finding", "impact"])(
    "reports the template's own entry for the kit's '%s' next to an override",
    async (name) => {
      writeKit(path.join(root, "kits"), "x", "@x/kit", {
        "components/finding.component.yaml": finding(PARAMS),
      });
      const files = {
        "f.yaml": finding(PARAMS),
        [`components/${name}.component.yaml`]: componentYaml(name),
      };
      // With a second kit that clashes with the first, the clash must not hide the entry.
      for (const kits of [["@fixture/beta-kit"], ["@x/kit", "@fixture/beta-kit"]]) {
        writeTemplate(overrideFinding(...kits), files);
        const { findings, exits } = await doctor();
        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ severity: "error", component: "use" });
        expect(findings[0]?.message).toMatch(
          new RegExp(`'mine' has its own entry for '${name}'.*active kit`),
        );
        expect(exits).toEqual([1]);
      }
    },
  );

  it("reports the real error when the overridden kits also clash", async () => {
    writeKit(path.join(root, "kits"), "x", "@x/kit", {
      "components/finding.component.yaml": finding(PARAMS),
    });
    writeTemplate(
      'overrides: { "@fixture/beta-kit": { nope: { source: f.yaml } }, "@x/kit": { finding: { source: f.yaml } } }\n',
      { "f.yaml": finding(PARAMS) },
    );
    const { findings } = await doctor();
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain("has no component 'nope'");
  });

  itKitCode("reports a param type the document cannot use and lost content", async () => {
    writeTemplate('overrides: { "@fixture/beta-kit": { finding: { source: f.ts } } }\n', {
      "f.ts": `import { z } from "zod";
export const schema = z.object({ id: z.string(), title: z.coerce.number() });
export const meta = { name: "finding", description: "d", acceptsChildren: false };
export const render = () => "x";
`,
    });
    const { findings } = await doctor();
    expect(findings.map((f) => f.message).sort()).toEqual([
      expect.stringMatching(/'title' expects a number/),
      expect.stringMatching(/does not accept content/),
    ]);
  });

  itKitCode.each([
    ["transform", "z.object({ id: z.string(), title: z.string() }).transform((v) => v)"],
    ["preprocess", "z.preprocess((v) => v, z.object({ id: z.string(), title: z.string() }))"],
  ])("handles a schema wrapped in %s on either side", async (_kind, schema) => {
    const wrapped = `import { z } from "zod";
export const schema = ${schema};
export const meta = { name: "finding", description: "d", acceptsChildren: true };
export const render = () => "x";
`;
    writeKit(path.join(root, "kits"), "x", "@x/kit", { "components/finding.ts": wrapped });
    const broken = 'name: broken\ndescription: d\nparams: {}\nemits: "{{nope}}"\n';
    for (const [kit, source, content] of [
      ["@fixture/beta-kit", "f.ts", wrapped],
      ["@x/kit", "f.yaml", finding(PARAMS)],
    ] as const) {
      writeTemplate(`overrides: { "${kit}": { finding: { source: ${source} } } }\n`, {
        [source]: content,
        "components/broken.component.yaml": broken,
      });
      const { findings, exits } = await doctor();
      expect(findings).toEqual([
        expect.objectContaining({
          component: "broken",
          message: expect.stringContaining("unknown slot '{{nope}}'"),
        }),
      ]);
      expect(exits).toEqual([1]);
    }
  });

  it("checks a redrawn chart by the name it is registered under", async () => {
    writeTemplate("components: { chart: { source: c.ts } }\n", {
      "c.ts": `import { z } from "zod";
export const schema = z.looseObject({});
export const meta = { name: "my-chart", description: "d", acceptsChildren: true };
export const render = () => "x";
`,
    });
    expect((await doctor()).findings).toEqual([
      expect.objectContaining({
        component: "chart",
        message: expect.stringContaining("does not take chart data"),
      }),
    ]);
  });

  const calloutLike = (name: string, params: string) =>
    `name: ${name}\ndescription: d\nparams: { ${params} }\nslots: { children: true }\nemits: "{{children}}"\n`;
  const TITLE = "title: { type: string, required: true }";

  it("accepts a restyled alias without the param the alias sets", async () => {
    writeTemplate("", {
      "components/note.component.yaml": calloutLike("note", `${TITLE}, accent: { type: string }`),
    });
    expect((await doctor()).findings).toEqual([]);
    writeTemplate("", { "components/note.component.yaml": calloutLike("note", TITLE) });
    const { findings } = await doctor();
    expect(findings).toEqual([
      expect.objectContaining({
        component: "note",
        message: expect.stringContaining("missing param 'accent'"),
      }),
    ]);
  });

  it("applies the same rule to a kit's alias, but not to the component itself", async () => {
    writeKit(path.join(root, "kits"), "x", "@x/kit", {
      "kit.yaml":
        "components: { box: { source: box.yaml, defaults: { title: B } }, hint: { extends: box, defaults: { title: H } } }",
      "box.yaml": calloutLike("box", "title: { type: string }"),
    });
    const files = { "f.yaml": calloutLike("box", "") };
    writeTemplate('overrides: { "@x/kit": { hint: { source: f.yaml } } }\n', files);
    expect((await doctor()).findings).toEqual([]);
    writeTemplate('overrides: { "@x/kit": { box: { source: f.yaml } } }\n', files);
    expect((await doctor()).findings).toEqual([
      expect.objectContaining({
        component: "box",
        message: expect.stringContaining("missing param 'title'"),
      }),
    ]);
  });

  it("reports an override of a component the kit lacks", async () => {
    writeTemplate('overrides: { "@fixture/beta-kit": { nope: { source: f.yaml } } }\n');
    const { findings } = await doctor();
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain("@fixture/beta-kit has no component 'nope'");
  });

  it("reports one problem once when --use names the kit as well", async () => {
    const files = {
      "f.yaml": finding(PARAMS),
      "components/finding.component.yaml": finding(PARAMS),
    };
    writeTemplate(overrideFinding("@fixture/beta-kit"), files);
    expect((await doctor("@fixture/beta-kit")).findings).toEqual([
      expect.objectContaining({
        component: "use",
        message: expect.stringContaining("has its own entry for 'finding'"),
      }),
    ]);
  });

  itKitCode("reports one problem once when the first check gave the kit a prefix", async () => {
    writeKit(path.join(root, "kits"), "x", "@x/kit", {
      "components/finding.component.yaml": finding(`${PARAMS}form: leaf\n`),
    });
    writeTemplate(overrideFinding("@fixture/beta-kit", "@x/kit"), { "f.yaml": finding(PARAMS) });
    const { findings } = await doctor("@x/kit");
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toMatch(/@x\/kit.*form 'container'/);
  });

  it("reports the same mistake in another kit", async () => {
    const broken = finding(PARAMS).replace("{{children}}", "{{nope}}");
    for (const kit of ["x", "y"]) {
      writeKit(path.join(root, "kits"), kit, `@${kit}/kit`, {
        "components/finding.component.yaml": broken,
        "components/other.component.yaml": componentYaml("other"),
      });
    }
    writeTemplate('overrides: { "@x/kit": { other: { defaults: { a: b } } } }\n');
    expect((await doctor("@y/kit")).findings).toHaveLength(2);
    expect((await doctor("@x/kit")).findings).toHaveLength(1);
  });

  itKitCode("accepts {{label}} in an override that leaves the type to the kit", async () => {
    const label = finding(PARAMS).replace("{{children}}", "{{children}} {{label}}");
    writeTemplate(overrideFinding("@fixture/beta-kit"), { "f.yaml": label });
    expect((await doctor()).findings).toEqual([]);
  });

  it.each(["", "ref: finding\n"])(
    "reports {{label}} in an override when the kit's component has no type (file: '%s')",
    async (ref) => {
      writeKit(path.join(root, "kits"), "x", "@x/kit", {
        "components/finding.component.yaml": finding(PARAMS),
      });
      const label = finding(PARAMS + ref).replace("{{children}}", "{{children}} {{label}}");
      writeTemplate(overrideFinding("@x/kit"), { "f.yaml": label });
      expect((await doctor()).findings).toEqual([
        {
          severity: "error",
          component: "finding",
          message: expect.stringContaining(
            "the original component of kit '@x/kit' has no reference type",
          ),
        },
      ]);
    },
  );

  it("reports an invalid override once", async () => {
    writeTemplate('overrides: { "@fixture/beta-kit": { finding: null } }\n');
    const { findings } = await doctor();
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toMatch(/'mine'.*'finding'.*null/);
  });
});

describe("druck doctor: the prepared LaTeX image", () => {
  const ok: ProcResult = { status: 0, stdout: "sha256:base\n", stderr: "" };
  const fail: ProcResult = { status: 1, stdout: "", stderr: "" };

  /** Doctor in a project whose kit lists `latex`; `docker` answers the fake Docker. */
  async function doctorWith(latex: string[], docker: (args: string[]) => ProcResult) {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "doctor-latex-")));
    try {
      const proj = path.join(root, "proj");
      fs.mkdirSync(proj, { recursive: true });
      installedKitProject(root, proj).installTgz("@acme/plain-kit", {}, { latex });
      const calls: string[][] = [];
      const run: ProcRunner = (_cmd, args) => {
        calls.push(args);
        return docker(args);
      };
      const cap = capture();
      try {
        await doctorCommand("base", true, { cwd: proj, run, env: { DRUCK_DOCKER_IMAGE: "image" } });
      } finally {
        cap.restore();
      }
      const out = JSON.parse(cap.writes.join("")) as { ok: boolean; findings: Finding[] };
      return { out, calls };
    } finally {
      makeWritable(root);
      // The kit cache is read-only; the per-file test home must be removable.
      makeWritable(process.env.DRUCKFORM_HOME ?? root);
      fs.rmSync(root, { recursive: true, force: true });
    }
  }

  const note = (out: { findings: Finding[] }) =>
    out.findings.filter((f) => f.message.includes("druck kit install"));

  it("notes a missing prepared image when Docker runs", async () => {
    const { out } = await doctorWith(["tikz-cd"], (a) =>
      a[0] === "image" && a.at(-1)?.startsWith("druckform-latex:") ? fail : ok,
    );
    expect(out.ok).toBe(true);
    expect(note(out)).toHaveLength(1);
  });

  it("makes no note when the prepared image exists", async () => {
    const { out } = await doctorWith(["tikz-cd"], () => ok);
    expect(note(out)).toEqual([]);
  });

  it("makes no note when Docker is not available", async () => {
    const { out } = await doctorWith(["tikz-cd"], () => fail);
    expect(note(out)).toEqual([]);
  });

  it("makes no Docker call without LaTeX packages", async () => {
    const { out, calls } = await doctorWith([], () => ok);
    expect(note(out)).toEqual([]);
    expect(calls).toEqual([]);
  });
});

describe("druck doctor: parts of the page layout", () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-doctor-parts-"));
    fs.writeFileSync(path.join(root, "druckform.yaml"), "");
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  const part = (name: string) => componentYaml(name, "form: part\n");
  const layout = (...slots: string[]) =>
    `name: document\ndescription: d\nparams: {}\nemits: |\n${[
      "{{stylePreamble}}",
      ...slots,
      "{{body}}",
    ]
      .map((line) => `  ${line}\n`)
      .join("")}`;
  const codeLayout = (body: string) => `import { z } from "zod";
export const schema = z.object({});
export const meta = { name: "document", description: "d", acceptsChildren: true };
export const render = (_p, _c, ctx, element) => { ${body} };
`;

  /** `files` are relative to the folder `components` of the template. */
  function writeTemplate(name: string, yaml: string, files: Record<string, string> = {}): void {
    writeFiles(path.join(root, "templates", name), {
      "template.yaml": `name: ${name}\n${yaml}`,
      ...Object.fromEntries(Object.entries(files).map(([f, text]) => [`components/${f}`, text])),
    });
  }

  /** A template with a layout that places the parts letterhead and letterfooter. */
  function writeParent(): void {
    writeTemplate("parent", "extends: base\n", {
      "document.component.yaml": layout("{{part.letterhead}}", "{{part.letterfooter}}"),
      "letterhead.component.yaml": part("letterhead"),
      "letterfooter.component.yaml": part("letterfooter"),
    });
  }

  async function doctor(template: string): Promise<Finding[]> {
    const { out } = await run<{ findings: Finding[] }>(() =>
      doctorCommand(template, true, { cwd: root }),
    );
    return out.findings;
  }

  const notPlaced = (name: string, places: string) => ({
    severity: "error",
    component: name,
    message: `the page layout 'document' doesn't place the part '${name}'; ${places}. Correct the name of the part, or place it in the page layout.`,
  });

  it.each([
    ["in YAML", { "document.component.yaml": layout("{{part.letterhaed}}") }],
    [
      "in TypeScript",
      { "document.ts": codeLayout('return element.parts.letterhaed + "DRUCKFORM_BODY";') },
    ],
  ])("reports a layout %s that uses an unknown part", async (_, files) => {
    writeTemplate("mine", "extends: base\n", {
      ...files,
      "letterhead.component.yaml": part("letterhead"),
    });
    expect(await doctor("mine")).toEqual([
      {
        severity: "error",
        component: "document",
        message:
          "The page layout uses the part 'letterhaed', but the template has no such part. Correct the name in the page layout, or add the part to the template.",
      },
    ]);
  });

  it("accepts a layout and the parts it places", async () => {
    writeParent();
    writeTemplate("mine", "extends: parent\n", { "letterhead.component.yaml": part("letterhead") });
    expect(await doctor("parent")).toEqual([]);
    expect(await doctor("mine")).toEqual([]);
  });

  it("reports a part of the checked template that the layout doesn't place", async () => {
    writeParent();
    writeTemplate("mine", "extends: parent\n", { "letterhaed.component.yaml": part("letterhaed") });
    expect(await doctor("mine")).toEqual([
      notPlaced("letterhaed", "it places: letterfooter, letterhead"),
    ]);
  });

  it("reports a part when the layout places none", async () => {
    writeTemplate("mine", "extends: base\n", { "letterhead.component.yaml": part("letterhead") });
    expect(await doctor("mine")).toEqual([notPlaced("letterhead", "it places no parts")]);
  });

  it("reports a part that template.yaml registers, from a file or as an alias", async () => {
    writeParent();
    writeTemplate(
      "mine",
      "extends: parent\ncomponents:\n  header: { source: ../shared/header.yaml }\n  head: { extends: parent.letterhead }\n",
    );
    writeFiles(root, { "templates/shared/header.yaml": part("header") });
    expect(await doctor("mine")).toEqual([
      notPlaced("header", "it places: letterfooter, letterhead"),
      notPlaced("head", "it places: letterfooter, letterhead"),
    ]);
  });

  it("says nothing about a redrawn part that the layout places under the name of an alias", async () => {
    writeTemplate(
      "parent",
      "extends: base\ncomponents:\n  head: { extends: parent.letterhead }\n  spare: { extends: parent.letterhead }\n",
      {
        "document.component.yaml": layout("{{part.head}}"),
        "letterhead.component.yaml": part("letterhead"),
      },
    );
    writeTemplate("mine", "extends: parent\n", { "letterhead.component.yaml": part("letterhead") });
    expect(await doctor("mine")).toEqual([]);
  });

  describe("with an entry that extends a part of the same name", () => {
    // `plain` has its own letterhead and a layout without parts.
    beforeEach(() => {
      writeParent();
      writeTemplate("plain", "extends: parent\n", {
        "document.component.yaml": layout(),
        "letterhead.component.yaml": part("letterhead"),
      });
    });
    const extend = (target: string) =>
      writeTemplate(
        "mine",
        `extends: plain\ncomponents:\n  letterhead: { extends: ${target}, description: Ours }\n`,
      );

    it.each(["plain.letterhead", "letterhead"])(
      "says nothing when %s is inherited anyway",
      async (target) => {
        extend(target);
        expect(await doctor("mine")).toEqual([]);
      },
    );

    it("reports one that names another version than the inherited one", async () => {
      extend("parent.letterhead");
      expect(await doctor("mine")).toEqual([notPlaced("letterhead", "it places no parts")]);
    });
  });

  it("says nothing about an inherited part that a new layout doesn't place", async () => {
    writeParent();
    writeTemplate("mine", "extends: parent\n", {
      "document.component.yaml": layout("{{part.letterhead}}"),
    });
    expect(await doctor("mine")).toEqual([]);
  });

  it("gives the layout the template's defaults and sample text for required keys", async () => {
    writeTemplate(
      "mine",
      'extends: base\nfrontmatter:\n  title: { required: true }\n  tags: { type: list, required: true }\n  size: { required: true, default: "a4" }\n  note: { default: "" }\n  fax: {}\n',
      {
        "document.ts": codeLayout(`
          for (const fm of [ctx.frontmatter, element.frontmatter]) {
            if (!fm.title.trim() || !fm.tags.trim() || fm.size !== "a4" || fm.note !== "" || "fax" in fm) {
              throw new Error(JSON.stringify(fm));
            }
          }
          const data = ctx.frontmatterData;
          if (!Array.isArray(data.tags) || data.title !== ctx.frontmatter.title || data.size !== "a4") {
            throw new Error(JSON.stringify(data));
          }
          return (ctx.frontmatter.title ? element.parts.letterhead : "") + "DRUCKFORM_BODY";`),
        "letterhead.component.yaml": part("letterhead"),
      },
    );
    expect(await doctor("mine")).toEqual([]);
  });

  describe("with a layout that checks a required key", () => {
    const DATE = "extends: base\nfrontmatter:\n  date: { required: true }\n";
    const strict = (rest: string) =>
      codeLayout(`
        const { date } = ctx.frontmatter;
        if (date !== undefined && !/^\\d{4}-\\d\\d-\\d\\d$/.test(date)) throw new Error("bad date " + date);
        ${rest}`);

    it("accepts one that rejects the sample text", async () => {
      writeTemplate("mine", DATE, {
        "document.ts": strict('return element.parts.letterhead + "DRUCKFORM_BODY";'),
        "letterhead.component.yaml": part("letterhead"),
      });
      expect(await doctor("mine")).toEqual([]);
    });

    it("still finds a part that it doesn't place", async () => {
      writeTemplate("mine", DATE, {
        "document.ts": strict('return "DRUCKFORM_BODY";'),
        "letterhead.component.yaml": part("letterhead"),
      });
      expect(await doctor("mine")).toEqual([notPlaced("letterhead", "it places no parts")]);
    });

    it("reports only a part that doesn't exist", async () => {
      writeTemplate("mine", DATE, {
        "document.ts": strict('return element.parts.letterhaed + "DRUCKFORM_BODY";'),
        "letterhead.component.yaml": part("letterhead"),
      });
      expect(await doctor("mine")).toMatchObject([
        { component: "document", message: expect.stringMatching(/^The page layout uses the part/) },
      ]);
    });

    it("reports a part that doesn't exist also when the layout needs the key", async () => {
      writeTemplate("mine", DATE, {
        "document.ts": codeLayout(
          'return ctx.frontmatter.date.trim() + element.parts.letterhaed + "DRUCKFORM_BODY";',
        ),
      });
      expect(await doctor("mine")).toMatchObject([
        { component: "document", message: expect.stringMatching(/^The page layout uses the part/) },
      ]);
    });

    it("accepts one that needs the key", async () => {
      writeTemplate("mine", DATE, {
        "document.ts": codeLayout('return ctx.frontmatter.date.toUpperCase() + "DRUCKFORM_BODY";'),
      });
      expect(await doctor("mine")).toEqual([]);
    });

    it("reports one error, without the sample text, when it can't be rendered either way", async () => {
      writeTemplate("mine", DATE, {
        "document.ts": strict('throw new Error("no paper");'),
        "letterhead.component.yaml": part("letterhead"),
      });
      expect(await doctor("mine")).toEqual([
        {
          severity: "error",
          component: "document",
          message: "the page layout 'document' can't be rendered: no paper",
        },
      ]);
    });
  });

  it("reports a part redrawn with another form once", async () => {
    writeParent();
    writeTemplate("mine", "extends: parent\n", {
      "letterhead.component.yaml": componentYaml("letterhead"),
    });
    expect(await doctor("mine")).toEqual([
      {
        severity: "error",
        component: "letterhead",
        message:
          "the override does not accept everything the original component accepts: form 'container' instead of 'part'",
      },
    ]);
  });

  it("accepts {{part.x}} as a slot of document only", async () => {
    writeParent();
    writeTemplate("mine", "extends: parent\n", {
      "box.component.yaml": componentYaml("box").replace('"box"', '"{{part.letterhead}}"'),
    });
    expect(await doctor("mine")).toMatchObject([
      { component: "box", message: expect.stringContaining("unknown slot '{{part.letterhead}}'") },
    ]);
  });
});
