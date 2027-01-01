import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { releasedImage } from "../scripts/check-image.ts";

/** A `docker` that writes its arguments to `args` next to it, then runs `script`. */
function fakeDocker(script: string): { docker: string; args: () => string } {
  const dir = mkdtempSync(join(tmpdir(), "check-image-"));
  const docker = join(dir, "docker");
  writeFileSync(docker, `#!/bin/sh\necho "$@" > "${dir}/args"\n${script}\n`, { mode: 0o755 });
  return { docker, args: () => readFileSync(join(dir, "args"), "utf8").trim() };
}

it("returns the image of a released version", () => {
  const { docker, args } = fakeDocker("echo '{}'");
  expect(releasedImage("0.8.0", docker)).toBe("ghcr.io/druckform/druckform:0.8.0");
  expect(args()).toBe("manifest inspect ghcr.io/druckform/druckform:0.8.0");
});

it.each(["manifest unknown", "no such manifest: ghcr.io/druckform/druckform:0.0.1"])(
  "asks for a released version when docker says %s",
  (message) => {
    const { docker } = fakeDocker(`echo "${message}" >&2; exit 1`);
    expect(() => releasedImage("0.0.1", docker)).toThrow(
      "druckform 0.0.1 has no Docker image. Choose a released version.",
    );
  },
);

it("shows docker's message when the check itself fails", () => {
  const { docker } = fakeDocker('echo "toomanyrequests: slow down" >&2; exit 1');
  expect(() => releasedImage("0.8.0", docker)).toThrow(
    "cannot check ghcr.io/druckform/druckform:0.8.0: toomanyrequests: slow down",
  );
});

it("says when docker can't be started", () => {
  expect(() => releasedImage("0.8.0", "/nowhere/docker")).toThrow("cannot run /nowhere/docker");
});
