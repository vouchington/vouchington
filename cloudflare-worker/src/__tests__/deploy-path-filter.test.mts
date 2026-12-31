import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'

import { deploysOnChange } from '../../../.github/test-helpers/path-filter-test-fixtures.mts'

async function bundledRepositoryFiles(entryPoint: string): Promise<string[]> {
  const { metafile } = await build({
    entryPoints: [entryPoint],
    bundle: true,
    conditions: ['worker', 'browser'],
    external: ['node:*', 'cloudflare:workers'],
    format: 'esm',
    logLevel: 'silent',
    metafile: true,
    platform: 'browser',
    write: false,
  })
  return Object.keys(metafile.inputs).filter(path => !path.includes('node_modules/'))
}

describe('deploy path filters', () => {
  // A bundled file that its filter misses would change on main without ever being deployed.
  it.each([
    ['cloudflare-worker', 'cloudflare-worker/src/index.mts'],
    ['storybook', 'cloudflare-worker/src/storybook-pages-auth.mts'],
  ])('deploys %s when any file bundled from %s changes', async (area, entryPoint) => {
    const files = await bundledRepositoryFiles(entryPoint)

    expect(files).toContain(entryPoint)
    expect(files.filter(path => !deploysOnChange(area, path))).toEqual([])
  })
})
