import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * A new temporary project whose `templates/` folder is a copy of `templatesDir`. Each of
 * `documents` is copied next to its `druckform.yaml`: a file by its name, a folder's
 * contents. For tests whose fixture templates are not in a project. The caller removes it.
 */
export function templateProject(templatesDir: string, documents: string[] = []): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "druckform-tpl-project-")));
  fs.cpSync(templatesDir, path.join(dir, "templates"), { recursive: true });
  for (const doc of documents) {
    const to = fs.statSync(doc).isDirectory() ? dir : path.join(dir, path.basename(doc));
    fs.cpSync(doc, to, { recursive: true });
  }
  fs.writeFileSync(path.join(dir, "druckform.yaml"), "");
  return dir;
}
