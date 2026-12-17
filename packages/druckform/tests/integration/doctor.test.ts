import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { doctorCommand } from "../../src/commands/doctor.js";
import type { Finding } from "../../src/sdk/types.js";
import { componentYaml, writeFiles, writeKit } from "../helpers/temp-kit.js";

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
    const USER = path.resolve(import.meta.dirname, "../fixtures/templates");
    process.env.DRUCKFORM_TEMPLATES_DIR = USER;
    const { writes, restore } = capture();
    await expect(doctorCommand("badslot", true)).rejects.toThrow("exit");
    const out = JSON.parse(writes.join(""));
    expect(out.ok).toBe(false);
    expect(
      out.findings.some((f: { message: string }) =>
        /unknown slot '\{\{titel\}\}'/i.test(f.message),
      ),
    ).toBe(true);
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
    restore();
  });

  it("warns when a block:heading override never reads element.id", async () => {
    const USER = path.resolve(import.meta.dirname, "../fixtures/templates");
    process.env.DRUCKFORM_TEMPLATES_DIR = USER;
    const { writes, restore } = capture();
    await doctorCommand("headingdrift", true).catch(() => undefined);
    const out = JSON.parse(writes.join(""));
    const hits = out.findings.filter(
      (f: { component: string; message: string }) =>
        f.component === "block:heading" && /\\label/.test(f.message),
    );
    expect(hits).toHaveLength(1);
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
    restore();
  });

  it("does not warn when a block:heading override reads el.id", async () => {
    process.env.DRUCKFORM_TEMPLATES_DIR = path.resolve(
      import.meta.dirname,
      "../fixtures/templates",
    );
    const { writes, restore } = capture();
    await doctorCommand("headingok", true).catch(() => undefined);
    const out = JSON.parse(writes.join(""));
    expect(out.findings.filter((f: { message: string }) => /\\label/.test(f.message))).toEqual([]);
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
    restore();
  });

  it("warns that a declarative block:heading override cannot emit a label", async () => {
    process.env.DRUCKFORM_TEMPLATES_DIR = path.resolve(
      import.meta.dirname,
      "../fixtures/templates",
    );
    const { writes, restore } = capture();
    await doctorCommand("headingdecl", true).catch(() => undefined);
    const out = JSON.parse(writes.join(""));
    const hits = out.findings.filter(
      (f: { component: string; message: string }) =>
        f.component === "block:heading" && /declarative/.test(f.message),
    );
    expect(hits).toHaveLength(1);
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
    restore();
  });

  it("warns when a TS component uses a token it does not declare", async () => {
    const USER = path.resolve(import.meta.dirname, "../fixtures/templates");
    process.env.DRUCKFORM_TEMPLATES_DIR = USER;
    const { writes, restore } = capture();
    await expect(doctorCommand("tokendrift", true)).rejects.toThrow("exit");
    const out = JSON.parse(writes.join(""));
    expect(out.findings.some((f: { message: string }) => /token 'warning'/.test(f.message))).toBe(
      true,
    );
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
    restore();
  });

  // The scan is a plain regex over the file, so a ctx.token(...)-shaped example
  // written inside a comment used to be reported as an undeclared token. That
  // false positive cost real debugging time and pushed authors into wording
  // their comments around the linter.
  it("ignores token calls that appear only in comments", async () => {
    const USER = path.resolve(import.meta.dirname, "../fixtures/templates");
    process.env.DRUCKFORM_TEMPLATES_DIR = USER;
    const { writes, restore } = capture();
    await doctorCommand("tokencomment", true);
    const out = JSON.parse(writes.join(""));
    expect(out.ok).toBe(true);
    expect(out.findings).toEqual([]);
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
    restore();
  });

  it("counts ctx.color as a declared token use", async () => {
    const USER = path.resolve(import.meta.dirname, "../fixtures/templates");
    process.env.DRUCKFORM_TEMPLATES_DIR = USER;
    const { writes, restore } = capture();
    await doctorCommand("colorref", true);
    const out = JSON.parse(writes.join(""));
    expect(out.ok).toBe(true);
    expect(out.findings).toEqual([]);
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
    restore();
  });

  it("warns when ctx.color names a token the component does not declare", async () => {
    const USER = path.resolve(import.meta.dirname, "../fixtures/templates");
    process.env.DRUCKFORM_TEMPLATES_DIR = USER;
    const { writes, restore } = capture();
    await expect(doctorCommand("colordrift", true)).rejects.toThrow("exit");
    const out = JSON.parse(writes.join(""));
    expect(out.findings.some((f: { message: string }) => /token 'warning'/.test(f.message))).toBe(
      true,
    );
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
    restore();
  });

  it("errors when a document override omits the body marker", async () => {
    const USER = path.resolve(import.meta.dirname, "../fixtures/templates");
    process.env.DRUCKFORM_TEMPLATES_DIR = USER;
    const { writes, restore } = capture();
    await expect(doctorCommand("nomarker", true)).rejects.toThrow("exit");
    const out = JSON.parse(writes.join(""));
    expect(
      out.findings.some((f: { message: string }) => /body marker|DRUCKFORM_BODY/.test(f.message)),
    ).toBe(true);
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
    restore();
  });

  it("converts a throwing document-shell probe into a finding instead of crashing", async () => {
    const USER = path.resolve(import.meta.dirname, "../fixtures/templates");
    process.env.DRUCKFORM_TEMPLATES_DIR = USER;
    const { writes, exits, restore } = capture();
    await expect(doctorCommand("throwingdoc", true)).rejects.toThrow("exit");
    const out = JSON.parse(writes.join(""));
    expect(out.ok).toBe(false);
    expect(exits[0]).toBe(1);
    expect(
      out.findings.some(
        (f: { severity: string; component: string; message: string }) =>
          f.severity === "error" &&
          f.component === "document" &&
          /threw during probe/i.test(f.message),
      ),
    ).toBe(true);
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
    restore();
  });
});

