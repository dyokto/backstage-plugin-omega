import http from 'node:http';
import type { AddressInfo } from 'node:net';

/** What the fake answers on GET /v1/policy/bundle. */
export type FakeBundle = { status?: number; body: unknown };

/**
 * Serves omega's policy bundle on loopback in omega's response shape, with
 * its ETag and If-None-Match handling, and records each request.
 */
export async function startFakeOmega(initial: FakeBundle) {
  let bundle = initial;
  const requests: { url: string; ifNoneMatch?: string }[] = [];
  const server = http.createServer((req, res) => {
    const ifNoneMatch = req.headers['if-none-match'];
    requests.push({ url: req.url ?? '', ifNoneMatch });
    if (req.url !== '/v1/policy/bundle') {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
      return;
    }
    const status = bundle.status ?? 200;
    if (status !== 200) {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(bundle.body));
      return;
    }
    const etag = JSON.stringify((bundle.body as { revision: string }).revision);
    if (ifNoneMatch === etag) {
      res.writeHead(304, { etag });
      res.end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json', etag });
    res.end(JSON.stringify(bundle.body));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    serve: (next: FakeBundle) => {
      bundle = next;
    },
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
}

/**
 * A bundle in omega's shape: media > media.news, sports; two groups; a
 * static entity that puts the web workload in Team::"news"; a file source
 * and a stored one.
 */
export function mediaBundle(revision = 'rev-1') {
  return {
    revision,
    policies: {
      'media.cedar': [
        '@id("media-may-read")',
        'permit (principal in Domain::"media", action == Action::"read", resource);',
        'permit (principal in Domain::"sports", action, resource);',
        'permit (principal in Group::"media:oncall", action == Action::"page", resource) when { context.paged };',
        'permit (principal in Group::"media:publishers", action == Action::"publish", resource);',
        'permit (principal in Org::"newsroom", action == Action::"edit", resource == Secret::"prod/db");',
      ].join('\n'),
      'api/block-web':
        'forbid (principal == Spiffe::"spiffe://omega.local/media/news/web", action, resource);',
    },
    entities: [
      {
        uid: { type: 'Spiffe', id: 'spiffe://omega.local/media/news/web' },
        attrs: {},
        parents: [{ type: 'Team', id: 'news' }],
      },
      {
        uid: { __entity: { type: 'Team', id: 'news' } },
        attrs: {},
        parents: [{ type: 'Org', id: 'newsroom' }],
      },
      // The projected directory wins: this cannot move media.news under sports.
      {
        uid: { type: 'Domain', id: 'media.news' },
        attrs: {},
        parents: [{ type: 'Domain', id: 'sports' }],
      },
    ],
    directory: {
      trust_domain: 'omega.local',
      domains: { media: '', 'media.news': 'media', sports: '' },
      groups: ['media:oncall', 'media:publishers'],
      memberships: {
        'spiffe://omega.local/media/news/web': [
          { group: 'media:oncall' },
          { group: 'media:publishers', expires_at: '2026-01-01T00:00:00Z' },
        ],
      },
    },
  };
}
