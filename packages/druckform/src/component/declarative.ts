import fs from "node:fs";
import { z } from "zod";
import { loadYaml } from "../parse/yaml.js";
import { escapeTeX } from "../sdk/tex.js";
import type { ComponentDef, ComponentForm, RenderCtx } from "../sdk/types.js";
import { paramsJsonSchema } from "./json-schema.js";
import { assertValidPart, partLatex } from "./part.js";
import { localChecks } from "./schema-checks.js";

/** Slots of the `document` shell. */
export const DOCUMENT_SLOTS: ReadonlySet<string> = new Set([
  "stylePreamble",
  "componentPreamble",
  "documentclass",
  "body",
]);

interface ParamSpec {
  /** `token` → switch macro (`\\druckAccent`); `color` → bare colour name (`druckAccent`). */
  type: "string" | "token" | "color";
  required?: boolean;
  default?: string;
}

interface DeclarativeComponentYaml {
  name: string;
  description: string;
  params: Record<string, ParamSpec>;
  slots?: { children?: boolean };
  emits: string;
  preamble?: string;
  requiredTokens?: string[];
  example?: string;
  form?: ComponentForm;
  /** Reference type of the labels this component writes; enables the `{{label}}` slot. */
  ref?: string;
}

export function loadDeclarativeComponent(yamlPath: string): ComponentDef {
  const raw_yaml = fs.readFileSync(yamlPath, "utf8");
  const spec = loadYaml(raw_yaml) as DeclarativeComponentYaml;
  // Only a part may leave `params` out, because it never has any.
  const paramSpecs = spec.form === "part" ? (spec.params ?? {}) : spec.params;

  // Build Zod schema from param specs
  const shape: Record<string, z.ZodTypeAny> = {};
  const requiredTokens = new Set<string>();

  for (const [name, param] of Object.entries(paramSpecs)) {
    if (param.type === "token" || param.type === "color") {
      // Token/colour params: default is the token name
      const defaultToken = param.default ?? name;
      requiredTokens.add(defaultToken);
      const field = z.string().default(defaultToken);
      shape[name] = field;
    } else {
      // String params
      let field: z.ZodTypeAny = z.string();
      if (!param.required) {
        field = param.default !== undefined ? field.default(param.default) : field.optional();
      }
      shape[name] = field;
    }
  }

  // Explicitly declared token dependencies (e.g. tokens hardcoded in emits/preamble
  // that the param-derived detection cannot see).
  for (const token of spec.requiredTokens ?? []) {
    requiredTokens.add(token);
  }

  const schema = z.object(shape);
  const jsonSchema = paramsJsonSchema(schema);
  const acceptsChildren = spec.slots?.children === true;

  const isSlot = (name: string) =>
    Object.hasOwn(paramSpecs, name) ||
    name === "label" ||
    (name === "children" && acceptsChildren) ||
    name.startsWith("fm.") ||
    DOCUMENT_SLOTS.has(name);

  // Compile the emits template into a render function
  // Slots: {{paramName}} for escaped text, {{children}} for raw LaTeX
  const render = (
    params: unknown,
    children: string,
    ctx: RenderCtx,
    element?:
      | import("../sdk/types.js").BlockElement
      | import("../sdk/types.js").DocumentLayout
      | import("../sdk/types.js").ChartData,
  ): string => {
    const validated = schema.parse(params);
    // Params are filled in escaped, tokens as macros.
    const values = new Map<string, string>();
    for (const [name, param] of Object.entries(paramSpecs)) {
      const value = (validated as Record<string, string | undefined>)[name];
      if (param.type === "token") values.set(name, ctx.token(value ?? param.default ?? name));
      else if (param.type === "color") values.set(name, ctx.color(value ?? param.default ?? name));
      else if (value !== undefined) values.set(name, escapeTeX(value));
    }

    /** What is printed for a slot; undefined when there is nothing to fill in. */
    const fill = (name: string): string | undefined => {
      const value = values.get(name);
      if (value !== undefined) return value;
      // The component's own label for its `id` param (raw, already sanitised). The type may
      // come from the component this one overrides, so `spec.ref` can be absent; `ctx.label`
      // throws when there is none. A param named `label` comes first.
      if (name === "label") {
        const id = (validated as Record<string, string | undefined>).id;
        const label = Object.hasOwn(paramSpecs, "label") ? "" : ctx.label(id ?? "");
        return id === undefined ? "" : label;
      }
      if (name === "children" && acceptsChildren) return children;
      if (name.startsWith("fm.")) {
        const key = name.slice("fm.".length);
        const frontmatter = ctx.frontmatter ?? {};
        return Object.hasOwn(frontmatter, key) ? escapeTeX(frontmatter[key] ?? "") : undefined;
      }
      // Raw LaTeX, only for the page layout.
      if (element?.kind === "document") {
        if (name === "stylePreamble") return element.stylePreamble;
        if (name === "componentPreamble") return element.componentPreamble;
        if (name === "documentclass") return element.documentclass;
        if (name === "body") return "DRUCKFORM_BODY";
        if (name.startsWith("part.")) return partLatex(element.parts, name.slice("part.".length));
      }
      return undefined;
    };

    // One pass, so inserted text is never read as a slot. `{{ name }}` means `{{name}}`.
    return spec.emits.replace(
      /\{\{\s*([^{}]+?)\s*\}\}/g,
      (written, name: string) => fill(name) ?? (isSlot(name) ? `{{${name}}}` : written),
    );
  };

  const def: ComponentDef = {
    meta: {
      name: spec.name,
      description: spec.description,
      acceptsChildren,
      form: spec.form ?? "container",
      ...(spec.ref !== undefined ? { ref: spec.ref } : {}),
      ...(spec.example !== undefined ? { example: spec.example } : {}),
      requiredTokens: [...requiredTokens],
    },
    schema,
    checks: localChecks(schema),
    jsonSchema,
    render,
    requiredTokens,
    ...(spec.preamble !== undefined ? { preamble: spec.preamble } : {}),
  };
  assertValidPart(def, yamlPath);
  return def;
}
