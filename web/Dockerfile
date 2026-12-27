# syntax=ghcr.io/vouchington/dependency-dockerfile:1-labs@sha256:ad43eec41369d9ef94412c0d1eb3203d12218d01da225afc92a3aeba3a0e7796

# Stage 1: Build
FROM ghcr.io/vouchington/dependency-node:26-slim@sha256:36793bcbb160a6a16cede1e62b93f84e26b78a972a8a4c0b879c1c12f22761ec AS builder

# Install web dependencies first (separate layer for caching)
WORKDIR /app

# Install pnpm with npm so the build does not depend on what the base Node image
# bundles. CI follows the same pnpm major.
ARG PNPM_VERSION=12
RUN npm install -g pnpm@${PNPM_VERSION}

# Skip git hooks (husky) in Docker where .git is absent.
ENV HUSKY=0

# Copy dependency metadata before source so source-only changes reuse the
# filtered install/rebuild layer.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --parents web/package.json backend/types/package.json ts-shared/*/package.json ./
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store,sharing=locked \
    pnpm install --frozen-lockfile --ignore-scripts --filter 'web...' && \
    pnpm rebuild --pending --filter 'web...'

# Deferred third-party lifecycle scripts only need installed dependencies and
# package manifests, so the install/rebuild layer remains reusable across web
# and shared-workspace source changes.

# Copy workspace packages: resolved via tsconfig paths (../backend/types, ../ts-shared/*).
# The shared membership catalog and validator are build-generation inputs;
# next.config regenerates the web JSON snapshot before bundling.
# Source must exist at the resolved path for Next.js
# webpack to bundle them correctly.
COPY backend/types/ /app/backend/types/
COPY ts-shared/ /app/ts-shared/
# Next build still resolves the Vitest-only JSON catalog import; live SSR uses the backend.
COPY localization/ /app/localization/

COPY web/ /app/web/

ARG NEXT_PUBLIC_GIT_COMMIT
ARG NEXT_PUBLIC_ASSET_PREFIX
ARG STRIP_TEST_IDS
ARG SENTRY_RELEASE
ARG SENTRY_SOURCE_MAP_UPLOAD=0
ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_PUBLIC_GIT_COMMIT=$NEXT_PUBLIC_GIT_COMMIT
ENV NEXT_PUBLIC_ASSET_PREFIX=$NEXT_PUBLIC_ASSET_PREFIX
ENV STRIP_TEST_IDS=$STRIP_TEST_IDS
ENV SENTRY_RELEASE=$SENTRY_RELEASE
ENV SENTRY_SOURCE_MAP_UPLOAD=$SENTRY_SOURCE_MAP_UPLOAD
# Docker builds are out of scope for the CI FS-cache gate (only the four
# build-web-targets composite-action callers default it off); this keeps the
# web-next-cache mount above load-bearing rather than silently going unused.
ENV WEB_BUILD_FS_CACHE_ENABLED=true

RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    --mount=type=cache,id=web-next-cache,target=/app/web/.next/cache,sharing=locked \
    --mount=type=secret,id=SENTRY_AUTH_TOKEN,required=false \
    set -eu; \
    if [ "$SENTRY_SOURCE_MAP_UPLOAD" = "1" ]; then \
      test -s /run/secrets/SENTRY_AUTH_TOKEN; \
      SENTRY_AUTH_TOKEN="$(cat /run/secrets/SENTRY_AUTH_TOKEN)"; \
      export SENTRY_AUTH_TOKEN; \
    fi; \
    NODE_ENV=production pnpm --dir web exec next build

# Delete build-time source maps from the standalone runtime output. Saves ~0.65 MiB.
RUN find /app/web/.next/standalone /app/web/.next/static -type f -name '*.map' -delete 2>/dev/null || true

# Trivy discovers npm packages by their node_modules paths. Keep only the manifests
# traced by Next before compilation drops those paths, outside /app so the server
# cannot resolve them as dependencies.
WORKDIR /app/web/.next/standalone
RUN mkdir /npm-inventory && \
    find . -type f -path '*/node_modules/*/package.json' -exec cp --parents -t /npm-inventory {} +

