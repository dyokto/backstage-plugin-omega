import {
  PolicySourceError,
  splitPolicySource,
  type NamedPolicy,
} from './cedar';
import type { OmegaClient } from './omegaClient';

/** omega prefixes the bundle key of every stored policy with this. */
const STORED_POLICY_PREFIX = 'api/';

/** The most policy sources, domains or static entities read from one bundle. */
const BUNDLE_ITEMS_MAX = 10_000;

/**
 * omega's policy bundle (`GET /v1/policy/bundle`): the policy sources, the
 * static entities.json and the projected directory its engine decides from.
 * See internal/server/policy/bundle.go in omega.
 */
type BundleBody = {
  revision: string;
  policies: Record<string, string>;
  entities?: unknown;
  directory: {
    trust_domain?: string;
    domains?: Record<string, string>;
    groups?: string[];
    memberships?: Record<string, { group: string; expires_at?: string }[]>;
  };
};

/** One policy source from the bundle, split into named policies or not. */
export type ParsedSource = {
  source: { id: string; kind: 'file' | 'api' };
  policies: NamedPolicy[];
  error?: PolicySourceError;
};

/** A bundle parsed once per revision and shared by every request. */
export type BundleSnapshot = {
  revision: string;
  readAt: Date;
  trustDomain: string;
  /** Each domain mapped to its parent ("" at the top level). */
  domains: ReadonlyMap<string, string>;
  /** Each member SPIFFE ID mapped to its memberships. */
  memberships: ReadonlyMap<string, { group: string; expiresAt?: string }[]>;
  /**
   * Each entity mapped to its parents, as `Type::"id"` keys: the static
   * entities.json, then the projected Domain and Group entities, which win
   * over a static entity with the same UID as omega's engine does.
   */
  parents: ReadonlyMap<string, readonly string[]>;
  sources: ParsedSource[];
};

/** Returns the `Type::"id"` key of an entity. */
export function entityKey(type: string, id: string): string {
  return `${type}::${JSON.stringify(id)}`;
}

function bounded<T>(items: T[], what: string): T[] {
  if (items.length > BUNDLE_ITEMS_MAX) {
    throw new Error(
      `the bundle holds ${items.length} ${what}; at most ${BUNDLE_ITEMS_MAX} are read`,
    );
  }
  return items;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads an entity UID in Cedar's JSON forms: `{type, id}` or `{__entity: {type, id}}`. */
function uidKey(value: unknown): string | undefined {
  const plain =
    isRecord(value) && isRecord(value.__entity) ? value.__entity : value;
  if (!isRecord(plain)) {
    return undefined;
  }
  if (typeof plain.type !== 'string' || typeof plain.id !== 'string') {
    return undefined;
  }
  return entityKey(plain.type, plain.id);
}

/** The parents of each static entity in entities.json (a JSON array of entities). */
function staticParents(entities: unknown): Map<string, string[]> {
  const parents = new Map<string, string[]>();
  if (entities === undefined || entities === null) {
    return parents;
  }
  if (!Array.isArray(entities)) {
    throw new Error('the bundle entities are not a JSON array');
  }
  for (const entity of bounded(entities, 'static entities')) {
    const key = isRecord(entity) ? uidKey(entity.uid) : undefined;
    if (!key || !isRecord(entity)) {
      throw new Error('the bundle holds a static entity without a uid');
    }
    const list = Array.isArray(entity.parents) ? entity.parents : [];
    const keys = list.map(uidKey);
    if (keys.some(parent => parent === undefined)) {
      throw new Error(`the static entity ${key} has a parent without a uid`);
    }
    parents.set(key, keys as string[]);
  }
  return parents;
}

function parseSources(policies: Record<string, string>): ParsedSource[] {
  const names = bounded(Object.keys(policies), 'policy sources').sort();
  return names.map(name => {
    const stored = name.startsWith(STORED_POLICY_PREFIX);
    const source = {
      id: stored ? name.slice(STORED_POLICY_PREFIX.length) : name,
      kind: stored ? ('api' as const) : ('file' as const),
    };
    try {
      return { source, policies: splitPolicySource(source, policies[name]) };
    } catch (error) {
      if (error instanceof PolicySourceError) {
        return { source, policies: [], error };
      }
      throw error;
    }
  });
}

/** Validates the shape of a bundle body and parses it into a snapshot. */
export function parseBundle(raw: unknown, readAt: Date): BundleSnapshot {
  if (
    !isRecord(raw) ||
    typeof raw.revision !== 'string' ||
    raw.revision === ''
  ) {
    throw new Error('the bundle has no revision');
  }
  if (!isRecord(raw.policies) || !isRecord(raw.directory)) {
    throw new Error('the bundle has no policies or no directory');
  }
  const body = raw as BundleBody;
  for (const text of Object.values(body.policies)) {
    if (typeof text !== 'string') {
      throw new Error('the bundle holds a policy source that is not text');
    }
  }
  const directory = body.directory;
  const domains = new Map(
    bounded(Object.entries(directory.domains ?? {}), 'domains'),
  );
  const parents = staticParents(body.entities);
  // The projected directory wins over a static entity with the same UID
  // (omega's Engine.rebuildLocked).
  for (const [name, parent] of domains) {
    parents.set(
      entityKey('Domain', name),
      parent ? [entityKey('Domain', parent)] : [],
    );
  }
  for (const group of bounded(directory.groups ?? [], 'groups')) {
    parents.set(entityKey('Group', group), []);
  }
  const memberships = new Map<
    string,
    { group: string; expiresAt?: string }[]
  >();
  for (const [member, list] of bounded(
    Object.entries(directory.memberships ?? {}),
    'members',
  )) {
    memberships.set(
      member,
      list.map(entry =>
        entry.expires_at
          ? { group: entry.group, expiresAt: entry.expires_at }
          : { group: entry.group },
      ),
    );
  }
  return {
    revision: body.revision,
    readAt,
    trustDomain: directory.trust_domain ?? '',
    domains,
    memberships,
    parents,
    sources: parseSources(body.policies),
  };
}

/**
 * Holds the latest bundle for every request in the process. A snapshot is
 * reused for `ttlMs`; after that the next request revalidates it with
 * `If-None-Match`, and concurrent requests share that one read.
 */
export class BundleCache {
  private snapshot?: BundleSnapshot;
  private checkedAt = 0;
  private inFlight?: Promise<BundleSnapshot>;

  constructor(
    private readonly client: OmegaClient,
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  async get(): Promise<BundleSnapshot> {
    if (this.snapshot && this.now() - this.checkedAt < this.ttlMs) {
      return this.snapshot;
    }
    if (!this.inFlight) {
      this.inFlight = this.refresh().finally(() => {
        this.inFlight = undefined;
      });
    }
    return this.inFlight;
  }

  private async refresh(): Promise<BundleSnapshot> {
    const response = await this.client.getBundle(this.snapshot?.revision);
    const readAt = this.now();
    if (response.notModified) {
      if (!this.snapshot) {
        throw new Error('omega answered 304 to a request without a revision');
      }
      this.snapshot = { ...this.snapshot, readAt: new Date(readAt) };
    } else {
      this.snapshot = parseBundle(response.body, new Date(readAt));
    }
    this.checkedAt = readAt;
    return this.snapshot;
  }
}
