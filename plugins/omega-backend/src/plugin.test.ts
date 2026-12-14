import type { JsonObject } from '@backstage/types';
import {
  mockCredentials,
  mockServices,
  startTestBackend,
} from '@backstage/backend-test-utils';
import { catalogServiceMock } from '@backstage/plugin-catalog-node/testUtils';
import { AuthorizeResult } from '@backstage/plugin-permission-common';
import request from 'supertest';
import { omegaPlugin } from './plugin';
import { testEntities } from './testUtils/entities';
import { mediaBundle, startFakeOmega } from './testUtils/fakeOmega';

const statusPath = (name: string) =>
  `/api/omega/entities/component/default/${name}/status`;

async function backendFor(
  omega: JsonObject,
  permission:
    | AuthorizeResult.ALLOW
    | AuthorizeResult.DENY = AuthorizeResult.ALLOW,
) {
  const { server } = await startTestBackend({
    features: [
      omegaPlugin,
      mockServices.rootConfig.factory({ data: { omega } }),
      mockServices.permissions.factory({ result: permission }),
      catalogServiceMock.factory({ entities: testEntities }),
    ],
  });
  return server;
}

describe('omega backend plugin', () => {
  let fake: Awaited<ReturnType<typeof startFakeOmega>>;

  beforeEach(async () => {
    fake = await startFakeOmega({ body: mediaBundle() });
  });

  afterEach(() => fake.close());

  it('serves the status of an annotated entity', async () => {
    const server = await backendFor({ baseUrl: fake.baseUrl });
    const response = await request(server).get(statusPath('news-web'));
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      spiffeId: 'spiffe://omega.local/media/news/web',
      placement: 'in-domain',
      domains: ['media.news', 'media'],
      revision: 'rev-1',
    });
    expect(
      response.body.policies.map((policy: { id: string }) => policy.id),
    ).toContain('media-may-read');
    expect(JSON.stringify(response.body)).not.toMatch(
      /"(text|action|resource)"/,
    );
  });

  it('reads the bundle once for several page views', async () => {
    const server = await backendFor({ baseUrl: fake.baseUrl });
    await request(server).get(statusPath('news-web')).expect(200);
    await request(server).get(statusPath('media-team-services')).expect(200);
    expect(fake.requests.map(entry => entry.url)).toEqual([
      '/v1/policy/bundle',
    ]);
  });

  it('refuses a caller without credentials', async () => {
    const server = await backendFor({ baseUrl: fake.baseUrl });
    const response = await request(server)
      .get(statusPath('news-web'))
      .set('Authorization', mockCredentials.none.header());
    expect(response.status).toBe(401);
    expect(fake.requests).toEqual([]);
  });

  it('refuses a caller the permission policy denies', async () => {
    const server = await backendFor(
      { baseUrl: fake.baseUrl },
      AuthorizeResult.DENY,
    );
    const response = await request(server).get(statusPath('news-web'));
    expect(response.status).toBe(403);
    expect(fake.requests).toEqual([]);
  });

  it('honours the annotations only from allowed origin locations', async () => {
    const allowed = await backendFor({
      baseUrl: fake.baseUrl,
      allowedOriginLocations: ['url:https://github.com/example/'],
    });
    await request(allowed).get(statusPath('news-web')).expect(200);
    const refused = await backendFor({
      baseUrl: fake.baseUrl,
      allowedOriginLocations: ['url:https://github.com/other-org/'],
    });
    const response = await request(refused).get(statusPath('news-web'));
    expect(response.status).toBe(403);
    expect(response.body.error.message).toMatch(/allowedOriginLocations/);
  });

  it('answers 404 for an entity the catalog does not return', async () => {
    const server = await backendFor({ baseUrl: fake.baseUrl });
    expect((await request(server).get(statusPath('missing'))).status).toBe(404);
    expect(fake.requests).toEqual([]);
  });

  it('answers 400 for an entity without an omega annotation', async () => {
    const server = await backendFor({ baseUrl: fake.baseUrl });
    expect((await request(server).get(statusPath('unannotated'))).status).toBe(
      400,
    );
    expect(fake.requests).toEqual([]);
  });

  it('answers 503 without details when omega cannot be read', async () => {
    const server = await backendFor({ baseUrl: 'http://127.0.0.1:9' });
    const response = await request(server).get(statusPath('news-web'));
    expect(response.status).toBe(503);
    expect(response.body.error.message).toMatch(
      /^could not read omega; log id [0-9a-f-]{36}$/,
    );
  });

  it("says when omega refuses the backend identity, without omega's text", async () => {
    fake.serve({
      status: 403,
      body: { error: 'reading the policy bundle needs --decision-recorder' },
    });
    const server = await backendFor({ baseUrl: fake.baseUrl });
    const response = await request(server).get(statusPath('news-web'));
    expect(response.status).toBe(503);
    expect(response.body.error.message).toMatch(
      /^omega refused the backend's identity \(403\); log id /,
    );
  });

  it('sends the scopes and text when configured to', async () => {
    const server = await backendFor({
      baseUrl: fake.baseUrl,
      exposePolicyText: true,
    });
    const response = await request(server).get(statusPath('news-web'));
    const read = response.body.policies.find(
      (policy: { id: string }) => policy.id === 'media-may-read',
    );
    expect(read).toMatchObject({
      action: 'action == Action::"read"',
      resource: 'resource',
    });
    expect(read.text).toContain('permit (principal in Domain::"media"');
  });
});
