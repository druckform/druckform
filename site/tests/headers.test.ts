import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** The rules of `public/_headers`: a path, then its headers on indented lines. */
function rules(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  let path = "";
  const file = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
  for (const line of file.split("\n")) {
    if (line.trim() === "" || line.startsWith("#")) continue;
    if (/^\s/.test(line)) out[path]?.push(line.trim());
    else {
      path = line.trim();
      out[path] = [];
    }
  }
  return out;
}

it("sends the security headers with every file", () => {
  expect(rules()["/*"]).toEqual([
    "X-Content-Type-Options: nosniff",
    "Referrer-Policy: strict-origin-when-cross-origin",
  ]);
});

it("caches only files with a hash in their name for good", () => {
  const cached = Object.entries(rules()).filter(([, headers]) =>
    headers.some((h) => /^cache-control:/i.test(h)),
  );
  expect(cached).toEqual([["/_astro/*", ["Cache-Control: public, max-age=31556952, immutable"]]]);
});