# Match the Bun version used to compile the backend executables.
# The pulled runtime image does not inherit these layers; runtime-base snapshots
# the cleaned filesystem below.
# apk upgrade here rather than in every consumer means the upgrade runs once.
FROM ghcr.io/vouchington/dependency-bun:1.5.0-alpine@sha256:7e147893b5d516a55e86dddb9e2613c9ff255533f43d88ae870f5fc86e897645 AS base-alpine
# Bump this after a security advisory so the cached package layer is rebuilt.
ARG ALPINE_SECURITY_REFRESH=2026-12-21
RUN echo "Refreshing Alpine security packages: ${ALPINE_SECURITY_REFRESH}" && \
    apk update && apk upgrade --no-cache && rm -rf /var/cache/apk/*

# A rm in a child of the Bun image only whiteouts files. The upstream layer
# would still be pulled. Assemble the cleaned root at /out and copy that tree
# onto scratch so bunx and local docs are absent
# from the runtime image. Copying `/` is rejected by Hadolint
# DL3067; `/out` keeps the same merged filesystem without proc, sys, or dev.
# scratch drops image config, so restore the upstream Bun PATH, including its
# existing node-to-bun alias, and the exec entrypoint.
FROM base-alpine AS runtime-root
RUN rm -rf /usr/local/bin/bunx \
           /usr/local/share/doc /usr/local/share/man \
           /usr/share/doc /usr/share/man /usr/share/info && \
    mkdir /out && \
    cp -a /bin /etc /home /lib /media /mnt /opt /root /run /sbin /srv /tmp /usr /var /out/

FROM scratch AS runtime-base
COPY --from=runtime-root /out /
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/local/bun-node-fallback-bin
ENV BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
ENTRYPOINT ["docker-entrypoint.sh"]

# Compile the Next.js server into one ahead-of-time Bun executable (#8988). Next.js loads each
# page's server bundle with require() at request time, so every .next/server bundle is an entry,
# and --compile-in-place keeps the module paths the bundles use: compile at the runtime's
# /app/web path, on the runtime's Alpine (musl) Bun. Afterwards only the manifests Next.js reads
# from disk stay; the traced node_modules and the page bundles are inside the executable.
FROM base-alpine AS aot-builder
WORKDIR /app
COPY --from=builder /app/web/.next/standalone ./
WORKDIR /app/web
# The entry list is ~3,000 paths in one bun build call; splitting it would build several programs.
# hadolint ignore=SC2046
RUN bun build --compile --aot --compile-in-place server.js \
      $(find .next/server -name '*.js' -type f) --outfile server && \
    rm -rf /app/node_modules /app/web/node_modules && \
    find .next/server -name '*.js' -type f ! -name '*manifest*' -delete

# Stage 2: Production runtime
FROM runtime-base AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Bun reads this for its thread pool size. Small and fixed for a fractional-CPU Fargate task.
ENV UV_THREADPOOL_SIZE=4

RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs

COPY --link --from=builder /npm-inventory /usr/share/web-sbom
COPY --link --from=builder /app/web/public ./web/public
# The AOT stage keeps the monorepo standalone layout the executable was compiled against.
COPY --link --from=aot-builder --chown=1001:1001 /app ./
COPY --link --from=builder --chown=1001:1001 /app/web/.next/static ./web/.next/static

WORKDIR /app/web

USER 1001

EXPOSE 3000

ENV PORT=3000
# Longer than the load balancer's 60 s idle timeout, so the balancer closes idle connections first.
# Shutdown stays short because drain-connections-on-server-close.ts closes them.
ENV KEEP_ALIVE_TIMEOUT=65000
# ENV HOSTNAME is a build-time default. Fargate awsvpc injects HOSTNAME=<ENI DNS name>
# at runtime, overriding this ENV. The CMD below re-asserts HOSTNAME=:: via env(1) so the
# server binds all interfaces. IPv6-only ECS tasks (#7987) have no IPv4 address on the task
# ENI, so a '0.0.0.0' (IPv4-wildcard) bind would leave the ALB's IPv6 target group unable to
# reach this server at all while the loopback container health check stayed green — '::'
# with the default net.ipv6.bindv6only=0 accepts both IPv6 and IPv4-mapped connections, so
# the loopback health check below and dual-stack ALB targets keep working too.
# See vouchington-infra/opentofu/ecs-web.tf for the health check definition.
ENV HOSTNAME=::

# A partially compiled server can return an empty 200 (#8988). Require the marker from app/healthz/page.tsx.
HEALTHCHECK --interval=30s --timeout=3s --start-period=40s --retries=3 \
    CMD ["bun", "-e", "fetch('http://localhost:3000/healthz',{redirect:'error'}).then(async r=>process.exit(r.status===200&&(await r.text()).includes('<span>ok</span>')?0:1)).catch(()=>process.exit(1))"]

CMD ["env", "HOSTNAME=::", "./server"]
