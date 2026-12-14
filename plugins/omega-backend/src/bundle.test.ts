import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { BundleCache, entityKey, parseBundle } from './bundle';
import { OmegaClient } from './omegaClient';
import { mediaBundle, startFakeOmega } from './testUtils/fakeOmega';

const readAt = new Date('2026-12-14T00:00:00Z');

describe('parseBundle', () => {
  it('reads the directory, memberships and parent links', () => {
    const snapshot = parseBundle(mediaBundle(), readAt);
    expect(snapshot.trustDomain).toBe('omega.local');
    expect(snapshot.domains.get('media.news')).toBe('media');
    expect(snapshot.parents.get(entityKey('Domain', 'media.news'))).toEqual([
      entityKey('Domain', 'media'),
    ]);
    expect(snapshot.parents.get(entityKey('Team', 'news'))).toEqual([
      entityKey('Org', 'newsroom'),
    ]);
    expect(
      snapshot.memberships.get('spiffe://omega.local/media/news/web'),
    ).toEqual([
      { group: 'media:oncall' },
      { group: 'media:publishers', expiresAt: '2026-01-01T00:00:00Z' },
    ]);
    expect(snapshot.sources.map(source => source.source)).toEqual([
      { id: 'block-web', kind: 'api' },
      { id: 'media.cedar', kind: 'file' },
    ]);
  });

  it.each([
    ['no revision', { ...mediaBundle(), revision: '' }],
    ['no directory', { revision: 'r', policies: {} }],
    [
      'a policy that is not text',
      { ...mediaBundle(), policies: { 'a.cedar': 1 } },
    ],
    ['entities that are not an array', { ...mediaBundle(), entities: {} }],
    [
      'an entity without a uid',
      { ...mediaBundle(), entities: [{ parents: [] }] },
    ],
    [
      'a parent without a uid',
      {
        ...mediaBundle(),
        entities: [{ uid: { type: 'A', id: 'a' }, parents: [{}] }],
      },
    ],
  ])('refuses a bundle with %s', (_, body) => {
    expect(() => parseBundle(body, readAt)).toThrow();
  });
});

describe('BundleCache', () => {
  let fake: Awaited<ReturnType<typeof startFakeOmega>>;
  let clock: number;
  let cache: BundleCache;

  beforeEach(async () => {
    fake = await startFakeOmega({ body: mediaBundle('rev-1') });
    clock = 1_000_000;
    cache = new BundleCache(
      new OmegaClient({ baseUrl: fake.baseUrl, tls: {}, timeoutMs: 2000 }),
      5000,
      () => clock,
    );
  });

  afterEach(() => fake.close());

  it('shares one read between concurrent requests and reuses it within the TTL', async () => {
    const [a, b] = await Promise.all([cache.get(), cache.get()]);
    expect(a).toBe(b);
    clock += 4999;
    await cache.get();
    expect(fake.requests).toHaveLength(1);
  });

  it('revalidates with If-None-Match after the TTL and keeps the snapshot on 304', async () => {
    const first = await cache.get();
    clock += 5000;
    const second = await cache.get();
    expect(fake.requests[1].ifNoneMatch).toBe('"rev-1"');
    expect(second.sources).toBe(first.sources);
    expect(second.readAt.getTime()).toBe(clock);
  });

  it('takes a new revision when omega has one', async () => {
    await cache.get();
    fake.serve({ body: mediaBundle('rev-2') });
    clock += 5000;
    expect((await cache.get()).revision).toBe('rev-2');
  });

  it('does not cache a failure', async () => {
    fake.serve({ status: 403, body: { error: 'forbidden' } });
    await expect(cache.get()).rejects.toThrow(
      'omega answered 403 for GET /v1/policy/bundle: forbidden',
    );
    fake.serve({ body: mediaBundle('rev-3') });
    expect((await cache.get()).revision).toBe('rev-3');
  });
});

describe('OmegaClient', () => {
  it('gives up at the deadline even while omega keeps the response open', async () => {
    const server = http.createServer((_req, res) => {
      // Starts a body and never finishes it, so the socket is never idle long.
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{');
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const client = new OmegaClient({
      baseUrl: `http://127.0.0.1:${port}`,
      tls: {},
      timeoutMs: 200,
    });
    const started = Date.now();
    await expect(client.getBundle()).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2000);
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
});
