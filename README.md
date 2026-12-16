# backstage-plugin-omega

[![CI](https://github.com/dyokto/backstage-plugin-omega/actions/workflows/ci.yml/badge.svg)](https://github.com/dyokto/backstage-plugin-omega/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

> [!NOTE]
> Archived on 2026-12-17. Nobody was using it, and the work goes to [dyokto/visado](https://github.com/dyokto/visado) and [dyokto/demo](https://github.com/dyokto/demo) for now. The code still works against the omega version it was tested with. Open an issue on [dyokto/omega](https://github.com/dyokto/omega) if you need it back.

Backstage plugins for [omega](https://github.com/dyokto/omega). For a catalog entity annotated with an omega SPIFFE ID or domain, they show where omega places the workload (its domain and the domains above it, and the groups it belongs to now) and the Cedar policies whose principal scope covers it.

Status: **pre-alpha** (0.1.0, not published to npm). Tested against omega v0.17.0 and Backstage 1.57.

| Package                                                           | Role                                                                                |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [`@dyokto/backstage-plugin-omega`](plugins/omega)                 | Frontend plugin (new frontend system): an entity card and an **Omega** entity tab   |
| [`@dyokto/backstage-plugin-omega-backend`](plugins/omega-backend) | Backend plugin (new backend system): reads omega with the backend's own credentials |
| [`@dyokto/backstage-plugin-omega-common`](plugins/omega-common)   | Annotation names and the response types the two share                               |

## How it works

```text
browser --(Backstage auth)--> omega backend plugin --(mTLS, its own SVID)--> omega
                                   |
                                   +-- catalog (read with the caller's credentials)
```

The browser asks the backend plugin about an entity by its catalog ref. The backend reads the entity from the catalog with the caller's own credentials, checks the `omega.entity.status.read` permission for that entity, and takes the SPIFFE ID or domain from the entity's annotations, never from the request. It then reads omega's policy bundle (`GET /v1/policy/bundle`) with a client certificate configured on the server: the same policy sources, static `entities.json` and domain and group directory that omega's node agents decide from. omega credentials never reach the browser.

The bundle is read once and shared by every request for `cacheTtlMs` (5 s by default); after that the next request revalidates it with `If-None-Match`, so an unchanged bundle costs a `304`. Concurrent requests share one read, and each read has one deadline (`timeoutMs`, 10 s by default).

A policy is listed when its principal scope covers the subject: `principal`, `principal == Spiffe::"<the ID>"`, `principal in` the ID or anything it is transitively in (its domain and the domains above it, its groups, and parents from `entities.json`), or `principal is Spiffe` (optionally `in` one of those). The backend parses each policy with [cedar-wasm](https://www.npmjs.com/package/@cedar-policy/cedar-wasm) and names it the way omega names it in AuthZEN `reasons` (`@id`, `<file stem>::policyN`, or `api/<id>::...` for a stored policy). A policy source that does not parse is listed as unclassified, with a warning that the list may be incomplete, rather than dropped.

## Annotations

```yaml
metadata:
  annotations:
    dyokto.github.io/omega-spiffe-id: spiffe://omega.example.com/media/news/web
    dyokto.github.io/omega-domain: media # optional
```

With only `omega-domain`, the card shows that domain and the policies that cover any workload in it; policies that name a single SPIFFE ID are not shown. With both, the card warns when omega places the SPIFFE ID outside the annotated domain.

## Install

The packages are not on npm yet. To try them, add this repository's `plugins/*` to your Backstage workspace, then:

```ts
// packages/backend/src/index.ts
backend.add(import('@dyokto/backstage-plugin-omega-backend'));
```

```ts
// packages/app/src/App.tsx (new frontend system)
import omegaPlugin from '@dyokto/backstage-plugin-omega';

export default createApp({ features: [omegaPlugin] });
```

The card (`entity-card:omega/identity`) and the tab (`entity-content:omega/policies`, path `/omega`) appear on entities that carry one of the annotations.

```yaml
# app-config.yaml
omega:
  baseUrl: https://omega.example.com:8080
  tls:
    caFile: /var/run/omega/ca.pem
    certFile: /var/run/omega/svid.pem # read on every request, so a rotated SVID is picked up
    keyFile: /var/run/omega/svid.key
  exposePolicyText: false # default
  allowedOriginLocations: # optional
    - url:https://github.com/my-org/
```

omega serves the bundle only under `--require-auth`, and only to a SPIFFE ID listed with `--decision-recorder`, so the backend's certificate must carry one ([omega docs/local-pdp.md](https://github.com/dyokto/omega/blob/main/docs/local-pdp.md)). A decision recorder cannot change domains, groups or policies, but it can record decisions in omega's audit log through `POST /v1/audit/decisions`; treat the backend's key as you would a node agent's.

### Who sees what

The backend reads omega with more access than most Backstage users have, so it limits what it passes on:

- **Permission.** Every request is checked against `omega.entity.status.read` (resource type `catalog-entity`, exported as `omegaEntityStatusReadPermission` from `@dyokto/backstage-plugin-omega-common`) with the caller's credentials. With Backstage's permission framework enabled, a policy can allow it for, say, the entity's owners only. Without a permission policy, everyone who can read the entity is allowed.
- **Origin allowlist.** The annotations are only as trustworthy as whoever can write `catalog-info.yaml`. Anyone who can register a location could otherwise annotate an entity with someone else's SPIFFE ID and read its groups and policies. `allowedOriginLocations` honours the annotations only on entities whose `backstage.io/managed-by-origin-location` starts with one of the listed prefixes; other entities get `403`.
- **Policy detail.** By default the browser gets each applicable policy's id, source, effect, principal scope and whether it has conditions. `exposePolicyText: true` adds the action and resource scopes, the Cedar text and the parser's messages for unparsable sources; omega itself shows those only to root admins and decision recorders, so turn it on only when every permitted reader may see them.
- **Errors.** When omega cannot be read, the browser gets `could not read omega` (or `omega refused the backend's identity` for a `401` / `403`) and a log id; paths, hosts and omega's error text go to the backend log under that id.

## What it does not do

- It does not evaluate requests. A listed policy may still not apply to a given request because of its action, resource or `when` / `unless` clauses; the tab says which policies have conditions.
- It reads and writes nothing else in omega: no audit log, no SVID issuance state, no editing.
- It does not verify the bundle signature (`--policy-bundle-signing-key`); it relies on the mTLS connection to omega.
- No legacy frontend system export.

## Development

Needs Node.js 24 and the Yarn release committed in `.yarn/releases`.

```sh
yarn install
yarn tsc
yarn lint
yarn prettier:check
yarn test
yarn build
```

`scripts/e2e.sh` (needs Go, git, openssl and curl as well) builds omega v0.17.0, starts it with mTLS and `--require-auth`, creates domains, a group and a stored policy as a root admin, and runs [`plugins/omega-backend/src/e2e.test.ts`](plugins/omega-backend/src/e2e.test.ts). That test starts a Backstage backend with `startTestBackend` whose omega identity is a decision recorder, checks the placement and groups, checks that every policy omega's own AuthZEN evaluation names as a reason is in the plugin's list (one of them reaches the workload only through `entities.json`), and checks that a backend identity omega refuses gets a clear error. CI runs it on every pull request.

`yarn start --config dev/app-config.yaml` in `plugins/omega-backend` starts a backend with only this plugin and a fixed catalog, pointed at an omega started the way `scripts/e2e.sh` starts it.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## License

Apache-2.0. See [LICENSE](LICENSE).
