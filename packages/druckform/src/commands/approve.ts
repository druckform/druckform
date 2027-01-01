import path from "node:path";
import { installedKits } from "../kit/install/installed.js";
import { readUserKits } from "../kit/install/kit-list-file.js";
import type { KitEntry } from "../kit/loader.js";
import { findProjectFile, loadProject, ProjectError } from "../project/project.js";
import {
  ApprovalError,
  type Asker,
  askAndStore,
  ensureKitsApproved,
  isApproved,
  kitsNeedingApproval,
  terminalAsker,
} from "../sandbox/approvals.js";
import { grantsAnything } from "../sandbox/permissions.js";

/**
 * `druck approve`: asks for the permissions of the project around `dir` and of every installed
 * kit it lists (outside a project, the user-wide kits). Returns the exit code.
 */
export async function approveCommand(opts: {
  dir?: string;
  asker?: Asker;
  home?: string;
}): Promise<number> {
  const asker = opts.asker ?? terminalAsker();
  if (!asker.interactive) {
    console.error("druck approve needs a terminal. Run it yourself in a terminal.");
    return 1;
  }
  const start = path.resolve(opts.dir ?? process.cwd());
  const file = findProjectFile(start);
  try {
    const project = file === undefined ? undefined : loadProject(file);
    let kits: KitEntry[];
    try {
      if (project === undefined && readUserKits().kits.length === 0) {
        console.error(`No druckform.yaml found in ${start} or above.`);
        return 1;
      }
      kits = installedKits(project).kits;
    } catch (err) {
      // An unreadable kit list, or a listed kit that is not installed or cannot be loaded.
      if (err instanceof ApprovalError || !(err instanceof Error)) throw err;
      console.error(err.message);
      return 1;
    }
    const where = project ? project.dir : "the user-wide kits";
    const projectAsks = project !== undefined && grantsAnything(project.permissions);
    const kitsAsk = kits.some((k) => k.install?.hasCode && grantsAnything(k.permissions));
    if (!projectAsks && !kitsAsk) {
      console.log(
        project
          ? "This project asks for no permissions."
          : "The user-wide kits ask for no permissions.",
      );
      return 0;
    }
    let asked = false;
    if (projectAsks && !isApproved(project.dir, project.permissions, opts.home)) {
      await askAndStore(project, asker, opts.home, "Nothing was approved.");
      console.log(`Approved for ${project.dir}.`);
      asked = true;
    }
    asked = (await approveKits(kits, asker, opts.home)) || asked;
    if (!asked) console.log(`Already approved for ${where}.`);
    return 0;
  } catch (err) {
    if (err instanceof ProjectError || err instanceof ApprovalError) {
      console.error(err.message);
      return 1;
    }
    throw err;
  }
}

/** Asks for each kit that needs it, one at a time; returns whether anything was asked. */
async function approveKits(kits: KitEntry[], asker: Asker, home?: string): Promise<boolean> {
  const pending = kitsNeedingApproval(kits, home);
  for (const kit of pending) {
    await ensureKitsApproved([kit], asker, home, `Kit '${kit.name}' was not approved.`);
    console.log(`Approved kit '${kit.name}' from ${kit.install?.origin}.`);
  }
  return pending.length > 0;
}
