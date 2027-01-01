import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { componentsCommand } from "../../src/commands/components.js";
import { templateProject } from "../helpers/template-project.js";

const PROJECT = templateProject(path.resolve(import.meta.dirname, "../fixtures/templates"));
afterAll(() => fs.rmSync(PROJECT, { recursive: true, force: true }));

async function runComponents(template: string) {
  const writes: string[] = [];
  vi.spyOn(process.stdout, "write").mockImplementation((s) => {
    writes.push(String(s));
    return true;
  });
  try {
    await componentsCommand(template, true, { cwd: PROJECT });
    return JSON.parse(writes.join(""));
  } finally {
    vi.restoreAllMocks();
  }
}

describe("components contract reports the registration key", () => {
  it("lists an alias under its own name, not the implementation's meta.name", async () => {
    const out = await runComponents("aliasing");
    const names = out.components.map((c: { name: string }) => c.name);
    // `restated` is backed by infobox; discovery must advertise the invocable name.
    expect(names).toContain("restated");
    expect(names).toContain("infobox");
  });
});
