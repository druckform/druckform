import { describe, expect, it } from "vitest";
import {
  batchSshCommand,
  npmrcRegistries,
  pickLsRemoteSha,
  pickNpmVersion,
} from "../../src/kit/install/fetch.js";

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);

describe("pickLsRemoteSha", () => {
  it("prefers the peeled commit of an annotated tag", () => {
    const out = `${A}\trefs/tags/v1.0.0\n${B}\trefs/tags/v1.0.0^{}\n`;
    expect(pickLsRemoteSha(out, "v1.0.0")).toEqual({ kind: "tag", sha: B });
  });

  it("prefers a tag over a branch of the same name", () => {
    const out = `${C}\trefs/heads/v1\n${A}\trefs/tags/v1\n`;
    expect(pickLsRemoteSha(out, "v1")).toEqual({ kind: "tag", sha: A });
  });

  it("takes a branch", () => {
    expect(pickLsRemoteSha(`${C}\trefs/heads/main\n`, "main")).toEqual({
      kind: "branch",
      sha: C,
    });
  });

  it("takes full tag and branch names, each only in its own namespace", () => {
    const out = `${A}\trefs/tags/v1\n${C}\trefs/heads/v1\n`;
    expect(pickLsRemoteSha(out, "refs/tags/v1")).toEqual({ kind: "tag", sha: A });
    expect(pickLsRemoteSha(out, "refs/heads/v1")).toEqual({ kind: "branch", sha: C });
  });

  it("refuses pull-request, merge-request and other refs", () => {
    const out = `${A}\trefs/pull/1/head\n${B}\trefs/merge-requests/2/head\n${C}\trefs/notes/x\n`;
    for (const ref of ["refs/pull/1/head", "refs/merge-requests/2/head", "refs/notes/x"]) {
      expect(pickLsRemoteSha(out, ref)).toBeUndefined();
    }
  });

  it("is undefined when nothing matches", () => {
    expect(pickLsRemoteSha("", "v9")).toBeUndefined();
  });
});

describe("pickNpmVersion", () => {
  it("reads a single version string", () => {
    expect(pickNpmVersion('"1.2.3"', "^1.0.0")).toBe("1.2.3");
  });

  it("picks the highest matching version from a list", () => {
    expect(pickNpmVersion('["1.0.0","1.4.0","2.0.0"]', "^1.0.0")).toBe("1.4.0");
  });

  it("is undefined for empty output or no match", () => {
    expect(pickNpmVersion("", "^1.0.0")).toBeUndefined();
    expect(pickNpmVersion('"2.0.0"', "^1.0.0")).toBeUndefined();
  });
});

describe("batchSshCommand", () => {
  it("makes ssh fail instead of prompting when the user chose no ssh command", () => {
    expect(batchSshCommand({}, undefined)).toBe("ssh -o BatchMode=yes");
    expect(batchSshCommand({ GIT_SSH_COMMAND: "" }, "")).toBe("ssh -o BatchMode=yes");
  });

  it("keeps the user's GIT_SSH_COMMAND, GIT_SSH or core.sshCommand", () => {
    expect(batchSshCommand({ GIT_SSH_COMMAND: "ssh -i key" }, undefined)).toBeUndefined();
    expect(batchSshCommand({ GIT_SSH: "/usr/local/bin/myssh" }, undefined)).toBeUndefined();
    expect(batchSshCommand({}, "ssh -i ~/.ssh/work")).toBeUndefined();
  });
});

describe("npmrcRegistries", () => {
  it("keeps only registry and scope registries; ignores every other setting", () => {
    const text = [
      "; comment",
      "# comment",
      "cache=./evil",
      "offline=true",
      "https-proxy=http://127.0.0.1:9/",
      "strict-ssl=false",
      "ca=xyz",
      "//npm.acme.test/:_authToken=secret",
      'registry = "https://r.example.test/"',
      "@acme:registry=https://npm.acme.test/",
      "[section]",
      "registry=https://ignored.test/",
    ].join("\r\n");
    expect([...npmrcRegistries(text, ".npmrc")]).toEqual([
      ["registry", "https://r.example.test/"],
      ["@acme:registry", "https://npm.acme.test/"],
    ]);
  });

  it("refuses a registry naming an environment variable, or one that is not http(s)", () => {
    const ref = `${"$"}{REG}`;
    expect(() => npmrcRegistries(`registry=${ref}\n`, "/p/.npmrc")).toThrow(
      `/p/.npmrc: 'registry=${ref}' uses an environment variable`,
    );
    expect(() => npmrcRegistries("@a:registry=file:/tmp/x\n", "/p/.npmrc")).toThrow(
      /not an http or https URL/,
    );
  });
});
