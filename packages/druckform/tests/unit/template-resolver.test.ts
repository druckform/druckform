import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import * as componentLoader from "../../src/component/loader.js";
import { loadAllTemplates } from "../../src/template/loader.js";
import { resolveTemplate } from "../../src/template/resolver.js";

function makeTempTemplates(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-test-"));
  // base template with infobox
  const baseDir = path.join(dir, "base");
  fs.mkdirSync(path.join(baseDir, "components"), { recursive: true });
  fs.writeFileSync(
    path.join(baseDir, "template.yaml"),
    `
name: base
description: Base template
components:
  infobox:
    source: components/infobox.component.yaml
`,
  );
  fs.writeFileSync(
    path.join(baseDir, "components", "infobox.component.yaml"),
    `
name: infobox
description: An info box
params:
  title: { type: string, required: true }
  accent: { type: token, required: false, default: accentColor }
slots:
  children: true
emits: |
  \\begin{infobox}{{{accent}}}{{{title}}}
  {{children}}
  \\end{infobox}
`,
  );
  // report template that extends base with a partial override
  const reportDir = path.join(dir, "report");
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(
    path.join(reportDir, "template.yaml"),
    `
name: report
extends: base
components:
  infobox:
    extends: base.infobox
    defaults:
      accent: warningColor
`,
  );
  return dir;
}

describe("resolveTemplate", () => {
  it("resolves a base template with no parent", async () => {
    const dir = makeTempTemplates();
    const all = loadAllTemplates(dir);
    const resolved = await resolveTemplate("base", all);
    expect(resolved.name).toBe("base");
    expect(resolved.extendsChain).toEqual(["base"]);
    expect(resolved.components).toHaveProperty("infobox");
  });

  it("inherits components from parent template", async () => {
    const dir = makeTempTemplates();
    const all = loadAllTemplates(dir);
    const resolved = await resolveTemplate("report", all);
    expect(resolved.extendsChain).toEqual(["base", "report"]);
    expect(resolved.components).toHaveProperty("infobox");
  });

  it("merges defaults in type-a partial override", async () => {
    const dir = makeTempTemplates();
    const all = loadAllTemplates(dir);
    const resolved = await resolveTemplate("report", all);
    expect(resolved.components.infobox?.defaults.accent).toBe("warningColor");
  });

  it("merges template style down the extends chain (child wins per key)", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-style-"));
    fs.mkdirSync(path.join(dir, "base"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "base", "template.yaml"),
      'name: base\ncomponents: {}\nstyle:\n  tokens:\n    colors:\n      accent: "#111111"\n      warning: "#222222"\n',
    );
    fs.mkdirSync(path.join(dir, "child"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "child", "template.yaml"),
      'name: child\nextends: base\ncomponents: {}\nstyle:\n  tokens:\n    colors:\n      accent: "#999999"\n',
    );
    const resolved = await resolveTemplate("child", loadAllTemplates(dir));
    expect(resolved.style?.tokens.colors?.accent).toBe("#999999"); // child overrides
    expect(resolved.style?.tokens.colors?.warning).toBe("#222222"); // inherited from base
  });

  it("throws on circular inheritance", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-circ-"));
    fs.mkdirSync(path.join(dir, "a"), { recursive: true });
    fs.writeFileSync(path.join(dir, "a", "template.yaml"), "name: a\nextends: b\ncomponents: {}");
    fs.mkdirSync(path.join(dir, "b"), { recursive: true });
    fs.writeFileSync(path.join(dir, "b", "template.yaml"), "name: b\nextends: a\ncomponents: {}");
    const all = loadAllTemplates(dir);
    await expect(resolveTemplate("a", all)).rejects.toThrow("Circular");
  });
});

describe("ResolvedComponentEntry.templateDir", () => {
  it("points at the dir of the template that defines each component", async () => {
    const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
    const t = await resolveTemplate("report", loadAllTemplates(BUNDLED));
    // An inherited shell from `base` resolves to the base template dir.
    expect(t.components.document.templateDir).toBe(path.join(BUNDLED, "base"));
    // `callout` is now defined by `base` (report no longer has its own copy).
    expect(t.components.callout.templateDir).toBe(path.join(BUNDLED, "base"));
    // override.extends (partial override) keeps the parent's defining dir
    expect(t.components.infobox.templateDir).toBe(path.join(BUNDLED, "base"));
  });
});

