# Contributing

This repository follows the [Dyokto contributing guide](https://github.com/dyokto/.github/blob/main/CONTRIBUTING.md), [STYLE.md](https://github.com/dyokto/.github/blob/main/STYLE.md) and [AI policy](https://github.com/dyokto/.github/blob/main/AI_POLICY.md). This file adds the commands for this repository.

## Sign-off

Every commit needs a [Developer Certificate of Origin](https://developercertificate.org/) sign-off. `git commit -s` adds it. CI rejects pull requests with unsigned commits.

## Checks

CI runs these. Run them before opening a pull request:

```sh
yarn install --immutable
yarn tsc
yarn lint
yarn prettier:check
yarn test
yarn build
scripts/e2e.sh
npx markdownlint-cli2 "**/*.md"
actionlint
```

`scripts/e2e.sh` needs Go, git, openssl and curl, and builds omega from source the first time.

## Tests

- Behaviour changes come with tests, including the case that must not be shown or must be refused.
- A change to how policies are matched or named comes with a case in `plugins/omega-backend/src/cedar.test.ts`, and, where omega's own evaluation can confirm it, in `e2e.test.ts`.

## Dependencies

A new dependency needs one sentence in the pull request saying what it replaces and why the platform or an existing dependency is not enough.
