import http from 'node:http';
import type { AddressInfo } from 'node:net';

/** A path served by the fake: a JSON body, or a status with omega's error shape. */
export type FakeRoute = { status?: number; body: unknown };

/**
 * Serves fixed responses on loopback in omega's response shapes, and records
 * the paths it was asked for. Only for tests that do not need a real omega.
 */
export async function startFakeOmega(routes: Record<string, FakeRoute>) {
  const requested: string[] = [];
  const server = http.createServer((req, res) => {
    requested.push(req.url ?? '');
    const route = routes[req.url ?? ''];
    if (!route) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
      return;
    }
    res.writeHead(route.status ?? 200, { 'content-type': 'application/json' });
    res.end(
      typeof route.body === 'string' ? route.body : JSON.stringify(route.body),
    );
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requested,
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
}

/** A small directory: media > media.news, sports; one group; two policy sources. */
export function mediaRoutes(): Record<string, FakeRoute> {
  return {
    '/v1/domains': {
      body: {
        items: [
          { name: 'media', created_at: '2026-12-01T00:00:00Z' },
          {
            name: 'media.news',
            parent: 'media',
            created_at: '2026-12-01T00:00:00Z',
          },
          { name: 'sports', created_at: '2026-12-01T00:00:00Z' },
        ],
      },
    },
    '/v1/domains/media/groups': {
      body: {
        items: [
          {
            domain: 'media',
            name: 'oncall',
            members: [
              { principal: 'spiffe://omega.local/media/news/web' },
              {
                principal: 'spiffe://omega.local/media/news/cms',
                expires_at: '2026-01-01T00:00:00Z',
              },
            ],
            created_at: '2026-12-01T00:00:00Z',
          },
          {
            domain: 'media',
            name: 'publishers',
            members: [
              {
                principal: 'spiffe://omega.local/media/news/web',
                expires_at: '2026-01-01T00:00:00Z',
              },
            ],
            created_at: '2026-12-01T00:00:00Z',
          },
        ],
      },
    },
    '/v1/domains/media.news/groups': { body: { items: [] } },
    '/v1/domains/sports/groups': { body: { items: [] } },
    '/v1/policies': {
      body: {
        items: [
          { id: 'media.cedar', source: 'file', digest: 'x' },
          {
            id: 'block-web',
            source: 'api',
            digest: 'y',
            version: 1,
            etag: '"1-y"',
          },
        ],
      },
    },
    '/v1/policies/media.cedar': {
      body: {
        id: 'media.cedar',
        source: 'file',
        digest: 'x',
        text: [
          '@id("media-may-read")',
          'permit (principal in Domain::"media", action == Action::"read", resource);',
          'permit (principal in Domain::"sports", action, resource);',
          'permit (principal in Group::"media:oncall", action == Action::"page", resource) when { context.paged };',
          'permit (principal in Group::"media:publishers", action == Action::"publish", resource);',
        ].join('\n'),
      },
    },
    '/v1/policies/block-web': {
      body: {
        id: 'block-web',
        source: 'api',
        digest: 'y',
        text: 'forbid (principal == Spiffe::"spiffe://omega.local/media/news/web", action, resource);',
      },
    },
  };
}