describe("cross-name component extends", () => {
  const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
  const FIXTURES = path.resolve(import.meta.dirname, "../fixtures/templates");

  it("aliases a differently-named parent component", async () => {
    const all = loadAllTemplates(BUNDLED, FIXTURES);
    const resolved = await resolveTemplate("aliasing", all);

    // Registered under the new key, backed by callout (infobox is itself an alias).
    expect(resolved.components.restated).toBeDefined();
    expect(resolved.components.restated?.sourcePath).toBe(resolved.components.callout?.sourcePath);
    expect(resolved.components.restated?.defaults).toMatchObject({
      variant: "info",
      accent: "accent",
    });
  });

  it("still supports same-name extends (report's infobox override)", async () => {
    const all = loadAllTemplates(BUNDLED, FIXTURES);
    const resolved = await resolveTemplate("report", all);
    expect(resolved.components.infobox?.defaults).toMatchObject({ accent: "warning" });
  });

  it("errors on an extends target that does not exist", async () => {
    const all = loadAllTemplates(BUNDLED, FIXTURES);
    // Previously the extends value was never parsed, so this silently resolved
    // to the same-named component instead of failing.
    await expect(resolveTemplate("aliasbad", all)).rejects.toThrow(
      /extends unknown parent 'base\.doesNotExist'/,
    );
  });
});

describe("aliases follow the effective parent", () => {
  const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
  const FIXTURES = path.resolve(import.meta.dirname, "../fixtures/templates");

  it("points every base alias at a child's auto-discovered callout override", async () => {
    const resolved = await resolveTemplate("aliasfollow", loadAllTemplates(BUNDLED, FIXTURES));
    const calloutPath = resolved.components.callout?.sourcePath;
    expect(calloutPath).toMatch(/aliasfollow[\\/]components[\\/]callout\.ts$/);
    for (const alias of ["note", "tip", "warning", "danger", "infobox"]) {
      expect(resolved.components[alias]?.sourcePath, alias).toBe(calloutPath);
    }
    expect(resolved.components.warning?.defaults.variant).toBe("warn");
    // report's same-name refinement of infobox survives the override.
    expect(resolved.components.infobox?.defaults).toMatchObject({
      variant: "info",
      accent: "warning",
    });
  });

  it("merges a re-declared alias's defaults over the inherited alias", async () => {
    const resolved = await resolveTemplate("aliasredeclare", loadAllTemplates(BUNDLED, FIXTURES));
    const calloutPath = resolved.components.callout?.sourcePath;
    expect(calloutPath).toMatch(/aliasredeclare/);
    expect(resolved.components.note?.sourcePath).toBe(calloutPath);
    expect(resolved.components.note?.defaults).toEqual({ variant: "info", accent: "warning" });
    expect(resolved.components.tip?.defaults.variant).toBe("tip");
  });

  it("does not carry an old alias's defaults or description to a new target", async () => {
    const resolved = await resolveTemplate("aliasretarget", loadAllTemplates(BUNDLED, FIXTURES));
    expect(resolved.components.note?.sourcePath).toBe(resolved.components.figure?.sourcePath);
    expect(resolved.components.note?.defaults).toEqual(resolved.components.figure?.defaults);
    expect(resolved.components.note?.description).toBe(resolved.components.figure?.description);
  });

  it("keeps aliases on the removed target's implementation when the target is tombstoned", async () => {
    const all = loadAllTemplates(BUNDLED, FIXTURES);
    const base = await resolveTemplate("base", all);
    const resolved = await resolveTemplate("aliasorphan", all);
    // The name is gone…
    expect(resolved.components.callout).toBeUndefined();
    // …but every alias keeps the implementation it resolved to when callout was removed.
    for (const alias of ["note", "tip", "warning", "danger", "infobox"]) {
      expect(resolved.components[alias]?.sourcePath, alias).toBe(
        base.components.callout?.sourcePath,
      );
    }
    expect(resolved.components.warning?.defaults.variant).toBe("warn");
  });

  it("freezes an alias-of-alias and a same-name refinement made before the tombstone", async () => {
    const all = loadAllTemplates(BUNDLED, FIXTURES);
    const base = await resolveTemplate("base", all);
    const resolved = await resolveTemplate("aliastombrefine", all);
    expect(resolved.components.callout).toBeUndefined();
    expect(resolved.components.infobox?.sourcePath).toBe(base.components.callout?.sourcePath);
    expect(resolved.components.infobox?.defaults).toEqual({ variant: "info", accent: "warning" });
    expect(resolved.components.restated?.sourcePath).toBe(base.components.callout?.sourcePath);
  });
});

describe("component order", () => {
  const BUNDLED = path.resolve(import.meta.dirname, "../../templates");
  const FIXTURES = path.resolve(import.meta.dirname, "../fixtures/templates");
  it("follows the merge order even when the first component loads last", async () => {
    const all = loadAllTemplates(BUNDLED, FIXTURES);
    const expected = Object.keys((await resolveTemplate("base", all)).components);
    const real = componentLoader.loadComponent;
    const spy = vi.spyOn(componentLoader, "loadComponent");
    let first = true;
    spy.mockImplementation(async (...args) => {
      const slow = first;
      first = false;
      if (slow) await new Promise((r) => setTimeout(r, 50));
      return real(...args);
    });
    try {
      const resolved = await resolveTemplate("base", all);
      expect(Object.keys(resolved.components)).toEqual(expected);
      expect(first).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });
});
