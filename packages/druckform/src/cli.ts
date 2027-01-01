import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { approveCommand } from "./commands/approve.js";
import { componentsCommand } from "./commands/components.js";
import { doctorCommand } from "./commands/doctor.js";
import { inputPath, renderPaths } from "./commands/document-args.js";
import { keepStdoutForJson } from "./commands/json-stdout.js";
import { kitListCommand } from "./commands/kit-list.js";
import { lintCommand } from "./commands/lint.js";
import { previewComponentCommand } from "./commands/preview-component.js";
import { renderCommand } from "./commands/render.js";
import { newComponent, newTemplate } from "./commands/scaffold.js";
import { templatesCommand } from "./commands/templates.js";
import { resolveVersion } from "./engine/docker-relay.js";
import { runWithEngine } from "./engine/run.js";
import { kitCheckCommand } from "./kit/author/check.js";
import { kitNew } from "./kit/author/new.js";
import { kitPackCommand } from "./kit/author/pack.js";
import { kitAdd, kitInstall, kitRemove } from "./kit/install/commands.js";
import { kitOutdated, kitUpdate } from "./kit/install/update.js";
import { kitPruneCommand } from "./kit/prune.js";

/** `--use` for commands without a document. Given more than once, the lists are joined. */
const USE_OPTION = {
  type: "string",
  requiresArg: true,
  describe: "Kits to activate, separated by commas, e.g. consulting",
  coerce: (value: string | string[] | undefined) =>
    Array.isArray(value) ? value.join(",") : value,
} as const;
const GLOBAL = "Use the user-wide kit list, even inside a project";
const useOf = ({ use }: { use?: string | undefined }) => (use !== undefined ? { use } : {});

/** `DRUCKFORM_TEMPLATES_DIR` is no longer supported: every command stops when it is set. */
function refuseTemplatesDir(): void {
  if (process.env.DRUCKFORM_TEMPLATES_DIR === undefined) return;
  process.stderr.write(
    "DRUCKFORM_TEMPLATES_DIR is no longer supported. Put the templates into a project's templates/ folder, or make them a kit: druck kit new <name>, move the templates into its templates/ folder, then druck kit add -g file:<kit folder> to use it in all your documents.\n",
  );
  process.exit(1);
}

