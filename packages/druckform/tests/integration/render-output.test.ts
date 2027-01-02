import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeFiles } from "../helpers/temp-kit.js";

const CLI = path.resolve(import.meta.dirname, "../../dist/cli.js");
const hasTectonic = spawnSync("tectonic", ["--version"]).status === 0;
const OWN_PDF = "my own bytes";

let root: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-output-")));
  writeFiles(root, {
    "offer.md": "# Offer\n",
    "broken.md": "# Broken\n\n:::nosuchcomponent\n:::\n",
    "document.md": "# Mine\n",
    "document.pdf": OWN_PDF,
  });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function druck(...args: string[]) {
  const env = { ...process.env };
  Reflect.deleteProperty(env, "DRUCKFORM_TEMPLATES_DIR");
  Reflect.deleteProperty(env, "DRUCK_ENGINE");
  return spawnSync("node", [CLI, ...args], { cwd: root, env, encoding: "utf8" });
}
const at = (rel: string) => path.join(root, rel);
const read = (rel: string) => fs.readFileSync(at(rel), "utf8");
const render = (...args: string[]) => druck("render", ...args, "--engine", "local");

/** Fails in LaTeX, not before. */
const FAILING = ":::raw{format=latex}\n\\undefinedmacro\n:::\n";

/** Only in TeX's own log, not in what Tectonic prints. */
const TEX_LOG = "\\XeTeXLinkMargin=";

/** The files that `step` adds to the output folder. */
function newFiles(step: () => void): string[] {
  const before = new Set(fs.readdirSync(root));
  step();
  return fs.readdirSync(root).filter((name) => !before.has(name));
}

describe("the output folder", () => {
  it.skipIf(!hasTectonic)("keeps a document.pdf of the user", () => {
    const { status } = druck("render", "offer.md", "--engine", "local");
    expect(status).toBe(0);
    expect(fs.readFileSync(at("document.pdf"), "utf8")).toBe(OWN_PDF);
    expect(fs.existsSync(at("document.log"))).toBe(false);
    expect(fs.existsSync(at("offer.pdf"))).toBe(true);
  });

  it.skipIf(!hasTectonic)("keeps it when the render fails in LaTeX", () => {
    writeFiles(root, { "bad.md": "![x](nothere.png)\n" });
    expect(druck("render", "bad.md", "--engine", "local").status).toBe(1);
    expect(fs.readFileSync(at("document.pdf"), "utf8")).toBe(OWN_PDF);
    expect(fs.existsSync(at("document.log"))).toBe(false);
  });

  it.skipIf(!hasTectonic)("does not let the log replace an --out without .pdf", () => {
    const { status } = druck("render", "offer.md", "--out", "result", "--engine", "local");
    expect(status).toBe(0);
    expect(fs.readFileSync(at("result"), "utf8")).toMatch(/^%PDF/);
  });

  it.skipIf(!hasTectonic)("creates a missing folder for --out", () => {
    const { status } = druck(
      "render",
      "offer.md",
      "--out",
      "dist/sub/offer.pdf",
      "--engine",
      "local",
    );
    expect(status).toBe(0);
    expect(fs.existsSync(at("dist/sub/offer.pdf"))).toBe(true);
  });

  it("reports an output folder that is a file as a finding", () => {
    writeFiles(root, { dist: "a file" });
    const { status, stdout, stderr } = druck(
      "render",
      "offer.md",
      "--out",
      "dist/offer.pdf",
      "--engine",
      "local",
      "--json",
    );
    expect(status).toBe(1);
    const contract = JSON.parse(stdout);
    expect(contract.error.findings).toEqual([
      expect.objectContaining({ severity: "error", component: "document" }),
    ]);
    expect(contract.error.summary).toContain("dist");
    expect(stderr).not.toMatch(/\n\s+at /);
  });

  it("reports it for preview-component too", () => {
    writeFiles(root, { dist: "a file" });
    const { status, stdout } = druck(
      "preview-component",
      "-t",
      "base",
      "--name",
      "callout",
      "--out",
      "dist/p.pdf",
      "--engine",
      "local",
      "--json",
    );
    expect(status).toBe(1);
    expect(JSON.parse(stdout).error.summary).toContain("dist");
  });
});

