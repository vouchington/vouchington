// The import rules need the uncommitted generated modules to exist.
require('./generate-error-page-messages.mts')
require('./generate-route-selectors.mts')

/**
 * dependency-cruiser configuration for web/
 *
 * Enforces the path-based part of the web-api-no-direct-request-clients guardrail.
 * web/lib/api/ and its first-layer API test helpers are the owner boundaries for the raw request singletons;
 * all other web files must import route-specific helpers from @/lib/api/client
 * or @/lib/api/server instead of @/lib/api/client/instance or
 * @/lib/api/server/instance.
 *
 * The named-binding part (importing clientApi/serverApi by name) is still
 * enforced by the static analysis AST rule web-api-no-direct-request-clients.
 *
 * @/ aliases resolve to web/ via web/tsconfig.dependency-cruiser.json, which
 * extends web/tsconfig.json and adds the baseUrl dependency-cruiser needs.
 *
 * Web source must stay acyclic so route and component dependencies remain
 * easy to reason about.
 *
 * `no-circular` and `not-to-unresolvable` are copied into `forbidden`.
 * dependency-cruiser merges `extends` by reading `.forbidden` only, and those
 * presets export a bare rule, so extending them adds nothing.
 */

const path = require('node:path')

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    ...require('../static-code-analysis/production-test-helper-boundary.cjs'),
    {
      name: 'not-to-unresolvable',
      comment: 'web imports must resolve to source files or installed packages.',
      severity: 'error',
      from: {},
      to: {
        couldNotResolve: true,
      },
    },
    {
      name: 'no-circular',
      comment:
        'web source should stay acyclic so route and component dependencies remain easy to reason about.',
      severity: 'error',
      from: {},
      to: {
        circular: true,
      },
    },
    {
      name: 'web-api-no-direct-request-clients',
      comment:
        'web/lib/api/ and web/test-helpers/lib/api/ own the raw request singletons. ' +
        'Files outside those boundaries ' +
        'may not import ' +
        '@/lib/api/client/instance or @/lib/api/server/instance. ' +
        'Import route-specific helpers from @/lib/api/client or @/lib/api/server instead.',
      severity: 'error',
      from: {
        path: '^web/',
        // Intentional owner boundaries, not temporary exemptions. Endpoint modules and their
        // first-layer API test helpers are the only modules allowed to compose raw clients.
        pathNot: ['^web/lib/api/', '^web/test-helpers/lib/api/'],
      },
      to: {
        // @/lib/api/client/instance → web/lib/api/client/instance.*
        // @/lib/api/server/instance → web/lib/api/server/instance.*
        path: '^web/lib/api/(client|server)/instance',
      },
    },
    {
      // Structural guard for the invariant documented at the top of
      // ts-shared/deploy-environment/index.mts: ENVIRONMENT is never available client-side (it is
      // not a NEXT_PUBLIC_-prefixed var), and Next's DefinePlugin inlines every
      // process.env.NODE_ENV in bundled code (client, server, and edge) to the literal
      // 'production'. Importing this accessor from web/** would silently and permanently resolve
      // to 'production'/deployed regardless of the real deploy target. web/** must use a local,
      // ENVIRONMENT-only check instead (see web/lib/utils/image-origin.ts and
      // web/lib/runtime-public-config-server.ts's isDeployedByEnvironment()).
      name: 'web-no-deploy-environment-import',
      comment:
        'web/** may not import @ts-shared/deploy-environment. Its NODE_ENV fallback is unsafe in ' +
        'bundled/Next.js web code — use a local, ENVIRONMENT-only check instead (see ' +
        'web/lib/utils/image-origin.ts).',
      severity: 'error',
      from: {
        path: '^web/',
      },
      to: {
        path: '^ts-shared/deploy-environment(/|$)',
      },
    },
  ],

  options: {
    tsConfig: {
      fileName: path.join(__dirname, 'tsconfig.dependency-cruiser.json'),
    },
    tsPreCompilationDeps: true,
    // A matched module's outgoing imports are never read or checked. `build/` matches that
    // directory segment only: a substring match also skips `*-builders.ts` and `*-rebuild-*.tsx`.
    doNotFollow: {
      path: ['node_modules', String.raw`\.next`, '(?:^|/)build/', '^web/storybook-static/'].join(
        '|',
      ),
    },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      mainFields: ['browser', 'module', 'main', 'types', 'typings'],
    },
    moduleSystems: ['es6', 'cjs'],
  },
}