describe("druck doctor: geometry option clash", () => {
  const USER = path.resolve(import.meta.dirname, "../fixtures/templates");

  it("flags a document shell that loads geometry with options", async () => {
    process.env.DRUCKFORM_TEMPLATES_DIR = USER;
    const { writes, restore } = capture();
    await expect(doctorCommand("geoclash", true)).rejects.toThrow("exit");
    const out = JSON.parse(writes.join(""));
    restore();
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;

    expect(out.ok).toBe(false);
    const finding = out.findings.find((f: { message: string }) => /geometry/.test(f.message));
    expect(finding).toBeDefined();
    expect(finding.severity).toBe("error");
    expect(finding.message).toMatch(/\\geometry\{/);
  });

  it("does not flag a shell that uses \\geometry{...}", async () => {
    process.env.DRUCKFORM_TEMPLATES_DIR = USER;
    const { writes, restore } = capture();
    await doctorCommand("customdoc", true);
    const out = JSON.parse(writes.join(""));
    restore();
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;

    expect(out.findings.some((f: { message: string }) => /geometry/.test(f.message))).toBe(false);
  });
});

describe("druck doctor: reserved directive names", () => {
  const USER = path.resolve(import.meta.dirname, "../fixtures/templates");

  it("flags a component named after a reserved directive", async () => {
    process.env.DRUCKFORM_TEMPLATES_DIR = USER;
    const { writes, restore } = capture();
    await expect(doctorCommand("reservedinclude", true)).rejects.toThrow("exit");
    const out = JSON.parse(writes.join(""));
    restore();
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
    expect(
      out.findings.some(
        (f: { severity: string; message: string }) =>
          f.severity === "error" && /'include' is a reserved directive name/.test(f.message),
      ),
    ).toBe(true);
  });

  it("flags a component named after the reserved directive 'draft'", async () => {
    process.env.DRUCKFORM_TEMPLATES_DIR = USER;
    const { writes, restore } = capture();
    await expect(doctorCommand("reserveddraft", true)).rejects.toThrow("exit");
    const out = JSON.parse(writes.join(""));
    restore();
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
    expect(
      out.findings.some(
        (f: { severity: string; message: string }) =>
          f.severity === "error" && /'draft' is a reserved directive name/.test(f.message),
      ),
    ).toBe(true);
  });

  it("flags an invalid audience in a component registration's defaults", async () => {
    process.env.DRUCKFORM_TEMPLATES_DIR = USER;
    const { writes, restore } = capture();
    await expect(doctorCommand("aliasaudiencebad", true)).rejects.toThrow("exit");
    const out = JSON.parse(writes.join(""));
    restore();
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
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
    process.env.DRUCKFORM_TEMPLATES_DIR = USER;
    const { writes, restore } = capture();
    await doctorCommand("aliasvis", true).catch(() => undefined);
    const out = JSON.parse(writes.join(""));
    restore();
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
    expect(
      out.findings.filter((f: { message: string }) => /audience|draft/.test(f.message)),
    ).toEqual([]);
  });

  it("flags a component declaring a param named after an engine attribute", async () => {
    process.env.DRUCKFORM_TEMPLATES_DIR = USER;
    const { writes, restore } = capture();
    await expect(doctorCommand("audiencedrift", true)).rejects.toThrow("exit");
    const out = JSON.parse(writes.join(""));
    restore();
    process.env.DRUCKFORM_TEMPLATES_DIR = undefined;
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
    root = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-doctor-"));
    process.env.DRUCKFORM_TEMPLATES_DIR = path.join(root, "templates");
  });
  afterEach(() => {
    Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
    fs.rmSync(root, { recursive: true, force: true });
  });

  function writeTemplate(yaml: string, files: Record<string, string> = {}): void {
    writeFiles(path.join(root, "templates/mine"), {
      "template.yaml": `name: mine\nextends: base\n${yaml}`,
      ...files,
    });
  }

  async function doctor(): Promise<{ findings: Finding[]; exits: number[] }> {
    const { writes, exits, restore } = capture();
    try {
      await doctorCommand("mine", true, { kitDirs: [FIXTURE_KITS, path.join(root, "kits")] });
    } catch (err) {
      if (exits.length === 0) throw err;
    } finally {
      restore();
    }
    return { findings: JSON.parse(writes.join("")).findings, exits };
  }

  const overrideFinding = (...kits: string[]) =>
    `overrides: { ${kits.map((k) => `"${k}": { finding: { source: f.yaml } }`).join(", ")} }\n`;

  it("reports a kit override without a param of the original", async () => {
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

  it("accepts a compatible kit override", async () => {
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

  it("checks overrides of kits that define the same component", async () => {
    writeKit(path.join(root, "kits"), "x", "@x/kit", {
      "components/finding.component.yaml": finding(`${PARAMS}form: leaf\n`),
    });
    writeTemplate(overrideFinding("@fixture/beta-kit", "@x/kit"), { "f.yaml": finding(PARAMS) });
    const { findings } = await doctor();
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toMatch(/@x\/kit.*form 'container' instead of 'leaf'/);
  });

  it("checks an override next to the template's own component of that name", async () => {
    writeTemplate(overrideFinding("@fixture/beta-kit"), {
      "f.yaml": finding("params: {}\n"),
      "components/finding.component.yaml": componentYaml("finding"),
    });
    const { findings } = await doctor();
    expect(findings.map((f) => f.message).join("\n")).toMatch(/missing param 'id'/);
  });

  it("reports an override of a component the kit lacks", async () => {
    writeTemplate('overrides: { "@fixture/beta-kit": { nope: { source: f.yaml } } }\n');
    const { findings } = await doctor();
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain("@fixture/beta-kit has no component 'nope'");
  });

  it("reports an invalid override once", async () => {
    writeTemplate('overrides: { "@fixture/beta-kit": { finding: null } }\n');
    const { findings } = await doctor();
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toMatch(/'mine'.*'finding'.*null/);
  });
});
