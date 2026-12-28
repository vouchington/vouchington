import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

interface DependencyCruiserConfig {
  options: { doNotFollow: { path: string } }
}

const require = createRequire(import.meta.url)
const webConfig = require('../../web/.dependency-cruiser.cjs') as DependencyCruiserConfig
const lambdasConfig = require('../../lambdas/.dependency-cruiser.cjs') as DependencyCruiserConfig

// dependency-cruiser does not read the imports of a module that `doNotFollow.path` matches, so
// every rule silently skips that file's dependencies. These tests run the configured regex itself:
// a `build/` directory is excluded, and a file that only contains "build" in its name is not.
describe.each([
  {
    name: 'web',
    config: webConfig,
    excluded: [
      'web/build/server.js',
      'web/storybook-static/build/iframe.js',
      'web/storybook-static/sb-manager/globals-runtime.js',
    ],
    followed: [
      'web/storybook/comments/comment-reply-actions.stories.tsx',
      'web/storybook-static-tools/index.ts',
      'web/components/storybook-static/index.ts',
      'web/components/users/user-detail-tab-builders.ts',
      'web/app/admin/valkey/bloom-filter-rebuild-card.tsx',
      'web/next-build-page-data-worker-count.ts',
      'web/with-build-artifacts.ts',
      'ts-shared/user-profile-collections/builders.mts',
    ],
  },
  {
    name: 'lambdas',
    config: lambdasConfig,
    excluded: ['lambdas/image-resize/build/index.mjs', 'build/index.mjs'],
    followed: [
      'lambdas/image-resize/response/builder.mts',
      'lambdas/image-resize/esbuild.config.mts',
    ],
  },
])('$name doNotFollow.path', ({ config, excluded, followed }) => {
  const doNotFollowPath = new RegExp(config.options.doNotFollow.path)

  it.each([...excluded, 'node_modules/yaml/index.js'])('does not follow %s', path => {
    expect(doNotFollowPath.test(path)).toBe(true)
  })

  it.each(followed)('follows %s', path => {
    expect(doNotFollowPath.test(path)).toBe(false)
  })
})
