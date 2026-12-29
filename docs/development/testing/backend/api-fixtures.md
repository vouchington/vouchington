# API Fixtures

`api-fixtures/v1` is the shared fixture corpus that backend, web, Swift, and .NET tests all read. The checked-in `backendResponseContracts` in its `manifest.json` are explicit data; nothing is inferred from TypeScript handlers (compiler discovery and OpenAPI publication were removed pending contract redesign). The fixture checks therefore do not prove every handler still matches its declared schema. The API tests prove one half of it, that a successful JSON reply holds no undeclared field (below); focused handler and tool integration tests must exercise the rest of that boundary when a contract changes. Closed string unions are one exception: [`finite-set-consistency`](../../../../.no-mistakes/rules/policies/fixture-manifest-unions.yml) compares the listed ones with the type or SQL enum behind each field, so add an entry there with a new closed union.

After editing a response schema, run `pnpm run api-fixtures:generate` to refresh the manifest. Each contract hash is the SHA-256 hex digest of its compact JSON schema with object keys sorted recursively. `pnpm run api-fixtures:check` rejects stale hashes.

## Executable request and query contracts

`api-contracts/v1/request-contracts.json` (workspace `@voucha/api-contracts`) is the checked-in executable request and response bundle. It is a production API contract, not a fixture: runtime request validation and MCP output schemas import it, so it lives outside `api-fixtures` and production code never imports `api-fixtures` (enforced by the dependency-cruiser boundary in `static-code-analysis/production-test-helper-boundary.cjs`). Tests may read it. It is maintained by hand alongside exposed handler contracts. Only `operations` defines request coverage; MCP tools derive output schemas from the same response schemas ([structured tool results](../../../overview/architecture/services/README.md)). Update request bodies, carriers, response components, and affected MCP schemas together. Query schemas describe logical values (bounds, defaults, sentinels, formats, plural aliases) that must match what runtime validation sees, and route tests keep covering normalization, admission order, and invalid input.

Production validates every contracted request through `validateRequestContract` and answers an invalid one with a 422; it has no check that a handler called it. That check cannot prevent anything at runtime, because it could only run after the handler's side effects, so it lives in tests. `backend/test-helpers/api/request-contract-enforcement.mts` wraps every route registered on any test-built app (installed once per project by `vitest.setup.request-contract-enforcement.mts`) and fails the owning test when a contracted, non-exempt route finishes without validating, or validated under another route's `METHOD:path` key. Exemptions (`no-input`, `protocol-parser`, `fixed-status`) live beside it in `request-contract-exemptions.mts`; adding a route without carriers or with a protocol-owned parser needs an entry there.

## Replies hold only declared fields

`backend/test-helpers/api/response-contract-enforcement.mts` checks every 2xx JSON reply that a `createRequest()` agent receives, and `vitest.setup.response-contract-enforcement.mts` fails the running test with the route and field paths when the reply holds a field that no contract for the route declares. It reads both `backendResponseContracts` and the `responses` and `adminResponses` of `request-contracts.json`, and ignores manifest variants that only describe an error status.

- A route with no success contract is not checked. Missing fields and value types are not checked.
- A field is declared when any variant of the route declares it, so this does not prove that one audience receives only its own fields. Assert restricted fields per audience in the route's own tests.
- Where the manifest accepts arbitrary fields and the executable JSON contract describes the object, the JSON contract controls extra fields. Named fields from both contracts still count.
- Named fields use their declared schemas even on open objects. Only keys that no variant names use `additionalProperties`.
- A path such as `.rss_feed_items{*}.name` names a record whose keys are data.
- `response-contract-exemptions.mts`, beside it, lists the few fields that are sent but not yet declared, each with its reason.

### Routes the check cannot see into yet

These `GET` routes have a contract that accepts any top-level field, so the check passes whatever
their replies hold. Each stays open until its reply shape is written down; assert exact keys in the
route's tests meanwhile. All paths are under `/api/v1/`.

- `communities/:id/news`
- `entity-relations/:/:/:/:`, `feeds/posts/:`, `feeds/rss_feed_items/:`, `localization`
- `posts/:id/ancestors`, `posts/:id/descendants`
- `recommended-topics`, `rss-feed-items`, `rss-feed-items/:id`, `rss-feeds/recommended`
- `topics`, `topics/:id`, `topics/compare`, `trending-topics`
