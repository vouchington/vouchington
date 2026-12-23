# Architecture

System design, pipelines, and application-layer patterns for Vouchington.

## Documents

| File                                                                                    | Description                                                                                       |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| [Auth Overview](./auth-overview.md)                                                     | Authentication architecture and session flows                                                     |
| [Error Handling](./error-handling.md)                                                   | Error response contract, code registry, propagation chain, security policy                        |
| [Caching Strategy](./caching-strategy.md)                                               | 3-tier caching architecture (CloudFront, CF Worker, Valkey)                                       |
| [Rate Limiting](./rate-limiting.md)                                                     | 4-layer rate limiting: edge IP, per-endpoint, user-aware trust tier, and per-route limits         |
| [CAPTCHA & Bot Protection](./captcha.md)                                                | Turnstile (hard gate) + reCAPTCHA Enterprise (invisible score) matrix                             |
| [Analytics Pipeline](./analytics-pipeline.md)                                           | Local JSONL events and Athena analytics                                                           |
| [Content Rendering](./content-rendering.md)                                             | Post rendering rules, image proxying, mention parsing                                             |
| [HTML & Markdown Rendering Passes](./html-markdown-rendering-passes.md)                 | Multi-pass rendering pipeline for safe HTML and Markdown output                                   |
| [AI Platform](./ai-platform.md)                                                         | Shared classifier identity, execution, failure rules, provider boundaries and measurement         |
| [AI Agents](./ai-agents.md)                                                             | Content moderation, semantic embeddings and focused agent pipeline references                     |
| [Gemini Embeddings](./gemini-embeddings.md)                                             | Vertex AI online embeddings and asynchronous batch processing                                     |
| [Event Ingress Routing](./event-ingress.md)                                             | Canonical routing rule for inbound AWS events and webhooks: in-VPC Lambda vs. public endpoint     |
| [Crawling](./crawling.md)                                                               | HTML/RSS crawl pipeline, rate limiting, scheduling, blacklist, robots.txt                         |
| [Search](./search.md)                                                                   | Hybrid full-text + vector search, filters, sort modes, pagination                                 |
| [Cursor Pagination](./pagination.md)                                                    | Cross-surface contract for database-backed list queries, APIs, and clients                        |
| [Notifications](./notifications.md)                                                     | Subscription rules, manual sends, browser push delivery                                           |
| [Sitemaps](./sitemaps.md)                                                               | XML sitemap generation, S3 upload, eligibility rules                                              |
| [Feeds](./feeds.md)                                                                     | Personalized post and RSS item feed queries                                                       |
| [Dynamic Config](./dynamic-config.md)                                                   | Admin-managed Valkey DynamicConfig namespaces, authorization hooks, and audit history             |
| [API Egress Proxy](./api-egress-proxy.md)                                               | Explicit provider-scoped HTTP CONNECT routing for IPv4-only APIs                                  |
| [Feature Flags](./feature-flags.md)                                                     | Runtime feature toggles via Valkey DynamicConfig                                                  |
| [Conversations](./conversations.md)                                                     | Native transcript storage and synchronization                                                     |
| [Fediverse Federation](./fediverse-federation.md)                                       | WebFinger, NodeInfo, ActivityPub actor and inbox, remote follows, Bluesky link                    |
| [Bluesky Disconnect](./bluesky-disconnect.md)                                           | Hide-then-clean disconnect with durable intent and restartable cleanup                            |
| [Monetary Values](./monetary-values.md)                                                 | Currency-aware integer money contract and canonical digit-string totals                           |
| [Entity Relations](./entity-relations.md)                                               | Follow, mute, block, and subscription relationships                                               |
| [Bookmarks](./bookmarks.md)                                                             | User bookmark system with bloom filter optimization                                               |
| [Post Lifecycle](./post-lifecycle.md)                                                   | Post creation, async fan-out, moderation, and sitemap updates                                     |
| [TypeScript Standards](./typescript-standards.md)                                       | Type-level and code-style conventions                                                             |
| [Explicit Resource Management](./reference-typescript-standards-resource-management.md) | Lexical ownership criteria and async-disposal exclusions                                          |
| [Google Tag Manager](./gtm.md)                                                          | Server-side GTM proxy architecture, setup, and custom events                                      |
| [Graceful Shutdown](./graceful-shutdown.md)                                             | Backend process shutdown sequence, signal handling, and drain order                               |
| [Partitioning Strategy](./partitioning-strategy.md)                                     | When and how to partition PostgreSQL tables                                                       |
| [Partition Pruning Hints](./partition-pruning-hints.md)                                 | UUIDv7 temporal ordering constraints for PostgreSQL RANGE partitions                              |
| [.NET Deep Linking][client-dotnet-deep-linking]                                         | MAUI protocol activation, shell routing, and native login-link handling                           |
| [Anonymous HTML Edge Caching CSP](./anon-html-edge-caching-csp.md)                      | Why anonymous SSR HTML can be edge-cached despite per-request CSP nonces                          |
| [Email Templates](./email-templates/README.md)                                          | React Email template rules: marketing footer, build-time rendering, shared layout                 |
| [MCP Tools](./mcp/README.md)                                                            | LLM tool registry: internal and MCP surfaces, type definitions, and tool implementation reference |
| [Native Clients](./native-clients.md)                                                   | Platform ownership table and framework rationale (Swift: macOS/iOS/Android; MAUI: Windows)        |

