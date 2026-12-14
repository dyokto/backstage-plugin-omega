import {
  mockCredentials,
  mockServices,
  startTestBackend,
} from '@backstage/backend-test-utils';
import { catalogServiceMock } from '@backstage/plugin-catalog-node/testUtils';
import request from 'supertest';
import { omegaPlugin } from './plugin';
import { testEntities } from './testUtils/entities';
import { mediaRoutes, startFakeOmega } from './testUtils/fakeOmega';

async function backendFor(baseUrl: string) {
  const { server } = await startTestBackend({
    features: [
      omegaPlugin,
      mockServices.rootConfig.factory({ data: { omega: { baseUrl } } }),
      catalogServiceMock.factory({ entities: testEntities }),
    ],
  });
  return server;
}

describe('omega backend plugin', () => {
  let fake: Awaited<ReturnType<typeof startFakeOmega>>;

  beforeEach(async () => {
    fake = await startFakeOmega(mediaRoutes());
  });

  afterEach(() => fake.close());

  it('serves the status of an annotated entity', async () => {
    const server = await backendFor(fake.baseUrl);
    const response = await request(server).get(
      '/api/omega/entities/component/default/news-web/status',
    );
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      spiffeId: 'spiffe://omega.local/media/news/web',
      placement: 'in-domain',
      domains: ['media.news', 'media'],
    });
    expect(
      response.body.policies.map((policy: { id: string }) => policy.id),
    ).toContain('media-may-read');
    expect(response.body.policies[0].text).toBeUndefined();
  });

  it('refuses a caller without credentials', async () => {
    const server = await backendFor(fake.baseUrl);
    const response = await request(server)
      .get('/api/omega/entities/component/default/news-web/status')
      .set('Authorization', mockCredentials.none.header());
    expect(response.status).toBe(401);
    expect(fake.requested).toEqual([]);
  });

  it('answers 404 for an entity the catalog does not return', async () => {
    const server = await backendFor(fake.baseUrl);
    const response = await request(server).get(
      '/api/omega/entities/component/default/missing/status',
    );
    expect(response.status).toBe(404);
    expect(fake.requested).toEqual([]);
  });

  it('answers 400 for an entity without an omega annotation', async () => {
    const server = await backendFor(fake.baseUrl);
    const response = await request(server).get(
      '/api/omega/entities/component/default/unannotated/status',
    );
    expect(response.status).toBe(400);
    expect(fake.requested).toEqual([]);
  });

  it('answers 503 when omega cannot be read', async () => {
    const server = await backendFor('http://127.0.0.1:9');
    const response = await request(server).get(
      '/api/omega/entities/component/default/news-web/status',
    );
    expect(response.status).toBe(503);
    expect(response.body.error.message).toMatch(/could not read omega/);
  });
});
