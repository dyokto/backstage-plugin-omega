import { randomUUID } from 'node:crypto';
import type {
  HttpAuthService,
  LoggerService,
  PermissionsService,
} from '@backstage/backend-plugin-api';
import { stringifyEntityRef, type Entity } from '@backstage/catalog-model';
import {
  InputError,
  NotAllowedError,
  NotFoundError,
  ServiceUnavailableError,
} from '@backstage/errors';
import type { CatalogService } from '@backstage/plugin-catalog-node';
import { AuthorizeResult } from '@backstage/plugin-permission-common';
import {
  OMEGA_DOMAIN_ANNOTATION,
  OMEGA_SPIFFE_ID_ANNOTATION,
  omegaEntityStatusReadPermission,
} from '@dyokto/backstage-plugin-omega-common';
import express from 'express';
import Router from 'express-promise-router';
import type { BundleCache } from './bundle';
import { OmegaResponseError } from './omegaClient';
import { readEntityStatus, type StatusOptions } from './status';

/** The catalog annotation naming the location an entity was first read from. */
const ORIGIN_LOCATION_ANNOTATION = 'backstage.io/managed-by-origin-location';

export type RouterOptions = {
  httpAuth: HttpAuthService;
  permissions: PermissionsService;
  catalog: CatalogService;
  logger: LoggerService;
  bundles: BundleCache;
  status: StatusOptions;
  /**
   * When set, the omega annotations are honoured only on entities whose
   * origin location starts with one of these prefixes.
   */
  allowedOriginLocations?: string[];
};

function annotation(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function fromAllowedOrigin(
  entity: Entity,
  prefixes: string[] | undefined,
): boolean {
  if (prefixes === undefined) {
    return true;
  }
  const origin = entity.metadata.annotations?.[ORIGIN_LOCATION_ANNOTATION];
  return (
    origin !== undefined && prefixes.some(prefix => origin.startsWith(prefix))
  );
}

/**
 * The message the caller gets when omega cannot be read. Details (file
 * paths, hosts, omega's own error text) go to the log only, under logId.
 */
function publicReason(error: unknown, logId: string): string {
  if (
    error instanceof OmegaResponseError &&
    (error.status === 401 || error.status === 403)
  ) {
    return `omega refused the backend's identity (${error.status}); log id ${logId}`;
  }
  return `could not read omega; log id ${logId}`;
}

export async function createRouter(
  options: RouterOptions,
): Promise<express.Router> {
  const { httpAuth, permissions, catalog, logger, bundles, status } = options;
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
    const [decision] = await permissions.authorize(
      [
        {
          permission: omegaEntityStatusReadPermission,
          resourceRef: stringifyEntityRef(entity),
        },
      ],
      { credentials },
    );
    if (decision.result !== AuthorizeResult.ALLOW) {
      throw new NotAllowedError(
        'not allowed to read omega data for this entity',
      );
    }
    if (!fromAllowedOrigin(entity, options.allowedOriginLocations)) {
      throw new NotAllowedError(
        `the entity's ${ORIGIN_LOCATION_ANNOTATION} is not in omega.allowedOriginLocations`,
      );
    }
    const annotations = entity.metadata.annotations ?? {};
    const spiffeId = annotation(annotations[OMEGA_SPIFFE_ID_ANNOTATION]);
    const domain = annotation(annotations[OMEGA_DOMAIN_ANNOTATION]);
    if (!spiffeId && !domain) {
      throw new InputError(
        `the entity has neither ${OMEGA_SPIFFE_ID_ANNOTATION} nor ${OMEGA_DOMAIN_ANNOTATION}`,
      );
    }
    let snapshot;
    try {
      snapshot = await bundles.get();
    } catch (error) {
      const logId = randomUUID();
      logger.warn(
        `reading omega's policy bundle failed (log id ${logId}): ${error}`,
      );
      throw new ServiceUnavailableError(publicReason(error, logId));
    }
    res.json(readEntityStatus(snapshot, status, { spiffeId, domain }));
  });

  return router;
}
