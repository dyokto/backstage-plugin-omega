import type {
  HttpAuthService,
  LoggerService,
} from '@backstage/backend-plugin-api';
import {
  InputError,
  NotFoundError,
  ServiceUnavailableError,
} from '@backstage/errors';
import type { CatalogService } from '@backstage/plugin-catalog-node';
import {
  OMEGA_DOMAIN_ANNOTATION,
  OMEGA_SPIFFE_ID_ANNOTATION,
} from '@dyokto/backstage-plugin-omega-common';
import express from 'express';
import Router from 'express-promise-router';
import type { OmegaClient } from './omegaClient';
import { readEntityStatus, type StatusOptions } from './status';

export type RouterOptions = {
  httpAuth: HttpAuthService;
  catalog: CatalogService;
  logger: LoggerService;
  client: OmegaClient;
  status: StatusOptions;
};

function annotation(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export async function createRouter(
  options: RouterOptions,
): Promise<express.Router> {
  const { httpAuth, catalog, logger, client, status } = options;
  const router = Router();

  // The entity is read from the catalog with the caller's credentials, so a
  // caller only learns about omega subjects of entities it may already see,
  // and the SPIFFE ID always comes from the catalog, never from the request.
  router.get('/entities/:kind/:namespace/:name/status', async (req, res) => {
    const credentials = await httpAuth.credentials(req, {
      allow: ['user', 'service'],
    });
    const { kind, namespace, name } = req.params;
    const entity = await catalog.getEntityByRef(
      { kind, namespace, name },
      { credentials },
    );
    if (!entity) {
      throw new NotFoundError(`no entity ${kind}:${namespace}/${name}`);
    }
    const annotations = entity.metadata.annotations ?? {};
    const spiffeId = annotation(annotations[OMEGA_SPIFFE_ID_ANNOTATION]);
    const domain = annotation(annotations[OMEGA_DOMAIN_ANNOTATION]);
    if (!spiffeId && !domain) {
      throw new InputError(
        `the entity has neither ${OMEGA_SPIFFE_ID_ANNOTATION} nor ${OMEGA_DOMAIN_ANNOTATION}`,
      );
    }
    try {
      res.json(await readEntityStatus(client, status, { spiffeId, domain }));
    } catch (error) {
      logger.warn(
        `reading omega for ${kind}:${namespace}/${name} failed: ${error}`,
      );
      throw new ServiceUnavailableError(
        `could not read omega: ${(error as Error).message}`,
      );
    }
  });

  return router;
}
