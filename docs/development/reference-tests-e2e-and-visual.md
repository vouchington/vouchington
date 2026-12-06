# E2E and Visual

[Back to Tests and Checks](tests.md#e2e-and-visual)

## Production builds only

Playwright and web-integration tests run against production builds, never dev servers: the Next.js standalone server and the pre-built Cloudflare Worker bundle are the only accepted modes for automation. `next dev` and on-the-fly `wrangler dev` are dev-loop only. Local automation builds default to `NEXT_TEST_BUILD=1` (React Compiler stays on; minification and gzip are skipped); CI sets `NEXT_TEST_BUILD=0`. Set it to 0 locally when reproducing CI's fully optimized build. A compiler-enabled build test can use the local build, but Vitest and Storybook intentionally keep their normal transforms.

In-build TypeScript checking is disabled for every build (`typescript.ignoreBuildErrors`); the dedicated typecheck step gates instead, so direct `pnpm --dir web build` runs bypass it and need `pnpm run typecheck:web`.

Test setup clears Next.js runtime output and Wrangler/Miniflare state before starting servers, because stale `.next` output or persisted worker cache produces false failures such as hydration mismatches and cached stale HTML. `web/.next/cache` is build-performance state and may be preserved.
