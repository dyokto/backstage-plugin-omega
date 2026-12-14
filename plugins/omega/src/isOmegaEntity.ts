import type { Entity } from '@backstage/catalog-model';
import {
  OMEGA_DOMAIN_ANNOTATION,
  OMEGA_SPIFFE_ID_ANNOTATION,
} from '@dyokto/backstage-plugin-omega-common';

/**
 * Whether the entity carries an omega SPIFFE ID or domain annotation.
 *
 * @public
 */
export function isOmegaEntity(entity: Entity): boolean {
  const annotations = entity.metadata.annotations ?? {};
  return Boolean(
    annotations[OMEGA_SPIFFE_ID_ANNOTATION]?.trim() ||
      annotations[OMEGA_DOMAIN_ANNOTATION]?.trim(),
  );
}
