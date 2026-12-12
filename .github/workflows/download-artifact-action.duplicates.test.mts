import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { cleanup, run, setup } from './download-artifact-action.helpers.mts'

describe('download-artifact composite action: rerun duplicates', () => {
  afterEach(cleanup)

  it.each([
    ['name', { ARTIFACT_NAME: 'lcov' }, 'out/file.txt'],
    ['pattern', { ARTIFACT_PATTERN: 'lcov*' }, 'out/lcov/file.txt'],
  ] as const)('downloads only the newest of two same-named artifacts by %s', (_mode, env, path) => {
    // Older attempt listed first, so a script that downloads every match hits its 500 first.
    const { root, bin } = setup([
      { id: 16615895813, name: 'lcov', content: 'stale' },
      { id: 16617498409, name: 'lcov', content: 'current' },
    ])
    writeFileSync(join(root, 'zip-16615895813.status'), '500')
    const result = run(root, bin, env)

    expect(result.status).toBe(0)
    expect(readFileSync(join(root, path), 'utf8')).toBe('current')
    expect(readFileSync(join(root, 'zip.count'), 'utf8').trim()).toBe('1')
  })
})
