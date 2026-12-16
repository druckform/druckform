import { describe, expect, it } from "vitest";
import { languageFromFile, resolveLanguage } from "../../src/code/languages.js";

describe("resolveLanguage", () => {
  it("matches names and aliases, ignoring case", () => {
    expect(resolveLanguage("Python")).toBe("python");
    expect(resolveLanguage("py")).toBe("python");
    expect(resolveLanguage("yml")).toBe("yaml");
    expect(resolveLanguage("sh")).toBe("bash");
    expect(resolveLanguage("dockerfile")).toBe("dockerfile");
    expect(resolveLanguage("nginx")).toBe("nginx");
  });
  it("knows plain and unknown names", () => {
    expect(resolveLanguage("TEXT")).toBe("plain");
    expect(resolveLanguage("klingon")).toBeUndefined();
  });
});

describe("languageFromFile", () => {
  it("uses the extension, or the base name for build files", () => {
    expect(languageFromFile("deploy/app.ts")).toBe("typescript");
    expect(languageFromFile("x/settings.yml")).toBe("yaml");
    expect(languageFromFile("Dockerfile")).toBe("dockerfile");
  });
  it("does not guess", () => {
    expect(languageFromFile("nginx.conf")).toBeUndefined();
    expect(languageFromFile("README")).toBeUndefined();
  });
  it("knows plain text files", () => {
    expect(languageFromFile("notes.txt")).toBe("plain");
  });
});
