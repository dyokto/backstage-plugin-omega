import { getCompoundEntityRef } from '@backstage/catalog-model';
import { useApi } from '@backstage/frontend-plugin-api';
import { useEntity } from '@backstage/plugin-catalog-react';
import type { OmegaEntityStatus } from '@dyokto/backstage-plugin-omega-common';
import { useEffect, useState } from 'react';
import { omegaApiRef } from '../api';

export type OmegaStatusState =
  | { loading: true }
  | { loading: false; error: Error }
  | { loading: false; status: OmegaEntityStatus };

/** Loads the omega status of the entity on the current entity page. */
export function useOmegaStatus(): OmegaStatusState {
  const { entity } = useEntity();
  const api = useApi(omegaApiRef);
  const ref = getCompoundEntityRef(entity);
  const [state, setState] = useState<OmegaStatusState>({ loading: true });

  useEffect(() => {
    let current = true;
    setState({ loading: true });
    api.getEntityStatus(ref).then(
      status => current && setState({ loading: false, status }),
      error => current && setState({ loading: false, error }),
    );
    return () => {
      current = false;
    };
    // The ref is rebuilt on every render; its parts are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, ref.kind, ref.namespace, ref.name]);

  return state;
}
