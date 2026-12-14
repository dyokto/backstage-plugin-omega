import { createBackend } from '@backstage/backend-defaults';
import { mockServices } from '@backstage/backend-test-utils';
import { catalogServiceMock } from '@backstage/plugin-catalog-node/testUtils';
import { testEntities } from '../src/testUtils/entities';

// A backend with only this plugin, mocked auth and a fixed catalog, for
// trying the plugin against an omega you run yourself:
//
//   yarn start --config dev/app-config.yaml
//   curl http://localhost:7007/api/omega/entities/component/default/news-web/status
const backend = createBackend();
backend.add(mockServices.auth.factory());
backend.add(mockServices.httpAuth.factory());
backend.add(catalogServiceMock.factory({ entities: testEntities }));
backend.add(import('../src'));
backend.start();
