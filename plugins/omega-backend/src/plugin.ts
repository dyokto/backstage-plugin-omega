import {
  coreServices,
  createBackendPlugin,
} from '@backstage/backend-plugin-api';
import { catalogServiceRef } from '@backstage/plugin-catalog-node';
import { OmegaClient } from './omegaClient';
import { createRouter } from './router';

/** omega's default trust domain (`omega server --trust-domain`). */
const DEFAULT_TRUST_DOMAIN = 'omega.local';
const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * The omega backend plugin: reads omega's control-plane API with the
 * backend's own credentials and serves what applies to a catalog entity.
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
        catalog: catalogServiceRef,
      },
      async init({ config, logger, httpAuth, httpRouter, catalog }) {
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
        httpRouter.use(
          await createRouter({
            httpAuth,
            catalog,
            logger,
            client,
            status: {
              trustDomain:
                omega.getOptionalString('trustDomain') ?? DEFAULT_TRUST_DOMAIN,
              exposePolicyText:
                omega.getOptionalBoolean('exposePolicyText') ?? false,
            },
          }),
        );
      },
    });
  },
});
