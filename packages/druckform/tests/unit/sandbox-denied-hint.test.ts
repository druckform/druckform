import { describe, expect, it } from "vitest";
import { NO_PERMISSIONS } from "../../src/sandbox/permissions.js";
import { deniedHint, type OwnerInfo } from "../../src/sandbox/process.js";

const base: OwnerInfo = {
  kind: "kit",
  label: "kit '@acme/x'",
  declaredIn: "/home/u/.druckform/kits/@acme/x/1.0.0-abc-def/package.json",
  permissions: { ...NO_PERMISSIONS, env: [] },
  readDirs: [],
  projectDir: "/p",
};

describe("deniedHint", () => {
  it("tells the user of an installed kit to ask its author, not to edit the cached package.json", () => {
    expect(deniedHint({ ...base, installedKit: "@acme/x" }, "network")).toBe(
      `Kit '@acme/x' does not declare network. Ask its author to add it to "druckform.permissions" in the kit's package.json, or use another kit.`,
    );
  });

  it("tells a project or bundled kit where to declare the permission", () => {
    expect(deniedHint({ ...base, declaredIn: "/k/package.json" }, "network")).toBe(
      "The component needs the permission 'network'. Declare it under permissions in /k/package.json.",
    );
    expect(
      deniedHint({ ...base, kind: "project", declaredIn: "/p/druckform.yaml" }, "readProject"),
    ).toBe(
      "The component needs the permission 'readProject'. Declare it under permissions in /p/druckform.yaml.",
    );
  });
});
