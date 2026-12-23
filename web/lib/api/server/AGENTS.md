# Server API helpers

- GET helpers are React-cached at module boundaries; avoid duplicate caching. Viewer-independent
  config reads may use [`createSharedRead`](../../shared-read.ts) instead of React `cache`.
- Direct backend requests use `serverApi` or `buildWebClientInfoHeaders()`; per-call headers never override web client/platform/release identity.
- Nullable `get*` wrappers: main-route 403s propagate before streaming; optional/degraded panels
  may opt into `nullStatusCodes: [403, 404]` locally.
- Non-null list/search helpers propagate errors unless explicitly wrapped by a route caller. Layouts await critical data before optional panels degrade under explicit status codes.
