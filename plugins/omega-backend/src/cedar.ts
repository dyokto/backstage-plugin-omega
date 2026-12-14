import {
  policySetTextToParts,
  policyToJson,
  type ActionConstraint,
  type EntityUidJson,
  type PolicyJson,
  type PrincipalConstraint,
  type PrincipalOrResourceInConstraint,
  type ResourceConstraint,
} from '@cedar-policy/cedar-wasm/nodejs';

/** omega prefixes the name of every stored policy source with this. */
const STORED_POLICY_PREFIX = 'api/';

/** omega's entity type for a SPIFFE principal (internal/server/policy/directory.go). */
const SPIFFE_ENTITY_TYPE = 'Spiffe';

/** One Cedar policy, named the way omega names it in AuthZEN `reasons`. */
export type NamedPolicy = {
  id: string;
  text: string;
  json: PolicyJson;
};

/**
 * Replaces every `//` comment with spaces, keeping the length, so that a
 * commented-out copy of a policy is never mistaken for the policy itself.
 */
function blankComments(text: string): string {
  const chars = text.split('');
  let inString = false;
  let index = 0;
  while (index < chars.length) {
    const char = chars[index];
    if (inString) {
      if (char === '\\') {
        index += 2;
        continue;
      }
      if (char === '"') {
        inString = false;
      }
      index += 1;
      continue;
    }
    if (char === '"') {
      inString = true;
      index += 1;
      continue;
    }
    if (char === '/' && chars[index + 1] === '/') {
      while (index < chars.length && chars[index] !== '\n') {
        chars[index] = ' ';
        index += 1;
      }
      continue;
    }
    index += 1;
  }
  return chars.join('');
}

/**
 * Returns the policies in `parts` in the order they appear in `text`.
 * cedar-wasm returns the parts of a policy set as verbatim slices of the
 * source, but sorted by its internal ids rather than by position; omega's
 * automatic ids (`policy0`, `policy1`, ...) follow the position.
 */
function orderBySourcePosition(text: string, parts: string[]): string[] {
  const source = blankComments(text);
  const searchFrom = new Map<string, number>();
  const positioned = parts.map(part => {
    const needle = blankComments(part);
    const position = source.indexOf(needle, searchFrom.get(needle) ?? 0);
    if (position === -1) {
      throw new Error('cannot locate a policy in its source text');
    }
    searchFrom.set(needle, position + needle.length);
    return { part, position, end: position + needle.length };
  });
  positioned.sort((a, b) => a.position - b.position);
  for (let index = 1; index < positioned.length; index++) {
    if (positioned[index].position < positioned[index - 1].end) {
      throw new Error('policies overlap in their source text');
    }
  }
  return positioned.map(entry => entry.part);
}

function firstError(errors: { message: string }[]): string {
  return errors.length > 0 ? errors[0].message : 'unknown error';
}

/**
 * Splits one omega policy source into Cedar policies and names each one as
 * omega does (internal/server/policy/engine.go `parseSources`): `@id` when
 * present, otherwise `<file stem>::policyN`; a stored policy prefixes every
 * id, `@id` included, with `api/<id>::`.
 *
 * Throws when the text does not parse or holds a template: omega would not
 * load it either, and a policy that cannot be classified must not be hidden.
 */
export function splitPolicySource(
  source: { id: string; kind: 'file' | 'api' },
  text: string,
): NamedPolicy[] {
  const split = policySetTextToParts(text);
  if (split.type === 'failure') {
    throw new Error(`does not parse: ${firstError(split.errors)}`);
  }
  if (split.policy_templates.length > 0) {
    throw new Error('holds a template; omega does not load templates');
  }
  const stem =
    source.kind === 'api'
      ? `${STORED_POLICY_PREFIX}${source.id}`
      : source.id.replace(/\.[^.]*$/, '');
  return orderBySourcePosition(text, split.policies).map((part, index) => {
    const converted = policyToJson(part);
    if (converted.type === 'failure') {
      throw new Error(`does not convert: ${firstError(converted.errors)}`);
    }
    const annotated = converted.json.annotations?.id;
    let id = `${stem}::policy${index}`;
    if (typeof annotated === 'string' && annotated !== '') {
      id = source.kind === 'api' ? `${stem}::${annotated}` : annotated;
    }
    return { id, text: part, json: converted.json };
  });
}

/** Renders an entity as `Type::"id"`, which is also its key in `ancestors`. */
function entityKey(uid: EntityUidJson): string {
  const plain = '__entity' in uid ? uid.__entity : uid;
  return `${plain.type}::${JSON.stringify(plain.id)}`;
}

/**
 * The principal a scope is matched against: an optional SPIFFE ID and the
 * entities it is `in` (its domain chain and its groups), as `Type::"id"` keys.
 */
export type PrincipalSubject = {
  spiffeId?: string;
  ancestors: ReadonlySet<string>;
};

/** Returns the `Type::"id"` key of an entity, as used in `ancestors`. */
export function subjectKey(type: string, id: string): string {
  return `${type}::${JSON.stringify(id)}`;
}

function isSubject(uid: EntityUidJson, subject: PrincipalSubject): boolean {
  if (subject.spiffeId === undefined) {
    return false;
  }
  return entityKey(uid) === subjectKey(SPIFFE_ENTITY_TYPE, subject.spiffeId);
}

function inMatches(
  constraint: PrincipalOrResourceInConstraint,
  subject: PrincipalSubject,
): boolean {
  if (!('entity' in constraint)) {
    return false;
  }
  if (isSubject(constraint.entity, subject)) {
    return true;
  }
  return subject.ancestors.has(entityKey(constraint.entity));
}

/**
 * Whether a principal scope covers the subject, evaluated on the scope alone.
 * A policy that matches here may still not apply to a given request if its
 * `when` / `unless` clauses say so.
 */
export function principalScopeCovers(
  scope: PrincipalConstraint,
  subject: PrincipalSubject,
): boolean {
  if (scope.op === 'All') {
    return true;
  }
  if (scope.op === '==') {
    return 'entity' in scope && isSubject(scope.entity, subject);
  }
  if (scope.op === 'in') {
    return inMatches(scope, subject);
  }
  if (scope.entity_type !== SPIFFE_ENTITY_TYPE) {
    return false;
  }
  return scope.in === undefined || inMatches(scope.in, subject);
}

function renderTarget(
  target: { entity: EntityUidJson } | { slot: string },
): string {
  return 'entity' in target ? entityKey(target.entity) : target.slot;
}

/** Renders a principal or resource scope in Cedar syntax. */
export function renderScope(
  variable: 'principal' | 'resource',
  scope: PrincipalConstraint | ResourceConstraint,
): string {
  if (scope.op === 'All') {
    return variable;
  }
  if (scope.op === '==') {
    return `${variable} == ${renderTarget(scope)}`;
  }
  if (scope.op === 'in') {
    return `${variable} in ${renderTarget(scope)}`;
  }
  const within = scope.in ? ` in ${renderTarget(scope.in)}` : '';
  return `${variable} is ${scope.entity_type}${within}`;
}

/** Renders an action scope in Cedar syntax. */
export function renderActionScope(scope: ActionConstraint): string {
  if (scope.op === 'All') {
    return 'action';
  }
  if (scope.op === '==') {
    return `action == ${renderTarget(scope)}`;
  }
  if ('entity' in scope) {
    return `action in ${entityKey(scope.entity)}`;
  }
  return `action in [${scope.entities.map(entityKey).join(', ')}]`;
}
