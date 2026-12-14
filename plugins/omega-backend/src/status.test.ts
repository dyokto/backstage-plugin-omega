import { OmegaClient } from './omegaClient';
import { readEntityStatus } from './status';
import { mediaRoutes, startFakeOmega } from './testUtils/fakeOmega';

const now = new Date('2026-12-14T00:00:00Z');
const options = { trustDomain: 'omega.local', exposePolicyText: false };

describe('readEntityStatus', () => {
  let fake: Awaited<ReturnType<typeof startFakeOmega>>;
  let client: OmegaClient;

  beforeEach(async () => {
    fake = await startFakeOmega(mediaRoutes());
    client = new OmegaClient({
      baseUrl: fake.baseUrl,
      tls: {},
      timeoutMs: 2000,
    });
  });

  afterEach(() => fake.close());

  it('places a workload, lists its live groups and the policies that cover it', async () => {
    const status = await readEntityStatus(
      client,
      options,
      { spiffeId: 'spiffe://omega.local/media/news/web' },
      now,
    );
    expect(status).toMatchObject({
      spiffeId: 'spiffe://omega.local/media/news/web',
      trustDomain: 'omega.local',
      placement: 'in-domain',
      domains: ['media.news', 'media'],
      groups: [{ id: 'media:oncall' }],
      unclassified: [],
      readAt: now.toISOString(),
    });
    expect(status.policies).toEqual([
      {
        id: 'media-may-read',
        source: { id: 'media.cedar', kind: 'file' },
        effect: 'permit',
        principal: 'principal in Domain::"media"',
        action: 'action == Action::"read"',
        resource: 'resource',
        conditional: false,
      },
      {
        id: 'media::policy2',
        source: { id: 'media.cedar', kind: 'file' },
        effect: 'permit',
        principal: 'principal in Group::"media:oncall"',
        action: 'action == Action::"page"',
        resource: 'resource',
        conditional: true,
      },
      {
        id: 'api/block-web::policy0',
        source: { id: 'block-web', kind: 'api' },
        effect: 'forbid',
        principal: 'principal == Spiffe::"spiffe://omega.local/media/news/web"',
        action: 'action',
        resource: 'resource',
        conditional: false,
      },
    ]);
  });

  it('includes the policy text only when configured to', async () => {
    const status = await readEntityStatus(
      client,
      { ...options, exposePolicyText: true },
      { spiffeId: 'spiffe://omega.local/media/news/web' },
      now,
    );
    expect(status.policies[2].text).toBe(
      'forbid (principal == Spiffe::"spiffe://omega.local/media/news/web", action, resource);',
    );
  });

  it('places nothing for a path outside every domain', async () => {
    const status = await readEntityStatus(
      client,
      options,
      { spiffeId: 'spiffe://omega.local/payments/api' },
      now,
    );
    expect(status.placement).toBe('no-domain');
    expect(status.domains).toEqual([]);
    expect(status.policies).toEqual([]);
  });

  it('never places an ID from another trust domain', async () => {
    const status = await readEntityStatus(
      client,
      options,
      { spiffeId: 'spiffe://peer.example/media/web' },
      now,
    );
    expect(status.placement).toBe('foreign-trust-domain');
    expect(status.domains).toEqual([]);
    expect(status.policies).toEqual([]);
  });

  it('reports an ID that is not canonical', async () => {
    const status = await readEntityStatus(
      client,
      options,
      { spiffeId: 'spiffe://omega.local/media/' },
      now,
    );
    expect(status.placement).toBe('invalid-spiffe-id');
    expect(status.policies).toEqual([]);
  });

  it('answers for a domain alone without reading groups', async () => {
    const status = await readEntityStatus(
      client,
      options,
      { domain: 'media.news' },
      now,
    );
    expect(status.placement).toBe('in-domain');
    expect(status.domains).toEqual(['media.news', 'media']);
    expect(status.policies.map(policy => policy.id)).toEqual([
      'media-may-read',
    ]);
    expect(fake.requested.some(path => path.includes('/groups'))).toBe(false);
  });

  it('reports a domain omega does not have', async () => {
    const status = await readEntityStatus(
      client,
      options,
      { domain: 'payments' },
      now,
    );
    expect(status.placement).toBe('unknown-domain');
    expect(status.policies).toEqual([]);
  });

  it('lists a source it cannot parse instead of hiding it', async () => {
    const routes = mediaRoutes();
    routes['/v1/policies/block-web'] = {
      body: {
        id: 'block-web',
        source: 'api',
        digest: 'y',
        text: 'forbid (principal',
      },
    };
    await fake.close();
    fake = await startFakeOmega(routes);
    client = new OmegaClient({
      baseUrl: fake.baseUrl,
      tls: {},
      timeoutMs: 2000,
    });
    const status = await readEntityStatus(
      client,
      options,
      { domain: 'media' },
      now,
    );
    expect(status.unclassified).toEqual([
      {
        source: { id: 'block-web', kind: 'api' },
        error: expect.stringMatching(/does not parse/),
      },
    ]);
  });

  it('fails when omega refuses to show policy text', async () => {
    const routes = mediaRoutes();
    routes['/v1/policies/block-web'] = {
      status: 403,
      body: { error: 'forbidden' },
    };
    await fake.close();
    fake = await startFakeOmega(routes);
    client = new OmegaClient({
      baseUrl: fake.baseUrl,
      tls: {},
      timeoutMs: 2000,
    });
    await expect(
      readEntityStatus(client, options, { domain: 'media' }, now),
    ).rejects.toThrow(
      'omega answered 403 for GET /v1/policies/block-web: forbidden',
    );
  });

  it('refuses a subject with neither a SPIFFE ID nor a domain', async () => {
    await expect(readEntityStatus(client, options, {}, now)).rejects.toThrow(
      /SPIFFE ID or a domain/,
    );
  });
});
