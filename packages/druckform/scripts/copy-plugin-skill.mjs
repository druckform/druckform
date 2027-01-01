// Copies druckform's own skill (claude-plugin/skills/druckform) into the package, so
// `druck kit new --plugin --standalone` and `druck kit pack --plugin` can hand it out.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.resolve(packageDir, "../../claude-plugin/skills/druckform");
const target = path.join(packageDir, "plugin-skill", "druckform");

if (!fs.existsSync(path.join(source, "SKILL.md"))) {
  console.error(`copy-plugin-skill: ${source}/SKILL.md is missing.`);
  process.exit(1);
}
fs.rmSync(target, { recursive: true, force: true });
fs.cpSync(source, target, { recursive: true });
