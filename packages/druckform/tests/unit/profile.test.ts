import { describe, expect, it } from "vitest";
import { formatProfileLine, resolveProfile } from "../../src/commands/profile.js";

describe("resolveProfile", () => {
  it("defaults to client with drafts hidden", () => {
    expect(resolveProfile({}, {})).toEqual({
      name: "client",
      source: "default",
      includeDrafts: false,
      draftsSource: "default",
    });
  });

  it("reads the profile from frontmatter", () => {
    const p = resolveProfile({}, { profile: "internal" });
    expect(p.name).toBe("internal");
    expect(p.source).toBe("frontmatter");
  });

  it("lets the flag beat frontmatter", () => {
    const p = resolveProfile({ profile: "client" }, { profile: "internal" });
    expect(p.name).toBe("client");
    expect(p.source).toBe("flag");
  });

  it("resolves drafts from frontmatter and flag", () => {
    expect(resolveProfile({}, { drafts: "true" })).toMatchObject({
      includeDrafts: true,
      draftsSource: "frontmatter",
    });
    expect(resolveProfile({}, { drafts: "false" })).toMatchObject({
      includeDrafts: false,
      draftsSource: "frontmatter",
    });
    expect(resolveProfile({ includeDrafts: true }, {})).toMatchObject({
      includeDrafts: true,
      draftsSource: "flag",
    });
  });

  it("rejects an unknown profile", () => {
    expect(() => resolveProfile({}, { profile: "public" })).toThrow(
      /profile must be 'client' or 'internal' \(got 'public'\)/,
    );
  });
});

describe("formatProfileLine", () => {
  it("formats the default", () => {
    expect(formatProfileLine(resolveProfile({}, {}))).toBe(
      "Profile: client (default) · drafts: hidden",
    );
  });

  it("formats an internal profile with the drafts flag", () => {
    expect(
      formatProfileLine(resolveProfile({ includeDrafts: true }, { profile: "internal" })),
    ).toBe("Profile: internal (frontmatter) · drafts: included (--include-drafts)");
  });

  it("formats a flag profile with frontmatter drafts", () => {
    expect(formatProfileLine(resolveProfile({ profile: "client" }, { drafts: "false" }))).toBe(
      "Profile: client (--profile) · drafts: hidden (frontmatter)",
    );
  });
});
