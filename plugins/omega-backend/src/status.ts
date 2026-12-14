import type {
  OmegaApplicablePolicy,
  OmegaEntityStatus,
  OmegaGroupMembership,
  OmegaPlacement,
  OmegaUnclassifiedPolicy,
} from '@dyokto/backstage-plugin-omega-common';
import { entityKey, type BundleSnapshot } from './bundle';
import {
  principalScopeCovers,
  renderActionScope,
  renderScope,
  type PrincipalSubject,
} from './cedar';
import { domainChain, parseSpiffeId, placeSpiffeId } from './spiffe';

/** omega's entity type for a SPIFFE principal (internal/server/policy/directory.go). */
const SPIFFE_ENTITY_TYPE = 'Spiffe';

export type StatusOptions = {
  /**
   * Send policy text, action and resource scopes, and parser messages.
   * omega shows them only to root admins and decision recorders.
   */
  exposePolicyText: boolean;
};

export type Subject = {
  spiffeId?: string;
  domain?: string;
};

function place(
  subject: Subject,
  snapshot: BundleSnapshot,
): { placement: OmegaPlacement; domain?: string } {
  if (subject.spiffeId === undefined) {
    if (subject.domain !== undefined && snapshot.domains.has(subject.domain)) {
      return { placement: 'in-domain', domain: subject.domain };
    }
    return { placement: 'unknown-domain' };
  }
  const parsed = parseSpiffeId(subject.spiffeId);
  if (!parsed) {
    return { placement: 'invalid-spiffe-id' };
  }
  // omega places nothing when it has no trust domain (directory.go).
  if (
    snapshot.trustDomain === '' ||
    parsed.trustDomain !== snapshot.trustDomain
  ) {
    return { placement: 'foreign-trust-domain' };
  }
  const domain = placeSpiffeId(parsed, snapshot.domains);
  return domain
    ? { placement: 'in-domain', domain }
    : { placement: 'no-domain' };
}

/** The memberships of `spiffeId` that count at `now`: omega ignores expired ones. */
function liveMemberships(
  snapshot: BundleSnapshot,
  spiffeId: string,
  now: Date,
): OmegaGroupMembership[] {
  const memberships: OmegaGroupMembership[] = [];
  for (const entry of snapshot.memberships.get(spiffeId) ?? []) {
    if (entry.expiresAt && new Date(entry.expiresAt) <= now) {
      continue;
    }
    memberships.push(
      entry.expiresAt
        ? { id: entry.group, expiresAt: entry.expiresAt }
        : { id: entry.group },
    );
  }
  return memberships.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Every entity reachable from `direct` through the bundle's parent links:
 * what Cedar's `in` checks. Bounded by the number of entities, so a cycle in
 * the static entities cannot loop.
 */
function transitiveAncestors(
  snapshot: BundleSnapshot,
  direct: string[],
): Set<string> {
  const ancestors = new Set<string>();
  const queue = [...direct];
  while (
    queue.length > 0 &&
    ancestors.size <= snapshot.parents.size + direct.length
  ) {
    const key = queue.shift() as string;
    if (ancestors.has(key)) {
      continue;
    }
    ancestors.add(key);
    queue.push(...(snapshot.parents.get(key) ?? []));
  }
  return ancestors;
}

function unclassified(
  snapshot: BundleSnapshot,
  exposePolicyText: boolean,
): OmegaUnclassifiedPolicy[] {
  return snapshot.sources
    .filter(parsed => parsed.error)
    .map(parsed => ({
      source: parsed.source,
      error: exposePolicyText ? parsed.error!.message : parsed.error!.reason,
    }));
}

function applicable(
  snapshot: BundleSnapshot,
  principal: PrincipalSubject,
  exposePolicyText: boolean,
): OmegaApplicablePolicy[] {
  const policies: OmegaApplicablePolicy[] = [];
  for (const parsed of snapshot.sources) {
    for (const policy of parsed.policies) {
      if (!principalScopeCovers(policy.json.principal, principal)) {
        continue;
      }
      const entry: OmegaApplicablePolicy = {
        id: policy.id,
        source: parsed.source,
        effect: policy.json.effect,
        principal: renderScope('principal', policy.json.principal),
        conditional: (policy.json.conditions ?? []).length > 0,
      };
      if (exposePolicyText) {
        entry.action = renderActionScope(policy.json.action);
        entry.resource = renderScope('resource', policy.json.resource);
        entry.text = policy.text;
      }
      policies.push(entry);
    }
  }
  return policies;
}

/**
 * Computes, from one omega policy bundle, where omega places a subject, the
 * groups its SPIFFE ID belongs to now, and the Cedar policies whose principal
 * scope covers it.
 */
export function readEntityStatus(
  snapshot: BundleSnapshot,
  options: StatusOptions,
  subject: Subject,
  now: Date = new Date(),
): OmegaEntityStatus {
  if (subject.spiffeId === undefined && subject.domain === undefined) {
    throw new Error('a subject needs a SPIFFE ID or a domain');
  }
  const { placement, domain } = place(subject, snapshot);
  const chain = domain ? domainChain(domain, snapshot.domains) : [];
  const groups = subject.spiffeId
    ? liveMemberships(snapshot, subject.spiffeId, now)
    : [];
  const direct = domain ? [entityKey('Domain', domain)] : [];
  direct.push(...groups.map(group => entityKey('Group', group.id)));
  if (subject.spiffeId !== undefined) {
    // A static entity for the SPIFFE ID keeps its own parents; omega adds
    // the domain and groups to them (withSPIFFEParents).
    direct.push(
      ...(snapshot.parents.get(
        entityKey(SPIFFE_ENTITY_TYPE, subject.spiffeId),
      ) ?? []),
    );
  }
  const principal = {
    spiffeId: subject.spiffeId,
    ancestors: transitiveAncestors(snapshot, direct),
  };
  return {
    ...(subject.spiffeId !== undefined ? { spiffeId: subject.spiffeId } : {}),
    ...(subject.domain !== undefined
      ? { annotatedDomain: subject.domain }
      : {}),
    trustDomain: snapshot.trustDomain,
    placement,
    domains: chain,
    groups,
    policies: applicable(snapshot, principal, options.exposePolicyText),
    unclassified: unclassified(snapshot, options.exposePolicyText),
    revision: snapshot.revision,
    readAt: snapshot.readAt.toISOString(),
  };
}
