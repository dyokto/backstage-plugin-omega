import {
  createExtensionTester,
  renderInTestApp,
} from '@backstage/frontend-test-utils';
import { EntityProvider } from '@backstage/plugin-catalog-react';
import { screen } from '@testing-library/react';
import { omegaApiRef } from './api';
import { omegaPlugin } from './plugin';
import { webEntity, webStatus } from './testUtils';

describe('omegaPlugin', () => {
  it('provides the API, the identity card and the Omega tab', () => {
    const ids = [
      'api:omega',
      'entity-card:omega/identity',
      'entity-content:omega/policies',
    ];
    for (const id of ids) {
      expect(omegaPlugin.getExtension(id as never)).toBeDefined();
    }
  });

  it('renders the identity card extension', async () => {
    const card = omegaPlugin.getExtension('entity-card:omega/identity');
    const tester = createExtensionTester(card, {
      apis: [[omegaApiRef, { getEntityStatus: async () => webStatus }]],
    });
    renderInTestApp(
      <EntityProvider entity={webEntity}>
        {tester.reactElement()}
      </EntityProvider>,
      {
        apis: [[omegaApiRef, { getEntityStatus: async () => webStatus }]],
      },
    );
    expect(await screen.findByText('1 permit, 1 forbid')).toBeInTheDocument();
  });
});
