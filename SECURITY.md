# Security policy

backstage-plugin-omega follows the [Dyokto security policy](https://github.com/dyokto/.github/blob/main/SECURITY.md).

Report a vulnerability through [GitHub private vulnerability reporting](https://github.com/dyokto/backstage-plugin-omega/security/advisories/new). Do not open a public issue or pull request.

In scope here: anything that shows omega data for an entity the caller cannot see in the catalog, sends omega credentials or, with `exposePolicyText` off, policy text to the browser, or lets a request choose the SPIFFE ID or omega path the backend reads.
