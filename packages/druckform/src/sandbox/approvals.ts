import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { dump } from "js-yaml";
import { druckformHome } from "../home.js";
import type { KitEntry } from "../kit/loader.js";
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

/** The whole approvals document; empty when the file does not exist. */
function readDocument(file: string): Record<string, unknown> {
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
    const doc = raw as Record<string, unknown>;
    for (const key of ["projects", "kits"]) {
      const section = doc[key];
      if (section === undefined || section === null) continue;
      if (typeof section !== "object" || Array.isArray(section)) {
        throw new Error(`'${key}' must be a map`);
      }
    }
    return doc;
  } catch (err) {
    throw new ApprovalError(
      `${file} is not a valid approvals file: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/** One map of the approvals file: `projects` by real project path, `kits` by `kitApprovalKey`. */
function readSection(file: string, key: "projects" | "kits"): Record<string, unknown> {
  return (readDocument(file)[key] as Record<string, unknown> | undefined | null) ?? {};
}

/** Replaces one map of the approvals file, keeping every other top-level key. */
function writeSection(file: string, key: "projects" | "kits", section: Record<string, unknown>) {
  const doc = readDocument(file);
  doc[key] = section;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, dump(doc), "utf8");
}

function stored(p: Permissions): Record<string, unknown> {
  return {
    network: p.network,
    readProject: p.readProject,
    writeProject: p.writeProject,
    programs: p.programs,
    env: [...p.env],
  };
}

/** The approved list stored under `key`, or undefined when there is none. */
function approvedEntry(
  file: string,
  section: "projects" | "kits",
  key: string,
): Permissions | undefined {
  const entry = readSection(file, section)[key];
  if (entry === undefined) return undefined;
  try {
    return parsePermissions(entry, file);
  } catch (err) {
    throw new ApprovalError(err instanceof Error ? err.message : String(err));
  }
}

export function isApproved(projectDir: string, p: Permissions, home?: string): boolean {
  const approved = approvedEntry(approvalsFile(home), "projects", realKey(projectDir));
  return approved !== undefined && covers(approved, p);
}

export function storeApproval(projectDir: string, p: Permissions, home?: string): void {
  const file = approvalsFile(home);
  const projects = readSection(file, "projects");
  projects[realKey(projectDir)] = stored(p);
  writeSection(file, "projects", projects);
}

/** What a kit's approval is stored under: its name and where it came from. */
export function kitApprovalKey(name: string, origin: string): string {
  return `${name} ${origin}`;
}

export function isKitApproved(
  name: string,
  origin: string,
  p: Permissions,
  home?: string,
): boolean {
  const approved = approvedEntry(approvalsFile(home), "kits", kitApprovalKey(name, origin));
  return approved !== undefined && covers(approved, p);
}

export function storeKitApproval(
  name: string,
  origin: string,
  p: Permissions,
  home?: string,
): void {
  const file = approvalsFile(home);
  const kits = readSection(file, "kits");
  kits[kitApprovalKey(name, origin)] = stored(p);
  writeSection(file, "kits", kits);
}

const CODE_EXT = /\.(ts|js|mjs)$/i;

/**
 * Whether `dir` holds a code file at any depth. Hidden entries and `node_modules` are skipped;
 * a folder reached twice (through a link) is read once.
 */
function hasCodeFiles(dir: string, seen = new Set<string>()): boolean {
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

/** An installed kit with code that asks for something the user has not approved for its origin. */
export function kitNeedsApproval(kit: KitEntry, home?: string): boolean {
  const { install } = kit;
  if (install === undefined) return false;
  return (
    install.hasCode &&
    grantsAnything(kit.permissions) &&
    !isKitApproved(kit.name, install.origin, kit.permissions, home)
  );
}

/** The installed kits among `kits` that need approval. Kits that tests load in place never do. */
export function kitsNeedingApproval(kits: KitEntry[], home?: string): KitEntry[] {
  return kits.filter((kit) => kitNeedsApproval(kit, home));
}

function kitWants(kit: KitEntry): string {
  return `Kit '${kit.name}' from ${kit.install?.origin} wants to: ${describePermissions(kit.permissions).join("; ")}`;
}

/** The kits' permissions are not approved and cannot be asked for here. */
export function kitsNotApprovedError(kits: KitEntry[]): ApprovalError {
  const lines = kits.map((kit) => `${kitWants(kit)}, which you have not approved.`);
  const run = "Run druck approve in a terminal.";
  return new ApprovalError(lines.length === 1 ? `${lines[0]} ${run}` : [...lines, run].join("\n"));
}

/** What `requested` asks for beyond `approved`. */
function notCovered(approved: Permissions, requested: Permissions): Permissions {
  return {
    network: requested.network && !approved.network,
    readProject: requested.readProject && !approved.readProject,
    writeProject: requested.writeProject && !approved.writeProject,
    programs: requested.programs && !approved.programs,
    env: requested.env.filter((n) => !approved.env.includes(n)),
  };
}

/**
 * Asks for each installed kit among `kits` that needs approval and stores each approval the
 * user gives. Without an asker that can ask (no terminal), or when the user refuses, throws.
 */
export async function ensureKitsApproved(
  kits: KitEntry[],
  asker: Asker | undefined,
  home?: string,
  refused = "Permissions not approved; nothing was rendered.",
): Promise<void> {
  const pending = kitsNeedingApproval(kits, home);
  if (pending.length === 0) return;
  if (asker === undefined || !asker.interactive) throw kitsNotApprovedError(pending);
  for (const kit of pending) {
    const origin = kit.install?.origin ?? "";
    const earlier = approvedEntry(approvalsFile(home), "kits", kitApprovalKey(kit.name, origin));
    const lines = earlier
      ? [
          `New since your last approval: ${describePermissions(notCovered(earlier, kit.permissions)).join("; ")}`,
        ]
      : [];
    lines.push(`${kitWants(kit)}. Allow? [y/N] `);
    if (!(await asker.ask(lines.join("\n")))) throw new ApprovalError(refused);
    storeKitApproval(kit.name, origin, kit.permissions, home);
  }
}
