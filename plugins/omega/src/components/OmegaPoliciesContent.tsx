import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Flex,
  Skeleton,
  Text,
} from '@backstage/ui';
import type {
  OmegaApplicablePolicy,
  OmegaEntityStatus,
} from '@dyokto/backstage-plugin-omega-common';
import { describePlacement } from './describe';
import { useOmegaStatus } from './useOmegaStatus';

function PolicyCard({ policy }: { policy: OmegaApplicablePolicy }) {
  return (
    <Card>
      <CardHeader>
        <Flex justify="between" align="center">
          <Text as="h4" variant="title-x-small">
            {policy.id}
          </Text>
          <Text
            variant="body-small"
            color={policy.effect === 'forbid' ? 'danger' : 'success'}
          >
            {policy.effect}
          </Text>
        </Flex>
      </CardHeader>
      <CardBody>
        <Flex direction="column" gap="1">
          <Text variant="body-small" as="div">
            <code>{policy.principal}</code>
          </Text>
          {policy.action && (
            <Text variant="body-small" as="div">
              <code>{policy.action}</code>
            </Text>
          )}
          {policy.resource && (
            <Text variant="body-small" as="div">
              <code>{policy.resource}</code>
            </Text>
          )}
          {policy.conditional && (
            <Text variant="body-small" color="secondary">
              Has when / unless clauses: it applies only to requests that meet
              them.
            </Text>
          )}
          <Text variant="body-x-small" color="secondary">
            {policy.source.kind === 'api'
              ? `Stored policy ${policy.source.id}`
              : `File ${policy.source.id} in --policy-dir`}
          </Text>
          {policy.text && (
            <pre>
              <code>{policy.text}</code>
            </pre>
          )}
        </Flex>
      </CardBody>
    </Card>
  );
}

function PolicyList({ status }: { status: OmegaEntityStatus }) {
  const forbids = status.policies.filter(policy => policy.effect === 'forbid');
  const permits = status.policies.filter(policy => policy.effect === 'permit');
  return (
    <Flex direction="column" gap="4">
      <Text variant="body-medium">{describePlacement(status)}</Text>
      <Text variant="body-small" color="secondary">
        Policies whose principal scope covers{' '}
        {status.spiffeId
          ? 'this SPIFFE ID'
          : `a workload in ${status.annotatedDomain}`}
        . A forbid overrides any permit. The action, resource and conditions
        decide which requests each one affects.
        {!status.spiffeId &&
          ' Policies that name one SPIFFE ID are not shown without the SPIFFE ID annotation.'}
      </Text>
      {status.unclassified.map(entry => (
        <Alert
          key={`${entry.source.kind}:${entry.source.id}`}
          status="warning"
          title={`Could not read ${entry.source.id}; the list may be incomplete.`}
          description={entry.error}
        />
      ))}
      {status.policies.length === 0 && (
        <Text variant="body-medium">
          {status.spiffeId && status.unclassified.length === 0
            ? 'No Cedar policy names this principal, so omega permits nothing for it.'
            : 'No Cedar policy found that names this principal.'}
        </Text>
      )}
      {[...forbids, ...permits].map(policy => (
        <PolicyCard key={policy.id} policy={policy} />
      ))}
    </Flex>
  );
}

/** Entity tab: every Cedar policy whose principal scope covers the entity. */
export function OmegaPoliciesContent() {
  const state = useOmegaStatus();
  if (state.loading) {
    return <Skeleton width="100%" height={240} />;
  }
  if ('error' in state) {
    return (
      <Alert
        status="danger"
        title="Could not read omega"
        description={state.error.message}
      />
    );
  }
  return <PolicyList status={state.status} />;
}
