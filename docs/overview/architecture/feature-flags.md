# Feature Flags

Runtime feature toggles backed by Valkey's `DynamicConfig` system. Flags can be changed without redeployment and reach every backend instance in real time. Web server
rendering can follow later, by up to `SHARED_READ_TTL_MS`, as described under
[Reading Flags](#reading-flags).

## Reading Flags

- **Cookie overrides**: backend and web wrappers share the `@ts-shared/feature-flags` compatibility
  facade for the base64-encoded `ff` cookie. Dependency-free codec, Boolean filtering, encoded-size,
  and safe cookie-part mechanics come from `@vouchington/utils/feature-flags`; Vouchington retains the
  cookie name, runtime codecs/configuration, and known-flag authorization. Only boolean override
  values are accepted, and only known flags can override backend results. Web effective reads apply
  the same rule to the loaded global catalog: a cookie can change only flags present in that
  catalog. When the global read fails, the catalog is empty, parsed cookie overrides stay in
  effect, and every flag the cookie does not set stays off.
- **Global server read**: Server rendering calls the same endpoint with an empty Cookie and a
  scoped `global-feature-flags` request kind. The backend accepts this device bootstrap only after
  origin-secret authentication; the edge removes any public caller's copy of that kind. The empty
  Cookie ensures the response contains global values without a user's `ff` override.
- **Web process cache**: each web server process shares that global read between renders for
  [`SHARED_READ_TTL_MS`](../../../web/lib/shared-read.ts), so a flag change can take that long to
  show on a page load. Cookie overrides are applied per render on top of the shared value. A failed
  read is not kept.
- **Endpoint policy**: feature flags gate frontend visibility. Backend APIs stay mounted so clients
  can maintain stable contracts. The launch switches `moderationTransparency`,
  `moderationQueueClaims` and `reportIntegrityDetection` also gate the server, read through
  `isFeatureFlagEnabled`, which ignores the `ff` cookie: transparency reads return no buckets,
  claim routes answer 404, and new reports enqueue no integrity check.

## Local overrides

Browser-local overrides use the `ff` cookie. Native clients persist device-local overrides and
merge them over the latest server response after a successful fetch. Local overrides do not change
the global Valkey value. The native override surface loads only `GET /api/v1/feature-flags`, so a
Dynamic Config list, detail, history, or write failure cannot block device overrides. Only
administrators and developers see these controls. Effective flag changes update native consumers
and feature-gated navigation immediately. Each native client exposes overrides as a standalone
Engineering entry with no web href; Dynamic Config remains a separate workflow.
