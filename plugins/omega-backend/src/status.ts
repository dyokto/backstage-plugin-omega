import type {
  OmegaApplicablePolicy,
  OmegaEntityStatus,
  OmegaGroupMembership,
  OmegaPlacement,
  OmegaPolicySource,
  OmegaUnclassifiedPolicy,
} from '@dyokto/backstage-plugin-omega-common';
import {
  principalScopeCovers,
  renderActionScope,
  renderScope,
  splitPolicySource,
  subjectKey,
  type PrincipalSubject,
} from './cedar';
import type { OmegaClient } from './omegaClient';
import { domainChain, parseSpiffeId, placeSpiffeId } from './spiffe';

/** The most domains or policies read from omega for one entity. */
const LIST_LENGTH_MAX = 1000;

/** How many requests to omega run at once while reading one entity. */
const CONCURRENT_REQUESTS_MAX = 8;

type DomainList = { items: { name: string; parent?: string }[] };
type GroupList = {
  items: {
    domain: string;
    name: string;
    members?: { principal: string; expires_at?: string }[];
  }[];
};
type PolicyList = { items: { id: string; source: 'file' | 'api' }[] };
type Policy = { id: string; source: 'file' | 'api'; text?: string };

export type StatusOptions = {
  trustDomain: string;
  exposePolicyText: boolean;
};

export type Subject = {
  spiffeId?: string;
  domain?: string;
};

function bounded<T>(items: T[] | undefined, what: string): T[] {
  if (!Array.isArray(items)) {
    throw new Error(`omega returned no ${what} list`);
  }
  if (items.length > LIST_LENGTH_MAX) {
    throw new Error(
      `omega listed ${items.length} ${what}; the plugin reads at most ${LIST_LENGTH_MAX}`,
    );
  }
  return items;
}

async function mapConcurrently<T, R>(
  items: T[],
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await work(items[index]);
    }
  };
  const workers = Math.min(CONCURRENT_REQUESTS_MAX, items.length);
  await Promise.all(Array.from({ length: workers }, worker));
  return results;
}

async function readDomains(client: OmegaClient): Promise<Map<string, string>> {
  const list = await client.getJson<DomainList>('/v1/domains');
  const domains = new Map<string, string>();
  for (const domain of bounded(list.items, 'domains')) {
    domains.set(domain.name, domain.parent ?? '');
  }
  return domains;
}

/** The groups `spiffeId` is a member of at `now`; expired memberships do not count. */
async function readMemberships(
  client: OmegaClient,
  domains: string[],
  spiffeId: string,
  now: Date,
): Promise<OmegaGroupMembership[]> {
  const lists = await mapConcurrently(domains, domain =>
    client.getJson<GroupList>(
      `/v1/domains/${encodeURIComponent(domain)}/groups`,
    ),
  );
  const memberships: OmegaGroupMembership[] = [];
  for (const list of lists) {
    for (const group of bounded(list.items, 'groups')) {
      for (const member of group.members ?? []) {
        if (member.principal !== spiffeId) {
          continue;
        }
        if (member.expires_at && new Date(member.expires_at) <= now) {
          continue;
        }
        const id = `${group.domain}:${group.name}`;
        memberships.push(
          member.expires_at ? { id, expiresAt: member.expires_at } : { id },
        );
      }
    }
  }
  return memberships.sort((a, b) => a.id.localeCompare(b.id));
}

function place(
  subject: Subject,
  trustDomain: string,
  domains: Map<string, string>,
): { placement: OmegaPlacement; domain?: string } {
  if (subject.spiffeId === undefined) {
    if (subject.domain !== undefined && domains.has(subject.domain)) {
      return { placement: 'in-domain', domain: subject.domain };
    }
    return { placement: 'unknown-domain' };
  }
  const parsed = parseSpiffeId(subject.spiffeId);
  if (!parsed) {
    return { placement: 'invalid-spiffe-id' };
  }
  if (parsed.trustDomain !== trustDomain) {
    return { placement: 'foreign-trust-domain' };
  }
  const domain = placeSpiffeId(parsed, domains);
  return domain
    ? { placement: 'in-domain', domain }
    : { placement: 'no-domain' };
}

async function classifyPolicies(
  client: OmegaClient,
  principal: PrincipalSubject,
  exposePolicyText: boolean,
): Promise<{
  policies: OmegaApplicablePolicy[];
  unclassified: OmegaUnclassifiedPolicy[];
}> {
  const list = await client.getJson<PolicyList>('/v1/policies');
  const sources = bounded(list.items, 'policies');
  const texts = await mapConcurrently(sources, item =>
    client.getJson<Policy>(`/v1/policies/${encodeURIComponent(item.id)}`),
  );
  const policies: OmegaApplicablePolicy[] = [];
  const unclassified: OmegaUnclassifiedPolicy[] = [];
  sources.forEach((item, index) => {
    const source: OmegaPolicySource = { id: item.id, kind: item.source };
    const text = texts[index].text;
    if (typeof text !== 'string') {
      unclassified.push({ source, error: 'omega returned no policy text' });
      return;
    }
    let named;
    try {
      named = splitPolicySource(source, text);
    } catch (error) {
      unclassified.push({ source, error: (error as Error).message });
      return;
    }
    for (const policy of named) {
      if (!principalScopeCovers(policy.json.principal, principal)) {
        continue;
      }
      policies.push({
        id: policy.id,
        source,
        effect: policy.json.effect,
        principal: renderScope('principal', policy.json.principal),
        action: renderActionScope(policy.json.action),
        resource: renderScope('resource', policy.json.resource),
        conditional: (policy.json.conditions ?? []).length > 0,
        ...(exposePolicyText ? { text: policy.text } : {}),
      });
    }
  });
  return { policies, unclassified };
}

/**
 * Reads what omega knows about a subject: where it is placed in the domain
 * tree, the groups its SPIFFE ID belongs to, and the Cedar policies whose
 * principal scope covers it.
 */
export async function readEntityStatus(
  client: OmegaClient,
  options: StatusOptions,
  subject: Subject,
  now: Date = new Date(),
): Promise<OmegaEntityStatus> {
  if (subject.spiffeId === undefined && subject.domain === undefined) {
    throw new Error('a subject needs a SPIFFE ID or a domain');
  }
  const domains = await readDomains(client);
  const { placement, domain } = place(subject, options.trustDomain, domains);
  const chain = domain ? domainChain(domain, domains) : [];
  const groups = subject.spiffeId
    ? await readMemberships(client, [...domains.keys()], subject.spiffeId, now)
    : [];
  const ancestors = new Set<string>([
    ...chain.map(name => subjectKey('Domain', name)),
    ...groups.map(group => subjectKey('Group', group.id)),
  ]);
  const { policies, unclassified } = await classifyPolicies(
    client,
    { spiffeId: subject.spiffeId, ancestors },
    options.exposePolicyText,
  );
  return {
    ...(subject.spiffeId !== undefined ? { spiffeId: subject.spiffeId } : {}),
    ...(subject.domain !== undefined
      ? { annotatedDomain: subject.domain }
      : {}),
    trustDomain: options.trustDomain,
    placement,
    domains: chain,
    groups,
    policies,
    unclassified,
    readAt: now.toISOString(),
  };
}
