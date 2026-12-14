import {
  ApiBlueprint,
  createFrontendPlugin,
  fetchApiRef,
} from '@backstage/frontend-plugin-api';
import {
  EntityCardBlueprint,
  EntityContentBlueprint,
} from '@backstage/plugin-catalog-react/alpha';
import { isOmegaEntity } from './isOmegaEntity';
import { OmegaBackendClient, omegaApiRef } from './api';

const omegaApi = ApiBlueprint.make({
  params: defineParams =>
    defineParams({
      api: omegaApiRef,
      deps: { fetchApi: fetchApiRef },
      factory: ({ fetchApi }) => new OmegaBackendClient(fetchApi),
    }),
});

const identityCard = EntityCardBlueprint.make({
  name: 'identity',
  params: {
    filter: isOmegaEntity,
    loader: () =>
      import('./components/OmegaIdentityCard').then(m => (
        <m.OmegaIdentityCard />
      )),
  },
});

const policiesContent = EntityContentBlueprint.make({
  name: 'policies',
  params: {
    path: '/omega',
    title: 'Omega',
    filter: isOmegaEntity,
    loader: () =>
      import('./components/OmegaPoliciesContent').then(m => (
        <m.OmegaPoliciesContent />
      )),
  },
});

/**
 * The omega frontend plugin: an entity card and an entity tab for entities
 * annotated with an omega SPIFFE ID or domain.
 *
 * @public
 */
export const omegaPlugin = createFrontendPlugin({
  pluginId: 'omega',
  info: { packageJson: () => import('../package.json') },
  extensions: [omegaApi, identityCard, policiesContent],
});
