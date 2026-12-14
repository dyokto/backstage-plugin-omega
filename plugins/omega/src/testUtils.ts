import type { Entity } from '@backstage/catalog-model';
import type { OmegaEntityStatus } from '@dyokto/backstage-plugin-omega-common';

export const webEntity: Entity = {
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Component',
  metadata: {
    name: 'news-web',
    namespace: 'default',
    annotations: {
      'dyokto.github.io/omega-spiffe-id': 'spiffe://omega.local/media/news/web',
      'dyokto.github.io/omega-domain': 'media',
    },
  },
  spec: { type: 'service', owner: 'media-team', lifecycle: 'production' },
};

export const webStatus: OmegaEntityStatus = {
  spiffeId: 'spiffe://omega.local/media/news/web',
  annotatedDomain: 'media',
  trustDomain: 'omega.local',
  placement: 'in-domain',
  domains: ['media.news', 'media'],
  groups: [{ id: 'media:oncall', expiresAt: '2026-12-31T00:00:00Z' }],
  policies: [
    {
      id: 'media-may-read',
      source: { id: 'media.cedar', kind: 'file' },
      effect: 'permit',
      principal: 'principal in Domain::"media"',
      action: 'action == Action::"read"',
      resource: 'resource',
      conditional: false,
    },
    {
      id: 'api/block-web::policy0',
      source: { id: 'block-web', kind: 'api' },
      effect: 'forbid',
      principal: 'principal == Spiffe::"spiffe://omega.local/media/news/web"',
      action: 'action == Action::"deploy"',
      resource: 'resource',
      conditional: true,
    },
  ],
  unclassified: [],
  revision: 'rev-1',
  readAt: '2026-12-14T00:00:00.000Z',
};
