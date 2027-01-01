import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { ENGINE_CORE } from "../../src/latex/composer.js";
import { engineCore, LANGS } from "../../src/latex/document-settings.js";
import { PREWARMED_PACKAGES } from "../../src/latex/prewarmed.js";
import { loadCatalog } from "../../src/template/catalog.js";
import { resolveTemplate } from "../../src/template/resolver.js";
import { addConsultingKit, RUNS_KIT_CODE } from "../helpers/consulting-kit.js";

// The composer collects preamble blocks from EVERY component in a resolved
// template, not only the ones a given document happens to use (see
// composer.ts). That means adding a single component with a new
// \usepackage anywhere in a bundled template or the consulting kit makes every
// document with it pull that package at render time — which fails outright in the
// offline/sandboxed environment tectonic-prewarm.tex exists to avoid. This
// test is the guard: it fails loudly, naming the missing package, before
// that regression ever reaches a real (10-minute) Docker e2e run.
const PREWARM_TEX = path.resolve(import.meta.dirname, "../../../../docker/tectonic-prewarm.tex");

const USEPACKAGE_RE = /\\(?:usepackage|RequirePackage)(?:\[[^\]]*\])?\{([^}]+)\}/g;

function extractPackageNames(tex: string): Set<string> {
  const names = new Set<string>();
  for (const match of tex.matchAll(USEPACKAGE_RE)) {
    const group = match[1] ?? "";
    for (const name of group.split(",")) {
      const trimmed = name.trim();
      if (trimmed) names.add(trimmed);
    }
  }
  return names;
}

// The consulting kit declares no LaTeX packages of its own: the image has to have them.
beforeAll(async () => {
  await addConsultingKit({ global: true, cwd: os.tmpdir() });
});

describe("component preamble ↔ prewarm sync", () => {
  it("every package the components of a bundled template or the consulting kit can pull in is prewarmed", async () => {
    const prewarmTex = fs.readFileSync(PREWARM_TEX, "utf8");
    const prewarmedPackages = extractPackageNames(prewarmTex);

    const { templates, kits } = loadCatalog();
    expect([...kits.keys()]).toEqual(["@druckform/consulting-kit"]);
    const requiredPreamble = new Set<string>([ENGINE_CORE]);
    for (const option of Object.values(LANGS)) requiredPreamble.add(engineCore(option));

    const toCheck = [
      ...["base", "report", "examples"].map((name) => resolveTemplate(name, templates)),
      // Its code runs only on Node 26 or later; CI's Node 26 job checks it.
      ...(RUNS_KIT_CODE
        ? [resolveTemplate("base", templates, { kits, use: [{ kit: "consulting" }] })]
        : []),
    ];
    for (const resolved of await Promise.all(toCheck)) {
      for (const entry of Object.values(resolved.components)) {
        if (entry.def.preamble) requiredPreamble.add(entry.def.preamble.trim());
      }
    }

    const requiredPackages = extractPackageNames([...requiredPreamble].join("\n"));

    const missing = [...requiredPackages].filter((name) => !prewarmedPackages.has(name));
    expect(
      missing,
      `Package(s) ${missing.join(", ")} are \\usepackage-d by a bundled component but absent from docker/tectonic-prewarm.tex — add them there (and exercise the feature they enable) or the offline Docker image cannot render documents that use this component.`,
    ).toEqual([]);
  });

  it("lists exactly the packages docker/tectonic-prewarm.tex warms", () => {
    const prewarmTex = fs.readFileSync(PREWARM_TEX, "utf8");
    expect(new Set(PREWARMED_PACKAGES)).toEqual(extractPackageNames(prewarmTex));
  });

  it("loads babel with every supported language option, english last", () => {
    const prewarmTex = fs.readFileSync(PREWARM_TEX, "utf8");
    const match = prewarmTex.match(/\\usepackage\[([^\]]*)\]\{babel\}/);
    const options = (match?.[1] ?? "").split(",").map((o) => o.trim());
    // Same option form the composer emits: shorthands off, then the language options.
    expect(options[0]).toBe("shorthands=off");
    expect([...options.slice(1)].sort()).toEqual(
      Object.values(LANGS)
        .flatMap((o) => o.split(","))
        .sort(),
    );
    // The last babel option is the main language: keep the warm document English.
    expect(options.at(-1)).toBe("english");
  });
});
