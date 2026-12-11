import fs from "node:fs";
import { DocumentError } from "../parse/document-error.js";
import { extractFrontmatter } from "../parse/frontmatter.js";
import type { Profile, ProfileInfo } from "../sdk/types.js";

const PROFILES: readonly Profile[] = ["client", "internal"];

/**
 * Resolves the visibility profile. Flags beat frontmatter (`profile:`, `drafts:`),
 * which beat the defaults (`client`, drafts hidden).
 */
export function resolveProfile(
  flags: { profile?: string | undefined; includeDrafts?: boolean | undefined },
  frontmatter: Record<string, string>,
): ProfileInfo {
  const raw = flags.profile ?? frontmatter.profile;
  let name: Profile = "client";
  if (raw !== undefined) {
    if (!PROFILES.includes(raw as Profile)) {
      throw new DocumentError(`profile must be 'client' or 'internal' (got '${raw}')`);
    }
    name = raw as Profile;
  }
  const source =
    flags.profile !== undefined ? "flag" : raw !== undefined ? "frontmatter" : "default";

  let includeDrafts = false;
  let draftsSource: ProfileInfo["draftsSource"] = "default";
  if (flags.includeDrafts !== undefined) {
    includeDrafts = flags.includeDrafts;
    draftsSource = "flag";
  } else if (frontmatter.drafts !== undefined) {
    includeDrafts = frontmatter.drafts === "true";
    draftsSource = "frontmatter";
  }
  return { name, source, includeDrafts, draftsSource };
}

/** Like `resolveProfile`, but `undefined` instead of throwing (for contracts emitted after a failure). */
export function tryResolveProfile(
  flags: { profile?: string | undefined; includeDrafts?: boolean | undefined },
  frontmatter: Record<string, string>,
): ProfileInfo | undefined {
  try {
    return resolveProfile(flags, frontmatter);
  } catch {
    return undefined;
  }
}

/** The one-line summary printed first in text mode, e.g. `Profile: client (default) · drafts: hidden`. */
export function formatProfileLine(p: ProfileInfo): string {
  const source = p.source === "flag" ? "--profile" : p.source;
  const draftsSuffix =
    p.draftsSource === "flag"
      ? " (--include-drafts)"
      : p.draftsSource === "frontmatter"
        ? " (frontmatter)"
        : "";
  return `Profile: ${p.name} (${source}) · drafts: ${p.includeDrafts ? "included" : "hidden"}${draftsSuffix}`;
}

/** Frontmatter of the root file only; `{}` when it cannot be read (used after a parse failure). */
export function readRootFrontmatter(inFile: string): Record<string, string> {
  try {
    return extractFrontmatter(fs.readFileSync(inFile, "utf8").split("\n")).frontmatter;
  } catch {
    return {};
  }
}
