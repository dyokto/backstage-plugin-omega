import type { OmegaEntityStatus } from '@dyokto/backstage-plugin-omega-common';

/** One sentence on where omega places the subject. */
export function describePlacement(status: OmegaEntityStatus): string {
  switch (status.placement) {
    case 'in-domain':
      return status.spiffeId
        ? `omega places this SPIFFE ID in the domain ${status.domains[0]}.`
        : `The domain ${status.domains[0]} exists in omega.`;
    case 'no-domain':
      return `The SPIFFE ID is in the trust domain ${status.trustDomain}, but its path matches no omega domain.`;
    case 'foreign-trust-domain':
      return `The SPIFFE ID is not in the trust domain ${status.trustDomain}, so omega never places it in a domain.`;
    case 'invalid-spiffe-id':
      return 'The annotated value is not a canonical SPIFFE ID.';
    case 'unknown-domain':
      return `omega has no domain named ${status.annotatedDomain}.`;
    default:
      return 'Unknown placement.';
  }
}

/**
 * A warning when the annotated domain is not where omega places the SPIFFE
 * ID, or undefined when they agree or only one of them is annotated.
 */
export function domainMismatch(status: OmegaEntityStatus): string | undefined {
  if (!status.spiffeId || !status.annotatedDomain) {
    return undefined;
  }
  if (status.domains.includes(status.annotatedDomain)) {
    return undefined;
  }
  const actual = status.domains[0] ?? 'no domain';
  return `The entity is annotated with the domain ${status.annotatedDomain}, but omega places its SPIFFE ID in ${actual}.`;
}
