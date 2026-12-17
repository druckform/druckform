import fs from "node:fs";
import { z } from "zod";
import { loadYaml } from "../parse/yaml.js";
import { escapeTeX } from "../sdk/tex.js";
import type { ComponentDef, RenderCtx } from "../sdk/types.js";
import { paramsJsonSchema } from "./json-schema.js";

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
  form?: "inline" | "leaf" | "container";
  /** Reference type of the labels this component writes; enables the `{{label}}` slot. */
  ref?: string;
}

export function loadDeclarativeComponent(yamlPath: string): ComponentDef {
  const raw_yaml = fs.readFileSync(yamlPath, "utf8");
  const spec = loadYaml(raw_yaml) as DeclarativeComponentYaml;

  // Build Zod schema from param specs
  const shape: Record<string, z.ZodTypeAny> = {};
  const requiredTokens = new Set<string>();

  for (const [name, param] of Object.entries(spec.params)) {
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
    let output = spec.emits;

    // Replace token slots with resolved macros
    for (const [name, param] of Object.entries(spec.params)) {
      if (param.type === "token" || param.type === "color") {
        const tokenName = (validated as Record<string, string>)[name] ?? param.default ?? name;
        const value = param.type === "color" ? ctx.color(tokenName) : ctx.token(tokenName);
        output = output.replaceAll(`{{${name}}}`, value);
      } else {
        const value = (validated as Record<string, string | undefined>)[name];
        if (value !== undefined) {
          output = output.replaceAll(`{{${name}}}`, escapeTeX(value));
        }
      }
    }

    // Label slot: the component's own label for its `id` param (raw, already sanitised).
    if (spec.ref !== undefined) {
      const id = (validated as Record<string, string | undefined>).id;
      if (id !== undefined) output = output.replaceAll("{{label}}", ctx.label(id));
    }

    // Replace children slot
    if (acceptsChildren) {
      output = output.replaceAll("{{children}}", children);
    }

    // Frontmatter slots: {{fm.<key>}} → escaped value
    for (const [k, v] of Object.entries(ctx.frontmatter ?? {})) {
      output = output.replaceAll(`{{fm.${k}}}`, escapeTeX(v));
    }

    // Document shell slots (raw LaTeX) — only when rendering the `document` shell.
    if (element && element.kind === "document") {
      output = output
        .replaceAll("{{stylePreamble}}", element.stylePreamble)
        .replaceAll("{{componentPreamble}}", element.componentPreamble)
        .replaceAll("{{documentclass}}", element.documentclass)
        .replaceAll("{{body}}", "DRUCKFORM_BODY");
    }

    return output;
  };

  return {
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
    jsonSchema,
    render,
    requiredTokens,
    ...(spec.preamble !== undefined ? { preamble: spec.preamble } : {}),
  };
}
