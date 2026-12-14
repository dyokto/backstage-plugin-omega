import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Flex,
  Skeleton,
  Text,
} from '@backstage/ui';
import type { OmegaEntityStatus } from '@dyokto/backstage-plugin-omega-common';
import { describePlacement, domainMismatch } from './describe';
import { useOmegaStatus } from './useOmegaStatus';

function Field(props: { label: string; children: React.ReactNode }) {
  return (
    <Flex direction="column" gap="1">
      <Text variant="body-small" color="secondary">
        {props.label}
      </Text>
      <Text variant="body-medium">{props.children}</Text>
    </Flex>
  );
}

function Summary({ status }: { status: OmegaEntityStatus }) {
  const permits = status.policies.filter(
    policy => policy.effect === 'permit',
  ).length;
  const forbids = status.policies.length - permits;
  const mismatch = domainMismatch(status);
  const placed = status.placement === 'in-domain';
  return (
    <Flex direction="column" gap="3">
      <Alert
        status={placed ? 'success' : 'warning'}
        title={describePlacement(status)}
      />
      {mismatch && <Alert status="warning" title={mismatch} />}
      {status.spiffeId && <Field label="SPIFFE ID">{status.spiffeId}</Field>}
      <Field label="Domain">
        {status.domains.length > 0 ? status.domains.join(' → ') : 'none'}
      </Field>
      {status.spiffeId && (
        <Field label="Groups">
          {status.groups.length > 0
            ? status.groups
                .map(group =>
                  group.expiresAt
                    ? `${group.id} (until ${group.expiresAt})`
                    : group.id,
                )
                .join(', ')
            : 'none'}
        </Field>
      )}
      <Field label="Cedar policies that name this principal">
        {`${permits} permit, ${forbids} forbid`}
      </Field>
      {status.unclassified.length > 0 && (
        <Alert
          status="warning"
          title={`${status.unclassified.length} policy source(s) could not be read; the list may be incomplete.`}
          description={status.unclassified
            .map(entry => `${entry.source.id}: ${entry.error}`)
            .join('; ')}
        />
      )}
      <Text variant="body-x-small" color="secondary">
        Read from omega at {status.readAt}
      </Text>
    </Flex>
  );
}

/** Entity card: where omega places the workload and how many policies name it. */
export function OmegaIdentityCard() {
  const state = useOmegaStatus();
  let body: React.ReactNode;
  if (state.loading) {
    body = <Skeleton width="100%" height={120} />;
  } else if ('error' in state) {
    body = (
      <Alert
        status="danger"
        title="Could not read omega"
        description={state.error.message}
      />
    );
  } else {
    body = <Summary status={state.status} />;
  }
  return (
    <Card>
      <CardHeader>
        <Text as="h3" variant="title-x-small">
          omega identity
        </Text>
      </CardHeader>
      <CardBody>{body}</CardBody>
    </Card>
  );
}
