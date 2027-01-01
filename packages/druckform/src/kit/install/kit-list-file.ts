import fs from "node:fs";
import path from "node:path";
import { druckformHome } from "../../home.js";
import { loadYaml } from "../../parse/yaml.js";
import { type KitDeclaration, parseKitDeclarations } from "./sources.js";

/** The user-wide kit list, `<druckform home>/kits.yaml`; empty when absent. */
export function readUserKits(): { file: string; kits: KitDeclaration[] } {
  const file = path.join(druckformHome(), "kits.yaml");
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { file, kits: [] };
    throw new Error(`${file} cannot be read: ${err instanceof Error ? err.message : String(err)}`);
  }
  const raw = loadYaml(text);
  if (raw === undefined || raw === null) return { file, kits: [] };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${file} must contain the key 'kits'.`);
  }
  const kits = parseKitDeclarations((raw as Record<string, unknown>).kits, file);
  const reference = kits.find((k) => k.source.kind === "user");
  if (reference !== undefined) {
    throw new Error(
      `${file}: kit '${reference.name}': 'user' is only allowed in a project's druckform.yaml.`,
    );
  }
  return { file, kits };
}

function entryLine(kit: KitDeclaration): string {
  // A reference to the user-wide list is written bare: `user`.
  const spec = kit.source.kind === "user" ? "user" : JSON.stringify(kit.spec);
  const value =
    kit.alias === undefined ? spec : `{ source: ${spec}, alias: ${JSON.stringify(kit.alias)} }`;
  return `  ${JSON.stringify(kit.name)}: ${value}`;
}

/** The top-level `kits:` key, plain or quoted. */
const KITS_KEY = /^(?:kits|"kits"|'kits')\s*:/;

/**
 * Replaces or appends the top-level `kits:` block of `file`, keeping every other byte. An
 * empty list removes the block. The block ends at the last indented line before the next
 * line that starts at column 0 and is not a comment or blank.
 */
export function writeKitsBlock(file: string, kits: KitDeclaration[]): void {
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const lines = text === "" ? [] : text.split("\n");
  const endsWithNewline = text.endsWith("\n");
  if (endsWithNewline) lines.pop();

  const start = lines.findIndex((l) => KITS_KEY.test(l));
  const block = kits.length === 0 ? [] : ["kits:", ...kits.map(entryLine)];
  let result: string[];
  if (start === -1) {
    if (block.length === 0) return;
    result = [...lines, ...block];
  } else {
    const head = (lines[start] as string).replace(KITS_KEY, "").replace(/#.*$/, "").trim();
    if (head !== "") {
      throw new Error(`The 'kits' entry in ${file} is not a plain block; edit it by hand.`);
    }
    let last = start;
    for (let i = start + 1; i < lines.length; i++) {
      const l = lines[i] as string;
      if (/^\s/.test(l) && l.trim() !== "") last = i;
      else if (l.trim() === "" || l.startsWith("#")) continue;
      else break;
    }
    result = [...lines.slice(0, start), ...block, ...lines.slice(last + 1)];
  }
  const body = result.join("\n");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, result.length === 0 ? "" : `${body}\n`, "utf8");
}
