# Typed Env-Var Contract

`@ts-shared/env-contract` is the typed metadata source of truth for environment variables that
need shared static-analysis, local setup, or deployment policy checks.

Vouchington owns the variable table at [`ts-shared/env-contract/`](../../../ts-shared/env-contract/).
Generic grouping, lookup, normalization, and manifest projection come from
`@vouchington/utils/env-contract`, which remains safe for Vouchington tooling to import without
pulling backend, web, Lambda, or Cloudflare Worker runtime packages into static analysis.

When a change affects deployment configuration, hand the affected names, sensitivity, and surfaces
to the separate `vouchington-infra` repository; that handoff is manual, not an import or automated
cross-repository validation.
