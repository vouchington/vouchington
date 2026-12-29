# Image Resize Lambda

Source entrypoint: [lambdas/image-resize/README.md](../../../../../lambdas/image-resize/README.md)

AWS Lambda that resizes and proxies images. CloudFront calls it through a Lambda Function URL;
there is no API Gateway.

```
Client → CloudFront → Lambda Function URL → Lambda → (cache|origin) S3 → Lambda → CloudFront → Client
```

## Development

- `pnpm --filter @lambdas/image-resize run build` then `pnpm run test:smoke:image-lambda-package` — unzip
  the deployment package outside the repository and render an OG card through its bundled handler.
  Source tests resolve every runtime file from `node_modules`; only this check catches a file the zip
  omits. CI runs it on `linux-arm64`, where the packaged `sharp` binary loads; elsewhere it links the
  host's `sharp` binary.

## Runtime Configuration

`CACHE_VERSION` in `config.mts` must be bumped whenever resizing behavior changes.

Source and rendered artifacts are streamed through private `os.tmpdir()` files. The handler returns
a buffered `APIGatewayProxyResult`, the shape a Function URL accepts in buffered mode, so it still
requires one final bounded read and base64 encoding at the response boundary; the raw-image cap accounts for base64 and proxy-envelope
expansion so the serialized response stays within Lambda's 6 MiB synchronous limit. Removing that
last copy requires the Function URL `RESPONSE_STREAM` deployment change in `vouchington-infra`.

## Source images

Every uploaded image uses this exact placement-bound form. Placement and image IDs must be canonical
lowercase UUIDs; revision is a canonical decimal integer from zero through 2147483647.
Generic `/images/<key>`, nested raw keys, and query-key fallback are rejected. The Lambda validates the
route binding and resolves the placement's private content-addressed `s3_key`
(`<sha256 hex>-<image_storage_objects.id>`) from the media delivery registry table before reading
from S3 and writing renders to the cache bucket. Registry publication is required in every edge
enforcement mode, including `off`; missing registry configuration returns `500` (`no-store`) and
missing records return `404` (`no-store`). Public URLs and API responses never expose the
content hash. CloudFront authorization and its placement-state registry remain infrastructure-owned;
the Lambda route alone does not provide withholding.

## OG cards

- Under `enforce`, each signed placement tuple gets a strongly consistent registry read on a cache miss; the `/og/*` edge check protects warm cache hits. A registry error or missing registry configuration drops every dependency and returns `Cache-Control: no-store`, because the CloudFront policy has a default TTL. Cards without dependencies make no registry read and remain cacheable. Under `off` or `report`, dependencies are unknown, avatars are omitted, and the card remains cacheable.
- Bypasses the cache contract below entirely: OG responses are never written to the cache bucket and are re-rendered on every invocation. The `/og/<base64url>` path is already content-addressed, so CloudFront's own edge cache (not this Lambda's S3 render cache) is what makes repeat requests cheap. `CACHE_VERSION` does not apply to this route — instead, bump `OG_RENDERER_VERSION` in `web/lib/seo/og-image-url.ts` whenever the renderer output changes, which mints new `/og/` paths and lets old immutable-cached PNGs age out untouched.

## Cache Contract

- A render depends only on width, quality and format. `w` and `q` snap down to the values configured in `index.mts` (or up to the smallest one), so each source image has a small fixed number of stored renders. The Lambda ignores every other parameter. Adding one multiplies that number.
- CloudFront's cache keys are defined in `vouchington-infra` `opentofu/cloudfront-images.tf`: the `images` cache policy (`image_resize_query_strings`, plus `Accept` for format negotiation) covers `/images` and `/sideload`, and the `og` cache policy covers `/og`. Params outside a route's cache policy do not bust its edge cache. All three share one origin-request policy, so the Lambda can receive params that are not in the `/og` cache key; the `/og` handler reads only `sig`. Gzip/brotli are off so `Accept-Encoding` is not in the cache key.

## Sentry Error Monitoring

- Initialization: `index.mts` first imports `sentry-init.mts`, which calls `initSentry()` at module
  load. There is no `awslambda-auto` preload and no `wrapHandler`. esbuild bundles
  `@sentry/aws-serverless` into `index.mjs` and the zip installs only `sharp`, so a
  `NODE_OPTIONS="--import @sentry/aws-serverless/awslambda-auto"` preload would not resolve.
