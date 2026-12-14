import { webStatus } from '../testUtils';
import { describePlacement, domainMismatch } from './describe';

describe('describePlacement', () => {
  it('names the domain for a placed SPIFFE ID', () => {
    expect(describePlacement(webStatus)).toBe(
      'omega places this SPIFFE ID in the domain media.news.',
    );
  });

  it('explains each placement that is not a domain', () => {
    expect(
      describePlacement({ ...webStatus, placement: 'no-domain', domains: [] }),
    ).toMatch(/matches no omega domain/);
    expect(
      describePlacement({
        ...webStatus,
        placement: 'foreign-trust-domain',
        domains: [],
      }),
    ).toMatch(/never places it in a domain/);
    expect(
      describePlacement({
        ...webStatus,
        placement: 'invalid-spiffe-id',
        domains: [],
      }),
    ).toMatch(/not a canonical/);
    expect(
      describePlacement({
        ...webStatus,
        spiffeId: undefined,
        annotatedDomain: 'x',
        placement: 'unknown-domain',
      }),
    ).toBe('omega has no domain named x.');
  });
});

describe('domainMismatch', () => {
  it('accepts the placed domain or one of its ancestors', () => {
    expect(domainMismatch(webStatus)).toBeUndefined();
    expect(
      domainMismatch({ ...webStatus, annotatedDomain: 'media.news' }),
    ).toBeUndefined();
  });

  it('warns when the SPIFFE ID lands elsewhere', () => {
    expect(domainMismatch({ ...webStatus, annotatedDomain: 'sports' })).toBe(
      'The entity is annotated with the domain sports, but omega places its SPIFFE ID in media.news.',
    );
    expect(
      domainMismatch({ ...webStatus, placement: 'no-domain', domains: [] }),
    ).toMatch(/in no domain\.$/);
  });
});