[client-dotnet-deep-linking]: https://github.com/vouchington/vouchington-clients/blob/main/docs/overview/architecture/dotnet-deep-linking.md

## Sync Rule

When architecture decisions change, update the relevant doc here and cross-link from
`docs/requirements/`, `backend/services/`, or the relevant workspace `AGENTS.md`.

## Subsystem indexes

- [Request client info](request-client-info.md) · [Structured decisions](structured-decisions.md) · [Design system](web/DESIGN-SYSTEM.md) · [Stripe variant checklist](../../checklists/reference-financial-stripe-variant.md)

- [AI agent architecture](ai-agents/README.md) · [Services](services/README.md) · [Queues](queues/README.md)
- [Backend](backend/README.md) · [Web](web/README.md) · [Shared TypeScript](typescript-shared/README.md)

## Reference index

- [App Attest](app-attestation.md)
- [AI Agents reference](reference-ai-agents-content-moderation-pipeline.md)
- [Native Conversation Sync](reference-ai-agents-native-conversations.md)
- [App Attest reference](reference-app-attestation-session-duration-the-dc-claim.md)
- [App Attest reference](reference-app-attestation-two-ceremonies.md)
- [Authentication Overview reference](reference-auth-overview-login-flows.md)
- [Authentication Overview reference](reference-auth-overview-multi-factor-authentication.md)
- [Authentication Overview reference](reference-auth-overview-security-recommendations.md)
- [Authentication Overview reference](reference-auth-overview-stateless-session-architecture.md)
- [Authentication Overview reference](reference-auth-overview-valkey-state.md)
- [Authentication Overview reference](reference-auth-overview-web-client-auth-boundary.md)
- [Caching Strategy reference](reference-caching-strategy-architecture-overview.md)
- [Caching Strategy reference](reference-caching-strategy-cache-tiers.md)
- [Caching Strategy reference](reference-caching-strategy-client-side-personalization.md)
- [Crawling Architecture reference](reference-crawling-components.md)
- [Crawling Architecture reference](reference-crawling-error-handling.md)
- [Why Vouchington keeps Feedsmith](rss-parser-evaluation.md)
- [Crawling Architecture reference](reference-crawling-referral-link-crawling.md)
- [Fediverse Federation reference](reference-fediverse-federation-protocol-reality.md)
- [Native Client Strategy reference](reference-native-clients-spending-category-management.md)
- [Origin and Browser `Vary` Boundaries](reference-origin-and-browser-vary-boundaries.md)
- [Post / Comment Creation Pipeline reference](reference-post-lifecycle-comment-specific-behavior.md)
- [Post / Comment Creation Pipeline reference](reference-post-lifecycle-community-moderation-pipeline.md)
- [Post / Comment Creation Pipeline reference](reference-post-lifecycle-post-creation-pipeline.md)
- [Post / Comment Creation Pipeline reference](reference-post-lifecycle-table-of-contents.md)
- [Rate Limiting reference](reference-rate-limiting-layer-3-user-aware-trust-tier-backend.md)
- [Rate Limiting reference](reference-rate-limiting-layer-4-per-route-rate-limiting-backend.md)
- [Rate Limiting reference](reference-rate-limiting-mcp-tool-calls-and-rest-route-limits.md)
- [Rate Limiting reference](reference-rate-limiting-rest-usage-quota.md)
- [Tier 3: Backend Valkey Cache](reference-tier-3-backend-valkey-cache.md)
- [TypeScript Standards reference](reference-typescript-standards-encoding-invariants-structurally.md)
- [TypeScript Standards reference](reference-typescript-standards-third-party-type-declarations.md)
