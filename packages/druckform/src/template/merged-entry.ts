/** A kit that is active in a render, and the prefix its components carry. */
export interface KitRef {
  name: string;
  prefix?: string;
}

interface EntryMeta {
  defaults: Record<string, string>;
  description?: string;
  example?: string;
  /** The kit that registers this component name. */
  kit?: KitRef;
}

/** A component registration with its own source file. */
export interface ConcreteEntry extends EntryMeta {
  kind: "concrete";
  sourcePath: string;
  templateDir: string;
  /**
   * The kit the source file belongs to. Differs from `kit` for aliases: a kit's alias
   * of a `base` component has no `sourceKit`, so its reference type gets no prefix.
   */
  sourceKit?: KitRef;
  /**
   * Set on a resolved alias of `ref` whose default `kind` a kit wrote: the kit's own
   * types carry its prefix in the document, so the default needs it too.
   */
  refKindKit?: KitRef;
  /** Set on a resolved alias: the defaults its alias registrations set, without the target's. */
  aliasDefaults?: Record<string, string>;
  /** The concrete entry this one replaced when a template overrode it with its own source. */
  replaces?: ConcreteEntry;
  /**
   * Set when a template redrew a kit's component: the reference type stays that of
   * the kit's definition, whatever the template's file declares.
   */
  keepsRefType?: true;
  /** Where an alias's reference type comes from when its target is an override; it replaces nothing. */
  refFallback?: ConcreteEntry;
}

/** A component registration that follows another one by name. */
export interface AliasEntry extends EntryMeta {
  kind: "alias";
  aliasOf: string;
}

export type MergedEntry = ConcreteEntry | AliasEntry;
