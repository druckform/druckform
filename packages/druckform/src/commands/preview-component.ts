import fs from "node:fs";
import path from "node:path";
import { unknownComponentHint } from "../kit/hint.js";
import { parseUseOption } from "../kit/use.js";
import { parseMarkdownString } from "../parse/parser.js";
import { ensureKitsApproved, ensureProjectApproved, terminalAsker } from "../sandbox/approvals.js";
import { Sandbox } from "../sandbox/sandbox.js";
import type { ComponentForm, Finding, RenderContract } from "../sdk/types.js";
import { mergeStyle } from "../style/merge.js";
import { loadStyle } from "../style/validate.js";
import { BUNDLED_TEMPLATES_DIR, type Catalog, loadCatalog } from "../template/catalog.js";
import { resolveTemplate } from "../template/resolver.js";
import { loadExternalStyle } from "./external-style.js";
import { renderToFile } from "./render.js";
import { resolveErrorFinding } from "./resolve-document.js";

export function synthesizeComponentDoc(
  name: string,
  params: Record<string, string>,
  children: string | undefined,
  example: string | undefined,
  form: Exclude<ComponentForm, "part"> = "container",
): string {
  // No overrides and the component ships an example → render it verbatim.
  if (Object.keys(params).length === 0 && children === undefined && example) {
    return example;
  }
  const attrStr = Object.entries(params)
    .map(([k, v]) => `${k}="${v}"`)
    .join(" ");
  // Synthesize the directive in the SAME form the component actually fires in, so
  // the preview exercises the real render path (inline rule vs block parser), not
  // always a container fence.
  if (form === "inline") {
    // Inline must sit within a line and be followed by `[`/`{`; always include `[…]`.
    const attrs = attrStr ? `{${attrStr}}` : "";
    return `:${name}[${children ?? ""}]${attrs}\n`;
  }
  if (form === "leaf") {
    const content = children !== undefined ? `[${children}]` : "";
    const attrs = attrStr ? `{${attrStr}}` : "";
    return `::${name}${content}${attrs}\n`;
  }
  // container (default) — body between fences
  return `:::${name}{${attrStr}}\n${children ?? ""}\n:::\n`;
}

function emit(contract: RenderContract, json: boolean): void {
  if (json) {
    process.stdout.write(`${JSON.stringify(contract, null, 2)}\n`);
  } else if (contract.status === "ok") {
    console.log(`✓ preview written to ${contract.pdf}`);
  } else {
    console.error(`✗ ${contract.error?.summary}`);
    for (const f of contract.error?.findings ?? []) {
      console.error(`  [${f.severity}] ${f.component}${f.line ? `:${f.line}` : ""}: ${f.message}`);
    }
    if (contract.log) console.error(`Log: ${contract.log}`);
  }
}

/**
 * The folders whose files a preview depends on. Not the project folder itself: the PDF may
 * be written there, and would start the next render.
 */
export function watchDirs({ kits, project }: Catalog): string[] {
  const dirs = [
    BUNDLED_TEMPLATES_DIR,
    ...[...kits.values()].map((kit) => kit.dir),
    ...(project ? [path.join(project.dir, "templates"), path.join(project.dir, "components")] : []),
  ];
  return [...new Set(dirs)].filter((dir) => fs.existsSync(dir));
}