describe.skipIf(!hasTectonic)("the log", () => {
  it("is not written after a success", () => {
    writeFiles(root, { "offer.log": OWN_PDF });
    expect(newFiles(() => expect(render("offer.md").status).toBe(0))).toEqual(["offer.pdf"]);
    expect(read("offer.log")).toBe(OWN_PDF);
  });

  it("goes to <name>.druck.log after a failure", () => {
    writeFiles(root, { "offer.md": FAILING, "offer.log": OWN_PDF });
    const added = newFiles(() => {
      const { status, stderr } = render("offer.md");
      expect(status).toBe(1);
      expect(stderr).toContain("\nLog: offer.druck.log\n");
    });
    expect(added).toEqual(["offer.druck.log"]);
    expect(read("offer.log")).toBe(OWN_PDF);
    const log = read("offer.druck.log");
    // Tectonic's output, then TeX's own log.
    const output = log.indexOf("error: document.tex:");
    expect(output).toBeGreaterThanOrEqual(0);
    expect(log.indexOf("\ndocument.log:\n")).toBeGreaterThan(output);
    expect(log.indexOf(TEX_LOG)).toBeGreaterThan(log.indexOf("\ndocument.log:\n"));
  });

  it("is named in the JSON, also by preview-component", () => {
    writeFiles(root, { "offer.md": FAILING });
    expect(JSON.parse(render("offer.md", "--out", "dist/x.pdf", "--json").stdout).log).toBe(
      "dist/x.druck.log",
    );
    const preview = ["preview-component", "-t", "base", "--name", "callout", "--out", "p.pdf"];
    const params = [
      "--params",
      '{"title":"x"}',
      "--children",
      "::raw[\\undefinedmacro]{format=latex}",
      "--engine",
      "local",
    ];
    const json = JSON.parse(druck(...preview, ...params, "--json").stdout);
    expect(json).toMatchObject({ status: "error", log: "p.druck.log" });
    expect(druck(...preview, ...params).stderr).toContain("\nLog: p.druck.log\n");
  });

  it("is absent from the JSON after a success", () => {
    expect(JSON.parse(render("offer.md", "--json").stdout)).not.toHaveProperty("log");
  });

  it("never replaces a document named *.log", () => {
    writeFiles(root, { "notes.log": "# Notes\n" });
    expect(render("notes.log").status).toBe(0);
    expect(read("notes.log")).toBe("# Notes\n");
  });

  it("is left out when its path is the document", () => {
    writeFiles(root, { "offer.druck.log": FAILING });
    const { status, stdout } = render("offer.druck.log", "--out", "offer.pdf", "--json");
    expect(status).toBe(1);
    expect(JSON.parse(stdout)).not.toHaveProperty("log");
    expect(read("offer.druck.log")).toBe(FAILING);
  });

  it("does not follow a symlink", () => {
    writeFiles(root, { "offer.md": FAILING, "own.txt": OWN_PDF });
    fs.symlinkSync("own.txt", at("offer.druck.log"));
    expect(render("offer.md").status).toBe(1);
    expect(read("own.txt")).toBe(OWN_PDF);
    expect(read("offer.druck.log")).toContain(TEX_LOG);
  });

  it("does not change the result when it cannot be written", () => {
    writeFiles(root, { "offer.md": FAILING, "offer.druck.log/x": "" });
    const added = newFiles(() => {
      const { status, stdout } = render("offer.md", "--json");
      expect(status).toBe(1);
      const contract = JSON.parse(stdout);
      expect(contract).not.toHaveProperty("log");
      expect(contract.error.summary).toContain("Undefined control sequence");
    });
    expect(added).toEqual([]);
  });
});

describe("--out", () => {
  it.each(["2026", "2026/", "new/"])("that names a folder (%s) is an error", (out) => {
    writeFiles(root, { "2026/x": "" });
    const added = newFiles(() => {
      const { status, stdout } = render("offer.md", "--out", out, "--json");
      expect(status).toBe(1);
      const message = `${out} is a folder. Name a PDF file with --out.`;
      expect(JSON.parse(stdout).error).toEqual({
        summary: message,
        findings: [{ severity: "error", component: "document", message }],
      });
    });
    expect(added).toEqual([]);
    expect(fs.readdirSync(at("2026"))).toEqual(["x"]);
  });

  it.skipIf(!hasTectonic)("counts as not given when it is empty", () => {
    expect(newFiles(() => expect(render("offer.md", "--out=").status).toBe(0))).toEqual([
      "offer.pdf",
    ]);
  });

  it("must not be empty for preview-component", () => {
    const added = newFiles(() => {
      const preview = ["preview-component", "-t", "base", "--name", "callout", "--out="];
      const { status, stdout, stderr } = druck(...preview, "--engine", "local");
      expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
      expect(stderr).toContain("Name a PDF file with --out.");
      expect(stderr).not.toMatch(/\n\s+at /);
    });
    expect(added).toEqual([]);
  });

  it.skipIf(!hasTectonic)("replaces a symlink, not the file behind it", () => {
    writeFiles(root, { "latest.md": "# Latest\n", "v1.pdf": OWN_PDF });
    fs.symlinkSync("v1.pdf", at("latest.pdf"));
    expect(newFiles(() => expect(render("latest.md").status).toBe(0))).toEqual([]);
    expect(read("v1.pdf")).toBe(OWN_PDF);
    expect(fs.lstatSync(at("latest.pdf")).isFile()).toBe(true);
    expect(read("latest.pdf")).toMatch(/^%PDF/);
  });
});

