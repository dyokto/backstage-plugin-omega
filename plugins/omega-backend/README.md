# @dyokto/backstage-plugin-omega-backend

Backend plugin for the Backstage new backend system. It serves `GET /api/omega/entities/:kind/:namespace/:name/status`, reading the entity from the catalog with the caller's credentials and omega's control-plane API with the backend's own TLS client certificate.

See the [repository README](../../README.md) for configuration, the omega identity it needs, and limits.