yargs(hideBin(process.argv))
  .scriptName("druck")
  .usage("$0 <command> [options]")
  .version(resolveVersion())
  .option("engine", {
    choices: ["local", "docker", "auto"] as const,
    describe: "Execution engine: run locally, in Docker, or auto-detect (default auto)",
  })
  .middleware(refuseTemplatesDir, true)
  .middleware(keepStdoutForJson)
  .command(
    "templates",
    "List available templates",
    (y) => y.option("json", { type: "boolean", default: false }),
    (argv) => {
      templatesCommand(argv.json);
    },
  )
  .command(
    "components",
    "List resolved components for a template",
    (y) =>
      y
        .option("template", { alias: "t", type: "string", demandOption: true })
        .option("use", USE_OPTION)
        .option("json", { type: "boolean", default: false }),
    async (argv) => {
      await componentsCommand(argv.template, argv.json, useOf(argv));
    },
  )
  .command("kit", "Work with kits: packages of components and templates", (y) =>
    y
      .command(
        "list",
        "List available kits",
        (list) => list.option("json", { type: "boolean", default: false }),
        (argv) => {
          kitListCommand(argv.json);
        },
      )
      .command(
        "add <spec>",
        "Install a kit and list it in druckform.yaml (or the user-wide list)",
        (add) =>
          add
            .positional("spec", {
              type: "string",
              demandOption: true,
              describe:
                "npm name[@range], git+<url>#<tag>, a .tgz file, a folder, or user:<name> for a kit of your user-wide list",
            })
            .option("global", { alias: "g", type: "boolean", default: false, describe: GLOBAL })
            .option("alias", { type: "string", describe: "A short name for use: and template:" }),
        async (argv) => {
          process.exitCode = await kitAdd(argv.spec, {
            global: argv.global,
            cwd: process.cwd(),
            ...(argv.alias !== undefined ? { alias: argv.alias } : {}),
          });
        },
      )
      .command(
        "remove <name>",
        "Take a kit out of druckform.yaml and the lockfile (the cache stays)",
        (remove) =>
          remove
            .positional("name", { type: "string", demandOption: true })
            .option("global", { alias: "g", type: "boolean", default: false, describe: GLOBAL }),
        (argv) => {
          process.exitCode = kitRemove(argv.name, { global: argv.global, cwd: process.cwd() });
        },
      )
      .command(
        "install",
        "Install the kits the lockfile records, resolving any it does not",
        (install) =>
          install.option("global", {
            alias: "g",
            type: "boolean",
            default: false,
            describe: GLOBAL,
          }),
        async (argv) => {
          process.exitCode = await kitInstall({ global: argv.global, cwd: process.cwd() });
        },
      )
      .command(
        "outdated",
        "Show which kits have newer versions, tags or commits",
        (outdated) =>
          outdated
            .option("global", { alias: "g", type: "boolean", default: false, describe: GLOBAL })
            .option("json", { type: "boolean", default: false }),
        async (argv) => {
          process.exitCode = await kitOutdated({
            global: argv.global,
            cwd: process.cwd(),
            json: argv.json,
          });
        },
      )
      .command(
        "update [name]",
        "Move kits to the newest version in their range, or a branch to its head",
        (update) =>
          update
            .positional("name", { type: "string", describe: "Only this kit" })
            .option("global", { alias: "g", type: "boolean", default: false, describe: GLOBAL }),
        async (argv) => {
          process.exitCode = await kitUpdate({
            ...(argv.name !== undefined ? { name: argv.name } : {}),
            global: argv.global,
            cwd: process.cwd(),
          });
        },
      )
      .command(
        "new <name>",
        "Create a kit folder with a template, a component and an example",
        (create) =>
          create
            .positional("name", { type: "string", demandOption: true, describe: "Package name" })
            .option("dir", { type: "string", describe: "Folder to create" })
            .option("skill", {
              type: "boolean",
              default: false,
              describe: "Put the kit in kit/ and add skill/SKILL.md",
            })
            .option("plugin", {
              type: "boolean",
              default: false,
              describe: "Put the kit in kit/ and make the folder a Claude Code plugin",
            })
            .option("standalone", {
              type: "boolean",
              default: false,
              describe: "With --plugin: carry druckform's skill instead of depending on its plugin",
            })
            .option("json", { type: "boolean", default: false }),
        (argv) => {
          try {
            const { created } = kitNew({
              name: argv.name,
              ...(argv.dir !== undefined ? { dir: argv.dir } : {}),
              skill: argv.skill,
              plugin: argv.plugin,
              standalone: argv.standalone,
              cwd: process.cwd(),
            });
            if (argv.json) process.stdout.write(`${JSON.stringify({ created })}\n`);
            else for (const file of created) console.log(`✓ Created ${file}`);
          } catch (err) {
            console.error(err instanceof Error ? err.message : String(err));
            process.exit(1);
          }
        },
      )
      .command(
        "check [folder]",
        "Check a kit folder before you publish it, and render its example",
        (check) =>
          check
            .positional("folder", { type: "string", describe: "The kit folder (default: here)" })
            .option("json", { type: "boolean", default: false }),
        async (argv) => {
          process.exitCode = await kitCheckCommand(argv.folder ?? process.cwd(), argv.json);
        },
      )
      .command(
        "pack [folder]",
        "Pack a kit folder with its dependencies into a .tgz to publish or ship",
        (pack) =>
          pack
            .positional("folder", { type: "string", describe: "The kit folder (default: here)" })
            .option("out", { type: "string", describe: "The file to write" })
            .option("skill", { type: "string", describe: "A skill folder: writes <dir>/kit.tgz" })
            .option("plugin", {
              type: "string",
              describe: "A plugin folder: packs <dir>/kit to <dir>/kit.tgz and sets its version",
            }),
        async (argv) => {
          if (argv.plugin !== undefined && argv.folder !== undefined) {
            console.error("Use a folder or --plugin, not both.");
            process.exitCode = 1;
            return;
          }
          process.exitCode = await kitPackCommand({
            dir: argv.folder ?? process.cwd(),
            ...(argv.out !== undefined ? { out: argv.out } : {}),
            ...(argv.skill !== undefined ? { skill: argv.skill } : {}),
            ...(argv.plugin !== undefined ? { plugin: argv.plugin } : {}),
          });
        },
      )
      .command(
        "prune",
        "Remove cached kits and prepared LaTeX images no project needs any more",
        (prune) =>
          prune.option("dry-run", {
            type: "boolean",
            default: false,
            describe: "Only show what would be removed",
          }),
        (argv) => {
          process.exitCode = kitPruneCommand({ dryRun: argv.dryRun });
        },
      )
      .demandCommand(1, "Specify a kit subcommand, e.g. druck kit list."),
  )
  .command(
    "lint [document]",
    "Validate a document against its template",
    (y) =>
      y
        .positional("document", { type: "string", describe: "The Markdown document" })
        .option("template", { alias: "t", type: "string" })
        .option("in", { type: "string", describe: "The document, as an option" })
        .option("style", { type: "string" })
        .option("json", { type: "boolean", default: false })
        .option("strict", {
          type: "boolean",
          default: false,
          describe: "Fail on warnings too (default: only errors fail)",
        })
        .option("profile", {
          type: "string",
          choices: ["client", "internal"],
          describe: "Visibility profile (default: frontmatter 'profile', else client)",
        })
        .option("include-drafts", {
          type: "boolean",
          describe: "Include draft content (default: frontmatter 'drafts', else off)",
        })
        .option("allow-todos", {
          type: "boolean",
          default: false,
          describe: "Do not fail the client profile on open todos",
        })
        .check((argv) => {
          inputPath(argv, "lint");
          return true;
        }),
    async (argv) => {
      await lintCommand(
        argv.template,
        inputPath(argv, "lint"),
        argv.style,
        argv.json,
        argv.strict,
        {
          ...(argv.profile !== undefined && { profile: argv.profile }),
          ...(argv.includeDrafts !== undefined && { includeDrafts: argv.includeDrafts }),
          allowTodos: argv.allowTodos,
        },
      );
    },
  )
  .command(
    "doctor",
    "Validate a template's components and config (authoring lint)",
    (y) =>
      y
        .option("template", { alias: "t", type: "string", demandOption: true })
        .option("use", USE_OPTION)
        .option("json", { type: "boolean", default: false }),
    async (argv) => {
      await doctorCommand(argv.template, argv.json, useOf(argv));
    },
  )
  .command(
    "render [document]",
    "Render a document to PDF (produce a Druckform)",
    (y) =>
      y
        .positional("document", { type: "string", describe: "The Markdown document" })
        .option("template", { alias: "t", type: "string" })
        .option("style", { type: "string" })
        .option("in", { type: "string", describe: "The document, as an option" })
        .option("assets", {
          type: "string",
          describe: "Folder of the images (default: the document's folder)",
        })
        .option("out", {
          type: "string",
          describe: "The PDF to write (default: the document's name with .pdf)",
        })
        .option("json", { type: "boolean", default: false })
        .option("profile", {
          type: "string",
          choices: ["client", "internal"],
          describe: "Visibility profile (default: frontmatter 'profile', else client)",
        })
        .option("include-drafts", {
          type: "boolean",
          describe: "Include draft content (default: frontmatter 'drafts', else off)",
        })
        .check((argv) => {
          renderPaths(argv);
          return true;
        }),
    async (argv) => {
      const paths = renderPaths(argv);
      await runWithEngine({
        engineFlag: argv.engine,
        rawArgs: hideBin(process.argv),
        paths: { ...paths, style: argv.style },
        local: () =>
          renderCommand(argv.template, argv.style, paths.in, paths.assets, paths.out, argv.json, {
            ...(argv.profile !== undefined && { profile: argv.profile }),
            ...(argv.includeDrafts !== undefined && { includeDrafts: argv.includeDrafts }),
          }),
      });
    },
  )
  .command(
    "preview-component",
    "Render a single component with sample params to a PDF (fast author loop)",
    (y) =>
      y
        .option("template", { alias: "t", type: "string", demandOption: true })
        .option("use", USE_OPTION)
        .option("name", { type: "string", demandOption: true })
        .option("params", { type: "string", describe: "JSON object of component params" })
        .option("children", { type: "string", describe: "Markdown body for the component" })
        .option("style", { type: "string" })
        .option("out", { type: "string", demandOption: true })
        .option("watch", { type: "boolean", default: false })
        .option("json", { type: "boolean", default: false })
        .check((argv) => {
          if (argv.out === "") throw new Error("Name a PDF file with --out.");
          return true;
        }),
    async (argv) => {
      await runWithEngine({
        engineFlag: argv.engine,
        rawArgs: hideBin(process.argv),
        paths: { out: argv.out, style: argv.style },
        local: () =>
          previewComponentCommand(
            argv.template,
            argv.name,
            argv.params,
            argv.children,
            argv.style,
            argv.out,
            argv.json,
            argv.watch,
            useOf(argv),
          ),
      });
    },
  )
  .command(
    "approve",
    "Approve the permissions that a project's code components ask for (needs a terminal)",
    (y) => y.option("dir", { type: "string", describe: "A folder in the project (default: here)" }),
    async (argv) => {
      process.exitCode = await approveCommand({
        ...(argv.dir !== undefined ? { dir: argv.dir } : {}),
      });
    },
  )
  .command(
    "new <kind>",
    "Scaffold a template or component",
    (y) =>
      y
        .positional("kind", { choices: ["template", "component"] as const, demandOption: true })
        .option("name", { type: "string", demandOption: true })
        .option("template", {
          type: "string",
          describe: "target template (for kind=component; default: the project's components)",
        })
        .option("extends", { type: "string", describe: "parent template (for kind=template)" })
        .option("format", { choices: ["ts", "yaml"] as const, default: "ts" })
        .option("accepts-children", { type: "boolean", default: false })
        .option("json", { type: "boolean", default: false }),
    (argv) => {
      // Only the message, as for the other commands.
      try {
        if (argv.kind === "template") {
          const { file } = newTemplate({
            name: argv.name,
            ...(argv.extends ? { extends: argv.extends } : {}),
          });
          if (argv.json) {
            process.stdout.write(`${JSON.stringify({ created: [file] })}\n`);
          } else {
            console.log(`✓ Created template ${file}`);
          }
        } else {
          const { file, test } = newComponent({
            ...(argv.template ? { template: argv.template } : {}),
            name: argv.name,
            kind: argv.format as "ts" | "yaml",
            acceptsChildren: argv["accepts-children"],
          });
          if (argv.json) {
            const created = test ? [file, test] : [file];
            process.stdout.write(`${JSON.stringify({ created })}\n`);
          } else {
            console.log(`✓ Created component ${file}${test ? ` (+ test ${test})` : ""}`);
          }
        }
      } catch (err) {
        console.error(err instanceof Error ? err.message : String(err));
        process.exit(1);
      }
    },
  )
  .demandCommand(1, "Specify a subcommand.")
  .strict()
  .help()
  .parse();
