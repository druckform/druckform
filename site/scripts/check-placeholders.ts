import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Whether `SITE_PUBLISH` asks for a site that can be published. */
export function isPublishing(value: string | undefined): boolean {
  return !["", "false", "0"].includes(value ?? "");
}

/**
 * Finds the details that are still missing on the legal page, written as `[name]`.
 * Returns one message per placeholder. Only a site that is to be published needs them.
 */
export function checkPlaceholders(distDir: string, publish: boolean): string[] {
  if (!publish) return [];
  const file = join(distDir, "legal/index.html");
  if (!existsSync(file)) return ["/legal/: the page is missing"];
  const text = readFileSync(file, "utf8")
    .replace(/<(script|style)\b.*?<\/\1>/gis, "")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ");
  return (text.match(/\[[^\]]+\]/g) ?? []).map((p) => `/legal/: ${p} is still a placeholder`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = checkPlaceholders(
    process.argv[2] ?? "dist",
    isPublishing(process.env.SITE_PUBLISH),
  );
  for (const p of problems) console.error(p);
  if (problems.length > 0) {
    console.error("The site can't be published. Fill in src/pages/legal.astro.");
    process.exit(1);
  }
}
