import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'

import { deploysOnChange } from '../../.github/test-helpers/path-filter-test-fixtures.mts'

describe('deploy path filter', () => {
  // A bundled file that the filter misses would change on main without ever being deployed.
  it('deploys the image-resize Lambda when any bundled file changes', async () => {
    const entryPoint = 'lambdas/image-resize/index.mts'
    const { metafile } = await build({
      entryPoints: [entryPoint],
      bundle: true,
      external: ['sharp', '@aws-sdk/*'],
      format: 'esm',
      logLevel: 'silent',
      metafile: true,
      platform: 'node',
      write: false,
    })
    const files = Object.keys(metafile.inputs).filter(path => !path.includes('node_modules/'))

    expect(files).toContain(entryPoint)
    expect(files.filter(path => !deploysOnChange('lambdas', path))).toEqual([])
  })
})
