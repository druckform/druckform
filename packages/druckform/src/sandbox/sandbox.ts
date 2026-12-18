/**
 * Loads a command's components: bundled code and every YAML component in this process,
 * other code in one restricted process per owner, started at the owner's first code component.
 */
import fs from "node:fs";
import path from "node:path";
import { loadDeclarativeComponent } from "../component/declarative.js";
import { componentKind, loadComponent } from "../component/loader.js";
import type { ComponentDef } from "../sdk/types.js";
import { BUNDLED_KITS_DIR, BUNDLED_TEMPLATES_DIR, type Catalog } from "../template/catalog.js";
import { isApproved, isKitApproved, kitsNotApprovedError, notApprovedError } from "./approvals.js";
import { bundleRestricted } from "./bundle.js";
import {
  type OwnedEntry,
  type Owner,
  type OwnerContext,
  ownerFolders,
  ownerOf,
  realPath,
} from "./owners.js";
import { grantsAnything, NO_PERMISSIONS, type Permissions } from "./permissions.js";
import { type OwnerInfo, RestrictedProcess } from "./process.js";

/** `granted`: each owner runs with what it declares (`render`, `preview-component`); `none`: nothing. */
export type SandboxMode = "granted" | "none";

type Untrusted = Exclude<Owner, { kind: "trusted" }>;

export class Sandbox {
  readonly #ctx: OwnerContext;
  readonly #mode: SandboxMode;
  /** The home folder of the approvals file; the user's by default. */
  readonly #home: string | undefined;
  /** By `processKey`. */
  readonly #processes = new Map<string, RestrictedProcess>();

  constructor(opts: OwnerContext & { mode: SandboxMode; home?: string }) {
    const { mode, home, ...ctx } = opts;
    this.#ctx = ctx;
    this.#mode = mode;
    this.#home = home;
  }

  /**
   * For the components of `catalog`: its project, templates folder and kits. `folder` is what
   * `readProject` and `writeProject` refer to when there is no project (the document's folder).
   */
  static fromCatalog(catalog: Catalog, mode: SandboxMode, folder?: string): Sandbox {
    return new Sandbox({
      bundledDirs: [BUNDLED_TEMPLATES_DIR, BUNDLED_KITS_DIR],
      kits: [...catalog.kits.values()],
      ...(catalog.project ? { project: catalog.project } : {}),
      ...(catalog.userTemplatesDir !== undefined
        ? { userTemplatesDir: catalog.userTemplatesDir }
        : {}),
      ...(!catalog.project && folder !== undefined ? { projectDir: folder } : {}),
      mode,
    });
  }

  async load(entry: OwnedEntry): Promise<ComponentDef> {
    const kind = componentKind(entry.sourcePath);
    const owner = ownerOf(entry, this.#ctx);
    if (owner.kind === "trusted") return loadComponent(entry.sourcePath, entry.templateDir);
    if (kind === "declarative") return loadDeclarativeComponent(entry.sourcePath);
    const bundle = await bundleRestricted(entry.sourcePath, limitOf(owner));
    return this.#process(owner).load(entry.sourcePath, bundle);
  }

  /** Stops every process. */
  close(): void {
    for (const p of this.#processes.values()) p.close();
    this.#processes.clear();
  }

  #process(owner: Untrusted): RestrictedProcess {
    const key = processKey(owner);
    let proc = this.#processes.get(key);
    if (!proc) {
      // The command asks before it starts; this makes sure nothing is granted unasked.
      if (owner.kind === "project" && this.#mode === "granted") {
        const { project } = owner;
        if (
          grantsAnything(project.permissions) &&
          !isApproved(project.dir, project.permissions, this.#home)
        ) {
          throw notApprovedError(project);
        }
      }
      // An installed kit's approval is tied to its name and origin; bundled kits need none.
      if (owner.kind === "kit" && this.#mode === "granted") {
        const { kit } = owner;
        if (
          kit.install !== undefined &&
          grantsAnything(kit.permissions) &&
          !isKitApproved(kit.name, kit.install.origin, kit.permissions, this.#home)
        ) {
          throw kitsNotApprovedError([kit]);
        }
      }
      proc = new RestrictedProcess(this.#info(owner));
      this.#processes.set(key, proc);
    }
    return proc;
  }

  #info(owner: Untrusted): OwnerInfo {
    const readDirs = ownerFolders(owner)
      .filter((d) => fs.existsSync(d))
      .map(realPath);
    const projectDir = realPath(
      owner.kind === "project"
        ? owner.project.dir
        : (this.#ctx.projectDir ?? this.#ctx.project?.dir ?? process.cwd()),
    );
    const permissions = (granted: Permissions): Permissions => {
      const p = this.#mode === "granted" ? granted : NO_PERMISSIONS;
      return { ...p, env: [...p.env] };
    };
    switch (owner.kind) {
      case "kit":
        return {
          kind: "kit",
          label: `kit '${owner.kit.name}'`,
          declaredIn: path.join(owner.dir, "package.json"),
          ...(owner.kit.install !== undefined ? { installedKit: owner.kit.name } : {}),
          permissions: permissions(owner.kit.permissions),
          readDirs,
          projectDir,
        };
      case "project":
        return {
          kind: "project",
          label: `the project ${owner.project.dir}`,
          declaredIn: owner.project.file,
          permissions: permissions(owner.project.permissions),
          readDirs,
          projectDir,
        };
      case "user":
        return {
          kind: "user",
          label: `the templates folder ${owner.dir}`,
          declaredIn: owner.dir,
          permissions: permissions(NO_PERMISSIONS),
          readDirs,
          projectDir,
        };
    }
  }
}

/** One process per owner: owners in the same folder never share one, nor its permissions. */
function processKey(owner: Untrusted): string {
  return owner.kind === "kit" ? `kit:${owner.kit.name}` : `${owner.kind}:${limitOf(owner)}`;
}

/** The folder a component's bundle may take files from. */
function limitOf(owner: Untrusted): string {
  switch (owner.kind) {
    case "kit":
      return realPath(owner.dir);
    case "project":
      return realPath(owner.project.dir);
    case "user":
      return realPath(owner.dir);
  }
}
