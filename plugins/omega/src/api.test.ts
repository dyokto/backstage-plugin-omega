import { OmegaBackendClient } from './api';
import { webStatus } from './testUtils';

describe('OmegaBackendClient', () => {
  it('asks the backend plugin for the entity, lower-cased and encoded', async () => {
    const fetch = jest.fn(
      async () => new Response(JSON.stringify(webStatus), { status: 200 }),
    );
    const client = new OmegaBackendClient({
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    await expect(
      client.getEntityStatus({
        kind: 'Component',
        namespace: 'default',
        name: 'news/web',
      }),
    ).resolves.toEqual(webStatus);
    expect(fetch).toHaveBeenCalledWith(
      'plugin://omega/entities/component/default/news%2Fweb/status',
    );
  });

  it('turns an error response into an error', async () => {
    const body = {
      error: {
        name: 'ServiceUnavailableError',
        message: 'could not read omega: down',
      },
    };
    const fetch = jest.fn(
      async () =>
        new Response(JSON.stringify(body), {
          status: 503,
          statusText: 'Service Unavailable',
          headers: { 'content-type': 'application/json' },
        }),
    );
    const client = new OmegaBackendClient({
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    await expect(
      client.getEntityStatus({
        kind: 'component',
        namespace: 'default',
        name: 'x',
      }),
    ).rejects.toThrow(/could not read omega: down/);
  });
});
