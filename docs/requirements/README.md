# Web Requirements

Product policy, business rules, and the decisions behind them. Behavior that code already shows
(routes, schemas, limits, component inventories) is not documented here.

**Structure:** the cross-repo parity contract lives at this folder's root. Domain decisions live in subfolders.

## Cross-Cut Contract

| File                                                                                        | Description                                                                                        |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| [Native Client Strategy](../overview/architecture/native-clients.md#client-parity-contract) | How to read the contract, track gaps and apply the client rules                                    |
| [Client Feature Parity Contract](./client-feature-parity.json)                              | Machine-readable capability status, requirement, UI, test, route/API evidence, and issue ownership |

## Domain Clusters

- [API design decisions](./api/README.md) — enumeration, disclosure, response, and federation decisions
- [Moderation docs](./moderation/README.md) — policy, reports, appeals, and copyright cases
- [User Flow Test Matrix](./user-flows/README.md) — key user flows × persona × Playwright coverage
- [Trust & Safety docs](./trust-safety/README.md) — trust system rationale
- [Users docs](./users/README.md) — settings, privacy, account lifecycle, memberships, and keys
- [Community docs](./community/README.md) — community comment scope
- [Content docs](./content/README.md) — provenance, topic typing, lists, and podcasts
- [Navigation docs](./navigation/README.md) — navigation policy, UI rules, and accessibility
- [SEO docs](./seo/README.md) — indexability and discovery rules
- [Security docs](./security/README.md) — security architecture, CSRF, and the OAuth authorization server
- [Platform docs](./platform/README.md) — API performance, job replayability, experiences, and agent access

## Related

- [Documentation index](../README.md) — repo-wide docs index
- [Web rules](../../web/AGENTS.md) — frontend requirements implementation conventions
- [Backend rules](../../backend/AGENTS.md) — backend requirements implementation conventions