describe("an --out that leads to the document", () => {
  const ignoresCase = fs.existsSync(import.meta.filename.toUpperCase());
  it.each([
    ["a symlink", "link.pdf", () => fs.symlinkSync("offer.md", at("link.pdf"))],
    ["a hard link", "hard.pdf", () => fs.linkSync(at("offer.md"), at("hard.pdf"))],
    ["a symlinked folder", "same/offer.md", () => fs.symlinkSync(".", at("same"))],
    ...(ignoresCase ? [["another case", "OFFER.MD", () => {}] as const] : []),
  ] as const)("is refused: %s", (_, out, prepare) => {
    prepare();
    const added = newFiles(() => {
      const { status, stdout, stderr } = render("offer.md", "--out", out, "--json");
      expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
      expect(stderr).toContain(
        "The PDF would replace the document offer.md. Name another file with --out.",
      );
      expect(stderr).not.toMatch(/\n\s+at /);
    });
    expect(added).toEqual([]);
    expect(read("offer.md")).toBe("# Offer\n");
  });

  it.skipIf(!hasTectonic)("may be the default one when only the folder is a symlink", () => {
    fs.symlinkSync(".", at("same"));
    expect(render("same/offer.md").status).toBe(0);
    expect(read("offer.pdf")).toMatch(/^%PDF/);
  });
});

describe("an option given twice", () => {
  it.each([
    [["render", "--in", "offer.md", "--in", "document.md"], "in"],
    [["render", "offer.md", "--in", "offer.md", "--in", "document.md"], "in"],
    [["render", "offer.md", "--out", "a.pdf", "--out", "b.pdf"], "out"],
    [["lint", "--in", "offer.md", "--in", "document.md"], "in"],
  ])("is a usage error: %j", (args, option) => {
    const { status, stdout, stderr } = druck(...args, "--json");
    expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
    expect(stderr).toContain(`Give --${option} only once.`);
    expect(stderr).not.toMatch(/\n\s+at /);
  });
});

describe("druck new", () => {
  it("reports an error as a message only", () => {
    const { status, stdout, stderr } = druck("new", "component", "--name", "q");
    expect(status).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).not.toMatch(/\n\s+at /);
    expect(stderr.trim().length).toBeGreaterThan(0);
  });

  it("reports an existing template the same way", () => {
    writeFiles(root, { "druckform.yaml": "" });
    expect(druck("new", "template", "--name", "t1").status).toBe(0);
    const { status, stdout, stderr } = druck("new", "template", "--name", "t1");
    expect(status).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain("already exists");
    expect(stderr).not.toMatch(/\n\s+at /);
  });
});

describe.skipIf(!hasTectonic)("a LaTeX error", () => {
  const findings = (text: string) => {
    writeFiles(root, { "offer.md": text });
    return JSON.parse(render("offer.md", "--json").stdout).error.findings;
  };

  it("is reported once and with umlauts as written", () => {
    const message =
      'für: Die Zeile "Königsstraße 12 in der Nähe" ist zu breit, bitte Größe ändern.';
    expect(findings(`Text\n\n:::raw{format=latex}\n\\errmessage{${message}}\n:::\n`)).toEqual([
      { severity: "error", component: "raw", message, file: "offer.md", line: 3 },
    ]);
  });

  it.each([
    ["is never closed", "", "\\end{document}"],
    ["is closed by another", ":::raw{format=latex}\n\\end{center}\n:::\n", "\\end{center}"],
  ])("names the place of an environment that %s", (_, rest, closedBy) => {
    const text = `One\n\nTwo\n\n:::raw{format=latex}\n\\begin{itemize}\n\\item a\n:::\n\nAfter\n\n${rest}`;
    const found = findings(text);
    expect(found).toMatchObject([{ component: "raw", file: "offer.md", line: 5 }]);
    expect(found[0].message).toContain(`ended by ${closedBy}`);
  });
});
