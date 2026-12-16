import { parseBundle } from './bundle';
import { readEntityStatus } from './status';
import { mediaBundle } from './testUtils/fakeOmega';

const now = new Date('2026-12-14T00:00:00Z');
const hidden = { exposePolicyText: false };
const shown = { exposePolicyText: true };
const web = 'spiffe://omega.local/media/news/web';

function snapshot(bundle: ReturnType<typeof mediaBundle> = mediaBundle()) {
  return parseBundle(bundle, now);
}

describe('readEntityStatus', () => {
  it('places a workload, lists its live groups and the policies that cover it', () => {
    const status = readEntityStatus(snapshot(), hidden, { spiffeId: web }, now);
    expect(status).toMatchObject({
      spiffeId: web,
      trustDomain: 'omega.local',
      placement: 'in-domain',
      domains: ['media.news', 'media'],
      groups: [{ id: 'media:oncall' }],
      unclassified: [],
      revision: 'rev-1',
      readAt: now.toISOString(),
    });
    expect(status.policies).toEqual([
      {
        id: 'api/block-web::policy0',
        source: { id: 'block-web', kind: 'api' },
        effect: 'forbid',
        principal: 'principal == Spiffe::"spiffe://omega.local/media/news/web"',
        conditional: false,
      },
      {
        id: 'media-may-read',
        source: { id: 'media.cedar', kind: 'file' },
        effect: 'permit',
        principal: 'principal in Domain::"media"',
        conditional: false,
      },
      {
        id: 'media::policy2',
        source: { id: 'media.cedar', kind: 'file' },
        effect: 'permit',
        principal: 'principal in Group::"media:oncall"',
        conditional: true,
      },
      {
        id: 'media::policy4',
        source: { id: 'media.cedar', kind: 'file' },
        effect: 'permit',
        principal: 'principal in Org::"newsroom"',
        conditional: false,
      },
    ]);
  });

  it('keeps action, resource and text back unless policy text is exposed', () => {
    const quiet = readEntityStatus(snapshot(), hidden, { spiffeId: web }, now);
    expect(JSON.stringify(quiet)).not.toContain('prod/db');
    const open = readEntityStatus(snapshot(), shown, { spiffeId: web }, now);
    expect(open.policies[3]).toMatchObject({
      action: 'action == Action::"edit"',
      resource: 'resource == Secret::"prod/db"',
      text: 'permit (principal in Org::"newsroom", action == Action::"edit", resource == Secret::"prod/db");',
    });
  });

  it('follows static parents but lets the projected directory win', () => {
    const status = readEntityStatus(snapshot(), hidden, { spiffeId: web }, now);
    expect(status.domains).toEqual(['media.news', 'media']);
    expect(status.policies.map(policy => policy.id)).not.toContain(
      'media::policy1',
    );
  });

  it('places nothing for a path outside every domain', () => {
    const status = readEntityStatus(
      snapshot(),
      hidden,
      { spiffeId: 'spiffe://omega.local/payments/api' },
      now,
    );
    expect(status.placement).toBe('no-domain');
    expect(status.domains).toEqual([]);
    expect(status.policies).toEqual([]);
  });

  it('never places an ID from another trust domain', () => {
    const status = readEntityStatus(
      snapshot(),
      hidden,
      { spiffeId: 'spiffe://peer.example/media/web' },
      now,
    );
    expect(status.placement).toBe('foreign-trust-domain');
    expect(status.policies).toEqual([]);
  });

  it('places nothing when omega has no trust domain', () => {
    const bundle = mediaBundle();
    delete (bundle.directory as { trust_domain?: string }).trust_domain;
    const status = readEntityStatus(
      snapshot(bundle),
      hidden,
      { spiffeId: 'spiffe://omega.local/sports/x' },
      now,
    );
    expect(status.placement).toBe('foreign-trust-domain');
  });

  it('reports an ID that is not canonical', () => {
    const status = readEntityStatus(
      snapshot(),
      hidden,
      { spiffeId: 'spiffe://omega.local/media/' },
      now,
    );
    expect(status.placement).toBe('invalid-spiffe-id');
    expect(status.policies).toEqual([]);
  });

  it('answers for a domain alone', () => {
    const status = readEntityStatus(
      snapshot(),
      hidden,
      { domain: 'media.news' },
      now,
    );
    expect(status.placement).toBe('in-domain');
    expect(status.domains).toEqual(['media.news', 'media']);
    expect(status.groups).toEqual([]);
    expect(status.policies.map(policy => policy.id)).toEqual([
      'media-may-read',
    ]);
  });

  it('reports a domain omega does not have', () => {
    const status = readEntityStatus(
      snapshot(),
      hidden,
      { domain: 'payments' },
      now,
    );
    expect(status.placement).toBe('unknown-domain');
    expect(status.policies).toEqual([]);
  });

  it('lists a source it cannot parse, with the parser text only when exposed', () => {
    const bundle = mediaBundle();
    (bundle.policies as Record<string, string>)['api/broken'] =
      'forbid (principal';
    expect(
      readEntityStatus(snapshot(bundle), hidden, { domain: 'media' }, now)
        .unclassified,
    ).toEqual([
      { source: { id: 'broken', kind: 'api' }, error: 'does not parse' },
    ]);
    const open = readEntityStatus(
      snapshot(bundle),
      shown,
      { domain: 'media' },
      now,
    );
    expect(open.unclassified[0].error).toMatch(/^does not parse: .+/);
  });

  it('refuses a subject with neither a SPIFFE ID nor a domain', () => {
    expect(() => readEntityStatus(snapshot(), hidden, {}, now)).toThrow(
      /SPIFFE ID or a domain/,
    );
  });
});
