import type { CompoundEntityRef } from '@backstage/catalog-model';
import { ResponseError } from '@backstage/errors';
import { createApiRef, type FetchApi } from '@backstage/frontend-plugin-api';
import type { OmegaEntityStatus } from '@dyokto/backstage-plugin-omega-common';

/**
 * Reads what omega knows about a catalog entity, through the omega backend
 * plugin. The browser never talks to omega directly.
 *
 * @public
 */
export interface OmegaApi {
  getEntityStatus(entity: CompoundEntityRef): Promise<OmegaEntityStatus>;
}

/** @public */
export const omegaApiRef = createApiRef<OmegaApi>().with({
  id: 'plugin.omega.api',
  pluginId: 'omega',
});

/** The default {@link OmegaApi}: calls the omega backend plugin. */
export class OmegaBackendClient implements OmegaApi {
  constructor(private readonly fetchApi: FetchApi) {}

  async getEntityStatus(entity: CompoundEntityRef): Promise<OmegaEntityStatus> {
    const parts = [entity.kind, entity.namespace, entity.name].map(part =>
      encodeURIComponent(part.toLocaleLowerCase('en-US')),
    );
    const response = await this.fetchApi.fetch(
      `plugin://omega/entities/${parts.join('/')}/status`,
    );
    if (!response.ok) {
      // Show the backend's reason (for example omega's refusal), not only the status.
      const error = await ResponseError.fromResponse(response);
      throw new Error(error.body?.error?.message || error.message, {
        cause: error,
      });
    }
    return (await response.json()) as OmegaEntityStatus;
  }
}
