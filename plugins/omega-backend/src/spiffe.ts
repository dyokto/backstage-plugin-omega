/**
 * The longest SPIFFE ID accepted, in bytes (SPIFFE ID specification §2.3:
 * "URIs with a total length exceeding 2048 bytes SHOULD NOT be used").
 */
const SPIFFE_ID_LENGTH_MAX = 2048;

const SCHEME = 'spiffe://';
// SPIFFE ID specification §2.1 (trust domain) and §2.2 (path segments).
const TRUST_DOMAIN_PATTERN = /^[a-z0-9._-]+$/;
const PATH_SEGMENT_PATTERN = /^[a-zA-Z0-9._-]+$/;

/** A canonical SPIFFE ID split into its trust domain and path segments. */
export type SpiffeId = {
  trustDomain: string;
  segments: string[];
};

/**
 * Parses a SPIFFE ID with the rules go-spiffe's `spiffeid.FromString`
 * applies, which is what omega uses. Returns undefined for anything that is
 * not canonical: omega never places such an ID in a domain.
 */
export function parseSpiffeId(raw: string): SpiffeId | undefined {
  if (raw.length > SPIFFE_ID_LENGTH_MAX) {
    return undefined;
  }
  if (!raw.startsWith(SCHEME)) {
    return undefined;
  }
  const rest = raw.slice(SCHEME.length);
  const slash = rest.indexOf('/');
  const trustDomain = slash === -1 ? rest : rest.slice(0, slash);
  if (!TRUST_DOMAIN_PATTERN.test(trustDomain)) {
    return undefined;
  }
  if (slash === -1) {
    return { trustDomain, segments: [] };
  }
  const segments = rest.slice(slash + 1).split('/');
  for (const segment of segments) {
    if (segment === '.' || segment === '..') {
      return undefined;
    }
    if (!PATH_SEGMENT_PATTERN.test(segment)) {
      return undefined;
    }
  }
  return { trustDomain, segments };
}

/**
 * Returns the deepest existing domain whose labels prefix the SPIFFE ID's
 * path, or undefined. Mirrors omega's `domainOfSPIFFEID`
 * (internal/server/policy/directory.go): a segment holding a dot is not a
 * domain label, so matching stops before it.
 */
export function placeSpiffeId(
  id: SpiffeId,
  domains: ReadonlyMap<string, string>,
): string | undefined {
  let labels = id.segments;
  const dotted = labels.findIndex(segment => segment.includes('.'));
  if (dotted !== -1) {
    labels = labels.slice(0, dotted);
  }
  for (let count = labels.length; count > 0; count--) {
    const name = labels.slice(0, count).join('.');
    if (domains.has(name)) {
      return name;
    }
  }
  return undefined;
}

/**
 * Returns `name` followed by each ancestor up to the top level. Every name in
 * the chain must exist in `domains` (a name maps to its parent, "" at the top).
 */
export function domainChain(
  name: string,
  domains: ReadonlyMap<string, string>,
): string[] {
  const chain: string[] = [];
  let current: string | undefined = name;
  // A tree read from omega cannot be deeper than it has entries; the bound
  // stops a cycle in a malformed response from looping forever.
  while (current && chain.length <= domains.size) {
    if (!domains.has(current)) {
      throw new Error(
        `omega listed no domain named ${JSON.stringify(current)}`,
      );
    }
    chain.push(current);
    current = domains.get(current);
  }
  if (current) {
    throw new Error('the domain tree omega returned has a cycle');
  }
  return chain;
}
