import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { dump } from "js-yaml";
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

export function approvalsFile(home: string = os.homedir()): string {
  return path.join(home, ".druckform", "approvals.yaml");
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

const CODE_EXT = new Set([".ts", ".js", ".mjs"]);

function hasCodeFiles(dir: string): boolean {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return false;
  }
  return names.some((name) => {
    if (name.startsWith(".") || !CODE_EXT.has(path.extname(name))) return false;
    try {
      return fs.statSync(path.join(dir, name)).isFile();
    } catch {
      return false;
    }
  });
}

/** Whether the project has code components of its own, in its folder or in its templates. */
export function projectHasCode(project: Project): boolean {
  if (hasCodeFiles(path.join(project.dir, "components"))) return true;
  const templates = path.join(project.dir, "templates");
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(templates, { withFileTypes: true });
  } catch {
    return false;
  }
  return entries.some(
    (e) => e.isDirectory() && hasCodeFiles(path.join(templates, e.name, "components")),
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

export function terminalAsker(): Asker {
  return {
    interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    ask(question) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      return new Promise((resolve) => {
        rl.question(question, (answer) => {
          rl.close();
          resolve(/^y(es)?$/i.test(answer.trim()));
        });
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

/** Shows the permissions and stores the approval when the user agrees. */
export async function askAndStore(project: Project, asker: Asker, home?: string): Promise<void> {
  const lines = permissionLines(project);
  if (!asker.interactive) {
    throw new ApprovalError(
      [
        `The code components of ${project.dir} ask for permissions that are not approved:`,
        ...lines,
        `Run \`druck approve\` in a terminal in ${project.dir}.`,
      ].join("\n"),
    );
  }
  const question = [
    `The code components of ${project.dir} ask to:`,
    ...lines,
    `Allow these permissions for ${project.dir}? [y/N] `,
  ].join("\n");
  if (!(await asker.ask(question))) {
    throw new ApprovalError("Permissions not approved; nothing was rendered.");
  }
  storeApproval(project.dir, project.permissions, home);
}
