import { type LoadOptions, loadAll, YAMLException } from "js-yaml";

export { YAMLException };

/**
 * One YAML document, or `undefined` for an empty or comment-only source. js-yaml 5's
 * `load` throws on those; druckform treats them as "nothing written", as js-yaml 4 did.
 */
export function loadYaml(text: string, options?: LoadOptions): unknown {
  const docs = loadAll(text, options);
  if (docs.length > 1) {
    throw new YAMLException("expected a single document, but found more than one");
  }
  return docs[0];
}
