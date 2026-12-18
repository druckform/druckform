import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { approveCommand } from "../../src/commands/approve.js";
import { type Asker, isApproved } from "../../src/sandbox/approvals.js";
import { NO_PERMISSIONS } from "../../src/sandbox/permissions.js";

let root: string;
let home: string;
let out: string;
let err: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "druckform-approve-"));
  home = path.join(root, "home");
  fs.mkdirSync(home);
  out = "";
  err = "";
  vi.spyOn(console, "log").mockImplementation((s) => {
    out += `${s}\n`;
  });
  vi.spyOn(console, "error").mockImplementation((s) => {
    err += `${s}\n`;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

const asker = (interactive: boolean, answer = true): Asker => ({
  interactive,
  ask: async () => answer,
});
function makeProject(yaml: string): string {
  const dir = path.join(root, "proj");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "druckform.yaml"), yaml);
  return dir;
}

describe("approveCommand", () => {
  it("refuses without a terminal", async () => {
    const dir = makeProject("permissions:\n  network: true\n");
    expect(await approveCommand({ dir, asker: asker(false), home })).toBe(1);
    expect(err).toContain("druck approve needs a terminal. Run it yourself in a terminal.");
  });

  it("fails outside a project", async () => {
    const dir = path.join(root, "empty");
    fs.mkdirSync(dir);
    expect(await approveCommand({ dir, asker: asker(true), home })).toBe(1);
    expect(err).toContain("No druckform.yaml found");
  });

  it("says so when the project asks for nothing", async () => {
    const dir = makeProject("template: report\n");
    expect(await approveCommand({ dir, asker: asker(true), home })).toBe(0);
    expect(out).toContain("This project asks for no permissions.");
  });

  it("stores the approval when the user agrees", async () => {
    const dir = makeProject("permissions:\n  network: true\n");
    expect(await approveCommand({ dir, asker: asker(true), home })).toBe(0);
    expect(isApproved(dir, { ...NO_PERMISSIONS, env: [], network: true }, home)).toBe(true);
  });

  it("returns 1 when the user refuses", async () => {
    const dir = makeProject("permissions:\n  network: true\n");
    expect(await approveCommand({ dir, asker: asker(true, false), home })).toBe(1);
    expect(err).toContain("Nothing was approved.");
    expect(err).not.toContain("rendered");
  });
});
