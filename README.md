# backstage-plugin-omega

[![CI](https://github.com/dyokto/backstage-plugin-omega/actions/workflows/ci.yml/badge.svg)](https://github.com/dyokto/backstage-plugin-omega/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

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

The browser asks the backend plugin about an entity by its catalog ref. The backend reads the entity from the catalog with the caller's own credentials, so a person only sees omega data for entities the catalog shows them, and takes the SPIFFE ID from the entity's annotations, never from the request. It then reads omega's control-plane API (`GET /v1/domains`, `GET /v1/domains/{name}/groups`, `GET /v1/policies`, `GET /v1/policies/{id}`) with a client certificate configured on the server. omega credentials never reach the browser.

A policy is listed when its principal scope covers the subject: `principal`, `principal == Spiffe::"<the ID>"`, `principal in` the ID, one of its domains or one of its groups, or `principal is Spiffe` (optionally `in` one of those). The backend parses each policy with [cedar-wasm](https://www.npmjs.com/package/@cedar-policy/cedar-wasm) and names it the way omega names it in AuthZEN `reasons` (`@id`, `<file stem>::policyN`, or `api/<id>::...` for a stored policy). A policy source that does not parse is listed as unclassified, with a warning that the list may be incomplete, rather than dropped.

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
  trustDomain: omega.example.com # omega server --trust-domain; default omega.local
  tls:
    caFile: /var/run/omega/ca.pem
    certFile: /var/run/omega/svid.pem # read on every request, so a rotated SVID is picked up
    keyFile: /var/run/omega/svid.key
  exposePolicyText: false # default; true sends each applicable policy's Cedar text to the browser
```

Under `--require-auth`, omega shows policy text only to a `--domain-root-admin` or a `--decision-recorder` ([omega docs/policies.md](https://github.com/dyokto/omega/blob/main/docs/policies.md)), so the backend's SPIFFE ID must be one of them. A decision recorder is the smaller grant: it cannot change domains, groups or policies, but it can read the policy bundle and record decisions through `POST /v1/audit/decisions`. Without `--require-auth` every read is open and no certificate is needed.

Anyone who can see an annotated entity in Backstage sees its domain, its groups and which policies name it. Under `--require-auth`, omega itself shows group members and the policy list only to authenticated callers. Leave `exposePolicyText` off unless every Backstage user may read the policy text.

## What it does not do

- It does not evaluate requests. A listed policy may still not apply to a given request because of its action, resource or `when` / `unless` clauses; the tab says which policies have conditions.
- Parents declared in omega's static `entities.json` are not read, so a policy that reaches the workload only through them is not listed.
- It reads and writes nothing else in omega: no audit log, no SVID issuance state, no editing.
- No legacy frontend system export, no permission framework integration, no caching. One card view costs one request per domain and one per policy source; the backend reads at most 1000 of each.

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

`scripts/e2e.sh` (needs Go, git, openssl and curl as well) builds omega v0.17.0, starts it with mTLS and `--require-auth`, creates domains, a group and a stored policy as a root admin, and runs [`plugins/omega-backend/src/e2e.test.ts`](plugins/omega-backend/src/e2e.test.ts). That test starts a Backstage backend with `startTestBackend` whose omega identity is a decision recorder, checks the placement and groups, checks that every policy omega's own AuthZEN evaluation names as a reason is in the plugin's list, and checks that a backend identity omega refuses gets a clear error. CI runs it on every pull request.

`yarn start` in `plugins/omega-backend` starts a backend with only this plugin and a fixed catalog (see `dev/`).

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## License

Apache-2.0. See [LICENSE](LICENSE).
