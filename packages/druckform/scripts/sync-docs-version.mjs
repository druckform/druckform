#!/usr/bin/env node
// Writes the version in packages/druckform/package.json into the commands and examples of the
// documentation: the tag of the Docker image, the npm package, and the versions a kit lists.
//
// `pnpm run version` runs this after `changeset version`, so the version PR updates both together.
// docs-version.test.ts fails if they differ.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** What to look for, and what has to stand there. */
function rules(root) {
  const packageJson = path.join(root, "packages/druckform/package.json");
  const { version } = JSON.parse(fs.readFileSync(packageJson, "utf8"));
  const minor = version.split(".").slice(0, 2).join(".");
  return [
    [/\bdruckform:\d+\.\d+\.\d+(?:-[\w.]+)?/g, `druckform:${version}`],
    [/@druckform\/core@\d+\.\d+\.\d+(?:-[\w.]+)?/g, `@druckform/core@${version}`],
    [/"versions": \["\d+\.\d+"\]/g, `"versions": ["${minor}"]`],
  ];
}

/** The READMEs and the pages in the folders of `docs/`, without the old plans. */
function documentationFiles(root) {
  const pages = fs
    .readdirSync(path.join(root, "docs"), { recursive: true })
    .map((file) => file.split(path.sep).join("/"))
    .filter((file) => /^(?!superpowers\/)[^/]+\/.*\.md$/.test(file))
    .sort();
  return ["README.md", "packages/druckform/README.md", ...pages.map((file) => `docs/${file}`)];
}

/** One message for each place in the documentation that names another version. */
export function versionProblems(root) {
  const problems = [];
  for (const file of documentationFiles(root)) {
    const lines = fs.readFileSync(path.join(root, file), "utf8").split("\n");
    for (const [i, line] of lines.entries()) {
      for (const [pattern, wanted] of rules(root)) {
        for (const [found] of line.matchAll(pattern)) {
          if (found === wanted) continue;
          problems.push(
            `${file}:${i + 1}: '${found}' should be '${wanted}'. ` +
              "Run `node packages/druckform/scripts/sync-docs-version.mjs`.",
          );
        }
      }
    }
  }
  return problems;
}

/** Updates the documentation and returns the files it changed. */
export function syncDocsVersion(root) {
  const changed = [];
  for (const file of documentationFiles(root)) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    const updated = rules(root).reduce((t, [pattern, wanted]) => t.replace(pattern, wanted), text);
    if (updated === text) continue;
    fs.writeFileSync(path.join(root, file), updated);
    changed.push(file);
  }
  return changed;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const file of syncDocsVersion(ROOT)) console.log(`updated ${file}`);
}
