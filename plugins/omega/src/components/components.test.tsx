import { EntityProvider } from '@backstage/plugin-catalog-react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { screen } from '@testing-library/react';
import { omegaApiRef, type OmegaApi } from '../api';
import { webEntity, webStatus } from '../testUtils';
import { OmegaIdentityCard } from './OmegaIdentityCard';
import { OmegaPoliciesContent } from './OmegaPoliciesContent';

function render(element: JSX.Element, api: OmegaApi) {
  return renderInTestApp(
    <EntityProvider entity={webEntity}>{element}</EntityProvider>,
    {
      apis: [[omegaApiRef, api]],
    },
  );
}

describe('OmegaIdentityCard', () => {
  it('shows the placement, groups and policy counts', async () => {
    const api = { getEntityStatus: jest.fn(async () => webStatus) };
    render(<OmegaIdentityCard />, api);
    expect(
      await screen.findByText(
        'omega places this SPIFFE ID in the domain media.news.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('media.news → media')).toBeInTheDocument();
    expect(
      screen.getByText('media:oncall (until 2026-12-31T00:00:00Z)'),
    ).toBeInTheDocument();
    expect(screen.getByText('1 permit, 1 forbid')).toBeInTheDocument();
    expect(api.getEntityStatus).toHaveBeenCalledWith({
      kind: 'Component',
      namespace: 'default',
      name: 'news-web',
    });
  });

  it('warns when the list may be incomplete', async () => {
    const api = {
      getEntityStatus: jest.fn(async () => ({
        ...webStatus,
        unclassified: [
          {
            source: { id: 'bad.cedar', kind: 'file' as const },
            error: 'does not parse',
          },
        ],
      })),
    };
    render(<OmegaIdentityCard />, api);
    expect(
      await screen.findByText(/1 policy source\(s\) could not be read/),
    ).toBeInTheDocument();
  });

  it('shows the error when omega cannot be read', async () => {
    const api = {
      getEntityStatus: jest.fn(async () =>
        Promise.reject(new Error('omega is down')),
      ),
    };
    render(<OmegaIdentityCard />, api);
    expect(await screen.findByText('Could not read omega')).toBeInTheDocument();
    expect(screen.getByText('omega is down')).toBeInTheDocument();
  });
});

describe('OmegaPoliciesContent', () => {
  it('lists forbids before permits with their scopes', async () => {
    const api = { getEntityStatus: jest.fn(async () => webStatus) };
    render(<OmegaPoliciesContent />, api);
    const ids = await screen.findAllByRole('heading', { level: 4 });
    expect(ids.map(heading => heading.textContent)).toEqual([
      'api/block-web::policy0',
      'media-may-read',
    ]);
    expect(
      screen.getByText('principal in Domain::"media"'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Has when \/ unless clauses/)).toBeInTheDocument();
    expect(screen.queryByText(/forbid \(principal/)).not.toBeInTheDocument();
  });

  it('says omega permits nothing only for a SPIFFE ID with a complete list', async () => {
    const api = {
      getEntityStatus: jest.fn(async () => ({ ...webStatus, policies: [] })),
    };
    render(<OmegaPoliciesContent />, api);
    expect(
      await screen.findByText(/omega permits nothing for it/),
    ).toBeInTheDocument();
  });

  it('makes no claim when the list may be incomplete or no SPIFFE ID is annotated', async () => {
    const incomplete = {
      getEntityStatus: jest.fn(async () => ({
        ...webStatus,
        policies: [],
        unclassified: [
          {
            source: { id: 'bad.cedar', kind: 'file' as const },
            error: 'does not parse',
          },
        ],
      })),
    };
    render(<OmegaPoliciesContent />, incomplete);
    expect(
      await screen.findByText(
        'No Cedar policy found that names this principal.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/permits nothing/)).not.toBeInTheDocument();
  });

  it('shows only the principal scope when the backend holds the rest back', async () => {
    const { action, resource, ...rest } = webStatus.policies[0];
    const api = {
      getEntityStatus: jest.fn(async () => ({
        ...webStatus,
        policies: [rest],
      })),
    };
    render(<OmegaPoliciesContent />, api);
    expect(
      await screen.findByText('principal in Domain::"media"'),
    ).toBeInTheDocument();
    expect(screen.queryByText(action!)).not.toBeInTheDocument();
    expect(resource).toBe('resource');
  });

  it('shows the policy text when the backend sends it', async () => {
    const text =
      'forbid (principal == Spiffe::"spiffe://omega.local/media/news/web", action, resource);';
    const api = {
      getEntityStatus: jest.fn(async () => ({
        ...webStatus,
        policies: [{ ...webStatus.policies[1], text }],
      })),
    };
    render(<OmegaPoliciesContent />, api);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});
