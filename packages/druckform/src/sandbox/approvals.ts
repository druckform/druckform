import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { dump } from "js-yaml";
import { druckformHome } from "../home.js";
import { loadYaml } from "../parse/yaml.js";
import type { Project } from "../project/project.js";
import {
  covers,
  describePermissions,
  grantsAnything,
  type Permissions,
  parsePermissions,
} from "./permissions.js";

/** The approval is missing, refused, or the approvals file is unusable. */
export class ApprovalError extends Error {}

/** With `home` (a user home folder, as tests pass), `<home>/.druckform/approvals.yaml`. */
export function approvalsFile(home?: string): string {
  if (home !== undefined) return path.join(home, ".druckform", "approvals.yaml");
  return path.join(druckformHome(), "approvals.yaml");
}

function realKey(projectDir: string): string {
  try {
    return fs.realpathSync(projectDir);
  } catch {
    return path.resolve(projectDir);
  }
}

/** The stored approvals by real project path; empty when the file does not exist. */
function readApprovals(file: string): Record<string, unknown> {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new ApprovalError(
      `${file} cannot be read: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  try {
    const raw = loadYaml(text);
    if (raw === undefined || raw === null) return {};
    if (typeof raw !== "object" || Array.isArray(raw)) throw new Error("not a map");
    const projects = (raw as Record<string, unknown>).projects ?? {};
    if (typeof projects !== "object" || projects === null || Array.isArray(projects)) {
      throw new Error("'projects' must be a map");
    }
    return projects as Record<string, unknown>;
  } catch (err) {
    throw new ApprovalError(
      `${file} is not a valid approvals file: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

export function isApproved(projectDir: string, p: Permissions, home?: string): boolean {
  const file = approvalsFile(home);
  const entry = readApprovals(file)[realKey(projectDir)];
  if (entry === undefined) return false;
  let approved: Permissions;
  try {
    approved = parsePermissions(entry, file);
  } catch (err) {
    throw new ApprovalError(err instanceof Error ? err.message : String(err));
  }
  return covers(approved, p);
}

export function storeApproval(projectDir: string, p: Permissions, home?: string): void {
  const file = approvalsFile(home);
  const projects = readApprovals(file);
  projects[realKey(projectDir)] = {
    network: p.network,
    readProject: p.readProject,
    writeProject: p.writeProject,
    programs: p.programs,
    env: [...p.env],
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, dump({ projects }), "utf8");
}

const CODE_EXT = /\.(ts|js|mjs)$/i;

/**
 * Whether `dir` holds a code file at any depth. Hidden entries and `node_modules` are skipped;
 * a folder reached twice (through a link) is read once.
 */
export function hasCodeFiles(dir: string, seen = new Set<string>()): boolean {
  let real: string;
  let names: string[];
  try {
    real = fs.realpathSync(dir);
    if (seen.has(real)) return false;
    seen.add(real);
    names = fs.readdirSync(dir);
  } catch {
    return false;
  }
  return names.some((name) => {
    if (name.startsWith(".") || name === "node_modules") return false;
    const file = path.join(dir, name);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
    } catch {
      return false;
    }
    if (stat.isDirectory()) return hasCodeFiles(file, seen);
    return stat.isFile() && CODE_EXT.test(name);
  });
}

/**
 * Whether the project has code of its own: a code file anywhere below its `components/` or
 * `templates/` folder, which is where a component's `source:` may point.
 */
export function projectHasCode(project: Project): boolean {
  return (
    hasCodeFiles(path.join(project.dir, "components")) ||
    hasCodeFiles(path.join(project.dir, "templates"))
  );
}

export function needsApproval(project: Project, home?: string): boolean {
  return (
    projectHasCode(project) &&
    grantsAnything(project.permissions) &&
    !isApproved(project.dir, project.permissions, home)
  );
}

export interface Asker {
  interactive: boolean;
  ask(question: string): Promise<boolean>;
}

/** Asks on the terminal; `io` replaces stdin and stdout in tests. */
export function terminalAsker(
  io: { input: NodeJS.ReadableStream; output: NodeJS.WritableStream; terminal?: boolean } = {
    input: process.stdin,
    output: process.stdout,
  },
): Asker {
  return {
    interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    ask(question) {
      const rl = readline.createInterface(io);
      return new Promise((resolve) => {
        let answered = false;
        rl.question(question, (answer) => {
          answered = true;
          rl.close();
          resolve(/^y(es)?$/i.test(answer.trim()));
        });
        // Ctrl-D closes the input, Ctrl-C interrupts: both mean no.
        rl.on("close", () => {
          if (!answered) {
            io.output.write("\n");
            resolve(false);
          }
        });
        rl.on("SIGINT", () => rl.close());
      });
    },
  };
}

function permissionLines(project: Project): string[] {
  return describePermissions(project.permissions).map((line) => `  - ${line}`);
}

/** Resolves when the project needs no approval or the user gives it; throws otherwise. */
export async function ensureProjectApproved(
  project: Project,
  asker: Asker,
  home?: string,
): Promise<void> {
  if (!needsApproval(project, home)) return;
  await askAndStore(project, asker, home);
}

/** The project's permissions are not approved and cannot be asked for here. */
export function notApprovedError(project: Project): ApprovalError {
  return new ApprovalError(
    [
      `The code components of ${project.dir} ask for permissions that are not approved:`,
      ...permissionLines(project),
      `Run \`druck approve\` in a terminal in ${project.dir}.`,
    ].join("\n"),
  );
}

/** Shows the permissions and stores the approval when the user agrees. */
export async function askAndStore(
  project: Project,
  asker: Asker,
  home?: string,
  refused = "Permissions not approved; nothing was rendered.",
): Promise<void> {
  const lines = permissionLines(project);
  if (!asker.interactive) throw notApprovedError(project);
  const question = [
    `The code components of ${project.dir} ask to:`,
    ...lines,
    `Allow these permissions for ${project.dir}? [y/N] `,
  ].join("\n");
  if (!(await asker.ask(question))) {
    throw new ApprovalError(refused);
  }
  storeApproval(project.dir, project.permissions, home);
}
