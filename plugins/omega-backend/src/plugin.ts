import {
  coreServices,
  createBackendPlugin,
} from '@backstage/backend-plugin-api';
import { catalogServiceRef } from '@backstage/plugin-catalog-node';
import { omegaEntityStatusReadPermission } from '@dyokto/backstage-plugin-omega-common';
import { BundleCache } from './bundle';
import { OmegaClient } from './omegaClient';
import { createRouter } from './router';

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_CACHE_TTL_MS = 5_000;

/**
 * The omega backend plugin: reads omega's policy bundle with the backend's
 * own credentials and serves what applies to a catalog entity.
 *
 * @public
 */
export const omegaPlugin = createBackendPlugin({
  pluginId: 'omega',
  register(env) {
    env.registerInit({
      deps: {
        config: coreServices.rootConfig,
        logger: coreServices.logger,
        httpAuth: coreServices.httpAuth,
        httpRouter: coreServices.httpRouter,
        permissions: coreServices.permissions,
        permissionsRegistry: coreServices.permissionsRegistry,
        catalog: catalogServiceRef,
      },
      async init({
        config,
        logger,
        httpAuth,
        httpRouter,
        permissions,
        permissionsRegistry,
        catalog,
      }) {
        const omega = config.getConfig('omega');
        const client = new OmegaClient({
          baseUrl: omega.getString('baseUrl'),
          tls: {
            caFile: omega.getOptionalString('tls.caFile'),
            certFile: omega.getOptionalString('tls.certFile'),
            keyFile: omega.getOptionalString('tls.keyFile'),
          },
          timeoutMs: omega.getOptionalNumber('timeoutMs') ?? DEFAULT_TIMEOUT_MS,
        });
        const bundles = new BundleCache(
          client,
          omega.getOptionalNumber('cacheTtlMs') ?? DEFAULT_CACHE_TTL_MS,
        );
        permissionsRegistry.addPermissions([omegaEntityStatusReadPermission]);
        httpRouter.use(
          await createRouter({
            httpAuth,
            permissions,
            catalog,
            logger,
            bundles,
            status: {
              exposePolicyText:
                omega.getOptionalBoolean('exposePolicyText') ?? false,
            },
            allowedOriginLocations: omega.getOptionalStringArray(
              'allowedOriginLocations',
            ),
          }),
        );
      },
    });
  },
});
