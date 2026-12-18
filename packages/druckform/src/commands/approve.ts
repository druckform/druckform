import path from "node:path";
import { findProjectFile, loadProject, ProjectError } from "../project/project.js";
import {
  ApprovalError,
  type Asker,
  askAndStore,
  isApproved,
  terminalAsker,
} from "../sandbox/approvals.js";
import { grantsAnything } from "../sandbox/permissions.js";

/** `druck approve`: asks for the permissions of the project around `dir`. Returns the exit code. */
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
  if (file === undefined) {
    console.error(`No druckform.yaml found in ${start} or above.`);
    return 1;
  }
  try {
    const project = loadProject(file);
    if (!grantsAnything(project.permissions)) {
      console.log("This project asks for no permissions.");
      return 0;
    }
    if (isApproved(project.dir, project.permissions, opts.home)) {
      console.log(`Already approved for ${project.dir}.`);
      return 0;
    }
    await askAndStore(project, asker, opts.home, "Nothing was approved.");
    console.log(`Approved for ${project.dir}.`);
    return 0;
  } catch (err) {
    if (err instanceof ProjectError || err instanceof ApprovalError) {
      console.error(err.message);
      return 1;
    }
    throw err;
  }
}
