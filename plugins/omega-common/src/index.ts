/**
 * Types and annotation names shared by the omega frontend and backend plugins.
 *
 * @packageDocumentation
 */

import { RESOURCE_TYPE_CATALOG_ENTITY } from '@backstage/plugin-catalog-common/alpha';
import { createPermission } from '@backstage/plugin-permission-common';

/**
 * Permission to read what omega knows about a catalog entity. The backend
 * checks it with the caller's credentials against the entity, so a
 * permission policy can limit who sees omega data, per entity.
 *
 * @public
 */
export const omegaEntityStatusReadPermission = createPermission({
  name: 'omega.entity.status.read',
  attributes: { action: 'read' },
  resourceType: RESOURCE_TYPE_CATALOG_ENTITY,
});

/**
 * Catalog annotation holding the workload's SPIFFE ID, for example
 * `spiffe://omega.local/media/news/web`.
 *
 * @public
 */
export const OMEGA_SPIFFE_ID_ANNOTATION = 'dyokto.github.io/omega-spiffe-id';

/**
 * Catalog annotation holding an omega domain name, for example `media.news`.
 * Used when an entity has no single SPIFFE ID, or to check that the SPIFFE ID
 * lands in the domain the owners expect.
 *
 * @public
 */
export const OMEGA_DOMAIN_ANNOTATION = 'dyokto.github.io/omega-domain';

/**
 * Where omega places the annotated subject.
 *
 * - `in-domain`: a SPIFFE ID in the local trust domain that omega places in a
 *   domain, or an annotated domain that exists.
 * - `no-domain`: a SPIFFE ID in the local trust domain whose path matches no
 *   existing domain.
 * - `foreign-trust-domain`: a SPIFFE ID in another trust domain; omega never
 *   places it in a domain.
 * - `invalid-spiffe-id`: the annotation is not a canonical SPIFFE ID.
 * - `unknown-domain`: only a domain is annotated and omega has no such domain.
 *
 * @public
 */
export type OmegaPlacement =
  | 'in-domain'
  | 'no-domain'
  | 'foreign-trust-domain'
  | 'invalid-spiffe-id'
  | 'unknown-domain';

/**
 * Where a policy comes from: a `--policy-dir` file or a policy stored
 * through `/v1/policies`.
 *
 * @public
 */
export type OmegaPolicySource = {
  /** The id omega lists the policy under (`media.cedar`, `block-web`). */
  id: string;
  kind: 'file' | 'api';
};

/**
 * One Cedar policy whose principal scope covers the subject.
 *
 * @public
 */
export type OmegaApplicablePolicy = {
  /** The policy id as omega reports it in AuthZEN `reasons`. */
  id: string;
  source: OmegaPolicySource;
  effect: 'permit' | 'forbid';
  /** The principal scope that matched, in Cedar syntax. */
  principal: string;
  /**
   * The action scope, in Cedar syntax. Present only when the backend is
   * configured to expose policy text: it names the actions the policy covers.
   */
  action?: string;
  /**
   * The resource scope, in Cedar syntax. Present only when the backend is
   * configured to expose policy text: it can name resources.
   */
  resource?: string;
  /** True when the policy has `when` or `unless` clauses. */
  conditional: boolean;
  /** The policy text; present only when the backend is configured to show it. */
  text?: string;
};

/**
 * A policy source the backend could not split into Cedar policies.
 *
 * @public
 */
export type OmegaUnclassifiedPolicy = {
  source: OmegaPolicySource;
  /**
   * Why: `does not parse`, `holds a template` or `cannot be named`. With
   * policy text exposed, followed by the parser's message.
   */
  error: string;
};

/**
 * A group the subject is a member of right now.
 *
 * @public
 */
export type OmegaGroupMembership = {
  /** `<domain>:<name>`, as policies refer to it with `Group::"..."`. */
  id: string;
  /** RFC 3339 time the membership ends; absent when it does not expire. */
  expiresAt?: string;
};

/**
 * What the omega backend plugin returns for one catalog entity.
 *
 * @public
 */
export type OmegaEntityStatus = {
  /** The annotated SPIFFE ID, if any. */
  spiffeId?: string;
  /** The annotated domain, if any. */
  annotatedDomain?: string;
  /** omega's trust domain, as its policy bundle reports it. */
  trustDomain: string;
  placement: OmegaPlacement;
  /**
   * The domain omega places the subject in, then each ancestor up to the
   * top level. Empty when the subject is in no domain.
   */
  domains: string[];
  /** Groups the SPIFFE ID is a member of now. Empty without a SPIFFE ID. */
  groups: OmegaGroupMembership[];
  /** Policies whose principal scope covers the subject. */
  policies: OmegaApplicablePolicy[];
  /** Policy sources that could not be classified; the list above may be incomplete. */
  unclassified: OmegaUnclassifiedPolicy[];
  /** The omega policy bundle revision the answer was computed from. */
  revision: string;
  /** RFC 3339 time the backend last read the bundle from omega. */
  readAt: string;
};
