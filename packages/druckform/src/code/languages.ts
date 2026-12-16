import path from "node:path";
import hljs from "highlight.js";
import { all, createLowlight } from "lowlight";

export const PLAIN_LANGUAGES = ["text", "plain", "plaintext"];

/** Build files known by name, not extension. `.conf` is left unknown on purpose. */
const EXTRA_FILE_LANGUAGES: Record<string, string> = {
  dockerfile: "dockerfile",
  makefile: "makefile",
};

let aliasMap: Map<string, string> | undefined;

/** Lower-case name or alias → highlight.js language key. */
function aliases(): Map<string, string> {
  if (aliasMap) return aliasMap;
  aliasMap = new Map();
  for (const key of hljs.listLanguages()) {
    aliasMap.set(key.toLowerCase(), key);
    for (const alias of hljs.getLanguage(key)?.aliases ?? []) {
      if (!aliasMap.has(alias.toLowerCase())) aliasMap.set(alias.toLowerCase(), key);
    }
  }
  return aliasMap;
}

/** highlight.js language key for a name or alias; `"plain"` for plain text; else undefined. */
export function resolveLanguage(name: string): string | undefined {
  const n = name.trim().toLowerCase();
  if (PLAIN_LANGUAGES.includes(n)) return "plain";
  const key = aliases().get(n);
  return key === "plaintext" ? "plain" : key;
}

/** Language of a file from its extension (or its name, for Dockerfile and Makefile); "plain" for text files. */
export function languageFromFile(file: string): string | undefined {
  const base = path.basename(file).toLowerCase();
  const byName = EXTRA_FILE_LANGUAGES[base];
  if (byName) return byName;
  const ext = path.extname(base).slice(1);
  if (ext === "") return undefined;
  const lang = resolveLanguage(ext);
  return lang;
}

let instance: ReturnType<typeof createLowlight> | undefined;

/** One lowlight with every highlight.js language (the common set lacks nginx, dockerfile, …). */
export function lowlightInstance(): ReturnType<typeof createLowlight> {
  instance ??= createLowlight(all);
  return instance;
}
