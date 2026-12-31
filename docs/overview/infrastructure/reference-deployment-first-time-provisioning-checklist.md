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

The web app advertises a topic's RSS feed (`web/lib/seo/posts-rss-url.ts`) with a `post_type` only
when the page's own `post_types` query holds a single valid value. A new post type still needs the
backend to accept it no later than the web app starts requesting it.
