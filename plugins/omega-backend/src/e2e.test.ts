import { readFileSync } from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { mockServices, startTestBackend } from '@backstage/backend-test-utils';
import { catalogServiceMock } from '@backstage/plugin-catalog-node/testUtils';
import type { OmegaEntityStatus } from '@dyokto/backstage-plugin-omega-common';
import request from 'supertest';
import { omegaPlugin } from './plugin';
import { testEntities } from './testUtils/entities';

// Runs only from scripts/e2e.sh, which starts a real omega server with
// --require-auth and points these variables at it.
const baseUrl = process.env.OMEGA_E2E_BASE_URL;
const pki = process.env.OMEGA_E2E_PKI ?? '';
const describeE2e = baseUrl ? describe : describe.skip;

const pem = (name: string) => path.join(pki, name);

/** Asks omega's own AuthZEN PDP, as the root admin, for a decision. */
function evaluate(
  subject: string,
  action: string,
): Promise<{ decision: boolean; reasons?: string[] }> {
  const body = JSON.stringify({
    subject: { type: 'Spiffe', id: subject },
    action: { name: action },
    resource: { type: 'Doc', id: 'doc-1' },
  });
  return new Promise((resolve, reject) => {
    const req = https.request(
      `${baseUrl}/access/v1/evaluation`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        ca: readFileSync(pem('ca.pem')),
        cert: readFileSync(pem('root.pem')),
        key: readFileSync(pem('root.key')),
      },
      res => {
        let text = '';
        res.on('data', chunk => {
          text += chunk;
        });
        res.on('end', () => {
          if (res.statusCode !== 200) {
            reject(new Error(`evaluation answered ${res.statusCode}: ${text}`));
            return;
          }
          resolve(JSON.parse(text));
        });
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

async function backendAs(identity: string) {
  const { server } = await startTestBackend({
    features: [
      omegaPlugin,
      mockServices.rootConfig.factory({
        data: {
          omega: {
            baseUrl,
            tls: {
              caFile: pem('ca.pem'),
              certFile: pem(`${identity}.pem`),
              keyFile: pem(`${identity}.key`),
            },
          },
        },
      }),
      catalogServiceMock.factory({ entities: testEntities }),
    ],
  });
  return server;
}

async function statusOf(
  server: Awaited<ReturnType<typeof backendAs>>,
  name: string,
) {
  const response = await request(server).get(
    `/api/omega/entities/component/default/${name}/status`,
  );
  expect(response.status).toBe(200);
  return response.body as OmegaEntityStatus;
}

describeE2e('against a real omega server', () => {
  const web = 'spiffe://omega.local/media/news/web';

  it('places the workload and lists its group', async () => {
    const server = await backendAs('backstage');
    const status = await statusOf(server, 'news-web');
    expect(status.placement).toBe('in-domain');
    expect(status.domains).toEqual(['media.news', 'media']);
    expect(status.groups).toEqual([{ id: 'media:oncall' }]);
    expect(status.unclassified).toEqual([]);
  });

  it('lists every policy omega names as a reason for the workload', async () => {
    const server = await backendAs('backstage');
    const status = await statusOf(server, 'news-web');
    const listed = status.policies.map(policy => policy.id);
    expect(listed.sort()).toEqual(
      [
        'media-may-read',
        'media::policy1',
        'media::policy3',
        'api/block-web-deploy::policy0',
      ].sort(),
    );
    for (const action of ['read', 'page', 'review', 'deploy']) {
      const decision = await evaluate(web, action);
      expect(decision.reasons?.length).toBeGreaterThan(0);
      for (const reason of decision.reasons ?? []) {
        expect(listed).toContain(reason);
      }
    }
    const read = await evaluate(web, 'read');
    expect(read).toMatchObject({ decision: true, reasons: ['media-may-read'] });
    const deploy = await evaluate(web, 'deploy');
    expect(deploy).toMatchObject({
      decision: false,
      reasons: ['api/block-web-deploy::policy0'],
    });
  });

  it('lists nothing for a workload outside every domain, and omega denies it', async () => {
    const server = await backendAs('backstage');
    const status = await statusOf(server, 'payments-api');
    expect(status.placement).toBe('no-domain');
    expect(status.policies).toEqual([]);
    const decision = await evaluate(
      'spiffe://omega.local/payments/api',
      'read',
    );
    expect(decision.decision).toBe(false);
  });

  it('answers for a domain annotation alone', async () => {
    const server = await backendAs('backstage');
    const status = await statusOf(server, 'media-team-services');
    expect(status.domains).toEqual(['media']);
    expect(status.policies.map(policy => policy.id)).toEqual([
      'media-may-read',
    ]);
  });

  it("fails with omega's refusal when the backend identity may not read policy text", async () => {
    const server = await backendAs('stranger');
    const response = await request(server).get(
      '/api/omega/entities/component/default/news-web/status',
    );
    expect(response.status).toBe(503);
    expect(response.body.error.message).toMatch(
      /^omega refused the backend's identity \(403\); log id /,
    );
  });
});
