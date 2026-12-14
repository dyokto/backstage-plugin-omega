import type { Entity } from '@backstage/catalog-model';
import {
  OMEGA_DOMAIN_ANNOTATION,
  OMEGA_SPIFFE_ID_ANNOTATION,
} from '@dyokto/backstage-plugin-omega-common';

function component(name: string, annotations: Record<string, string>): Entity {
  return {
    apiVersion: 'backstage.io/v1alpha1',
    kind: 'Component',
    metadata: {
      name,
      namespace: 'default',
      annotations: {
        'backstage.io/managed-by-origin-location':
          'url:https://github.com/example/services/catalog-info.yaml',
        ...annotations,
      },
    },
    spec: { type: 'service', owner: 'media-team', lifecycle: 'production' },
  };
}

/** Catalog entities the plugin tests and the end-to-end check read. */
export const testEntities: Entity[] = [
  component('news-web', {
    [OMEGA_SPIFFE_ID_ANNOTATION]: 'spiffe://omega.local/media/news/web',
  }),
  component('media-team-services', { [OMEGA_DOMAIN_ANNOTATION]: 'media' }),
  component('payments-api', {
    [OMEGA_SPIFFE_ID_ANNOTATION]: 'spiffe://omega.local/payments/api',
  }),
  component('unannotated', {}),
];
