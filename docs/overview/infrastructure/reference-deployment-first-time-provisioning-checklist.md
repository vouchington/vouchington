# Deployment reference

[Back to Deployment](deployment.md)

## First-Time Provisioning Checklist

The step-by-step operator checklist (`opentofu/HUMAN_CHECKLIST.md`) and the Operator Secrets
Checklist (`opentofu/OPERATOR-SECRETS-CHECKLIST.md`) live in the private `vouchington-infra`
repository.

## Environment Variables

See [environment-variables.md](environment-variables.md) for the complete inventory and
[local-env-vars.md](../../development/local-env-vars.md) for the minimal local development matrix.

## Deploy decoupling & independent safety

Each independent deployable — backend api+workers (one unit), image-resize Lambda, Cloudflare
Worker, and web — validates and dispatches on its own schedule. The private infrastructure
repository owns builds, publication, deployment orchestration, and OpenTofu. The **only** sanctioned application
coupling is api↔workers: they share DB schema and application code, so they deploy as one unit.

`SITEMAPS_ORIGIN`, `BACKEND_ORIGIN`, `WEB_ORIGIN`, and `SITE_ORIGIN` are private-infrastructure-owned
Worker deployment values. Vouchington contains only identifier-free local defaults.

Preserve external protocol compatibility and security key rotation where those have independent
consumers; application schema follows [One current contract](../../../AGENTS.md).

The repo's concrete precedent is HMAC key rotation for signed sideload image URLs
(`ts-shared/url-signing/`, `VOUCHA_SIDELOAD_SIGNING_KEYS`): keys are a comma-separated list, newest
first. `signPath` signs new URLs with only the first (newest) key, but `verifyPathSignature` accepts
a signature produced by **any** key in the list. Rotating a key is expand (add the new key to the
front, keep the old key verifying) then contract (remove the old key once nothing still needs it) —
with no requirement that every service instance pick up the new key list at the same instant.

A **future change to the signing scheme itself** (as opposed to a key rotation) must account for
already-issued signed URLs and independent current consumers. That protocol lifetime, rather than
historical application schema deployment, determines whether dual verification is required.

A second precedent is the Cloudflare Worker's RSS discovery `Link` header
(`cloudflare-worker/src/discovery.mts`): it does not enumerate `VALID_RSS_POST_TYPES` and advertise
every catalog value. It only echoes a `post_type` back into the discovery link when the incoming
request itself already carries a single, catalog-valid `post_types` query param. A worker-first
deploy that adds a new value to `@ts-shared/feed-capabilities` therefore cannot cause the worker to
advertise that value on its own — nothing emits it until some upstream caller (the web app) starts
sending requests that carry it, which is itself gated on that caller's own deploy. The coupling to
watch for a new post type is web-backend deploying the same commit out of order, not worker-backend;
deploy backend acceptance of the new value at or before the web starts requesting it.