export async function previewComponentCommand(
  template: string,
  name: string,
  paramsJson: string | undefined,
  children: string | undefined,
  stylePath: string | undefined,
  outPdf: string,
  json: boolean,
  watch: boolean,
  options: {
    use?: string;
    /** TEST ONLY: folders of kits to load in place. Never set from the command line. */
    kitDirs?: string[];
    cwd?: string;
  } = {},
): Promise<void> {
  const failure = (summary: string, findings: Finding[] = []): RenderContract => ({
    schemaVersion: "1",
    status: "error",
    pdf: null,
    error: { summary, findings },
  });
  const fail = (contract: RenderContract): never => {
    emit(contract, json);
    process.exit(1);
  };
  if (name.startsWith("block:") || name === "document") {
    return fail(
      failure(
        `'${name}' is renderer-internal; preview it by rendering a Markdown snippet with 'druck render'.`,
      ),
    );
  }

  let params: Record<string, string>;
  try {
    params = paramsJson ? JSON.parse(paramsJson) : {};
    // Only checked here; `load` reads it together with the project's style.
    if (stylePath) loadStyle(stylePath);
  } catch (err) {
    return fail(failure(err instanceof Error ? err.message : String(err)));
  }
  const cwd = options.cwd ?? process.cwd();
  const assetsDir = stylePath ? path.dirname(stylePath) : cwd;
  const loadOwnCatalog = () => loadCatalog({ ...options, projectFrom: cwd });

  const asker = terminalAsker();
  type Loaded = { render: () => Promise<RenderContract>; sandbox: Sandbox };

  /**
   * Reads the project, templates and kits, asks for the permissions of the project and its
   * installed kits when they are not approved, and returns the function that renders the
   * preview together with the sandbox it runs the code in; the caller closes it.
   */
  const load = async (): Promise<Loaded | { error: RenderContract }> => {
    let sandbox: Sandbox | undefined;
    try {
      const catalog = loadOwnCatalog();
      if (!catalog.templates.has(template)) {
        return { error: failure(`Template not found: '${template}'`) };
      }
      const { project } = catalog;
      if (project) await ensureProjectApproved(project, asker);
      await ensureKitsApproved([...catalog.kits.values()], asker);
      const external = loadExternalStyle(stylePath, project);
      sandbox = Sandbox.fromCatalog(catalog, "granted", cwd);
      const resolved = await resolveTemplate(template, catalog.templates, {
        kits: catalog.kits,
        use: parseUseOption(options.use),
        ...(external.style ? { externalStyle: external.style } : {}),
        ...(project ? { project } : {}),
        sandbox,
      });
      const entry = resolved.components[name];
      if (!entry) {
        const hint = unknownComponentHint(name, catalog, resolved, "option");
        const message = `Component '${name}' not found in template '${template}'`;
        sandbox.close();
        return { error: failure(hint ? `${message}. ${hint}` : message) };
      }
      const { example, form = "container" } = entry.def.meta;
      if (form === "part") {
        sandbox.close();
        return {
          error: failure(
            `'${name}' is a part of the page layout; preview it by rendering a document with 'druck render'.`,
          ),
        };
      }
      const md = synthesizeComponentDoc(name, params, children, example, form);
      const styleConfig = mergeStyle(resolved.style, external.style);
      const themeDirs = external.themeDirs(assetsDir);
      return {
        render: () => {
          const doc = parseMarkdownString(md);
          doc.findings.push(...resolved.warnings);
          return renderToFile(doc, resolved, styleConfig, assetsDir, outPdf, themeDirs);
        },
        sandbox,
      };
    } catch (err) {
      sandbox?.close();
      const finding = resolveErrorFinding(err);
      return { error: failure(finding.message, [finding]) };
    }
  };

  /** Loads everything anew and renders, in a sandbox of its own that ends with the render. */
  const preview = async (): Promise<{ contract: RenderContract } | { error: RenderContract }> => {
    const loaded = await load();
    if ("error" in loaded) return loaded;
    try {
      return { contract: await loaded.render() };
    } finally {
      loaded.sandbox.close();
    }
  };

  const first = await preview();
  if ("error" in first) return fail(first.error);
  const { contract } = first;
  emit(contract, json);

  if (!watch) {
    if (contract.status === "error") process.exit(1);
    return;
  }

  // --watch: re-render when files of the bundled templates, of a kit
  // or of the project change. Everything is loaded anew, because the component itself may
  // have changed, and runs in a new sandbox: a changed druckform.yaml may ask again.
  // (recursive fs.watch is supported on macOS/Windows; on Linux it may be shallow.)
  const catalog = loadOwnCatalog();
  const dirs = watchDirs(catalog);
  // druckform.yaml too, for its permissions; the project folder itself is not watched.
  const projectFile = catalog.project?.file;
  console.error(
    `watching ${[...dirs, ...(projectFile ? [projectFile] : [])].join(", ")} … (Ctrl-C to stop)`,
  );
  const renderAgain = async (): Promise<void> => {
    const next = await preview();
    emit("error" in next ? next.error : next.contract, json);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const changed = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void renderAgain(), 150);
  };
  for (const dir of dirs) {
    fs.watch(dir, { recursive: true }, (_event, file) => {
      // Loading a TypeScript component writes a hidden scratch file next to it.
      if (file !== null && path.basename(file).startsWith(".")) return;
      changed();
    });
  }
  if (projectFile) fs.watch(projectFile, changed);
}
