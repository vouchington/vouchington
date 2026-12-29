import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { portabilityCoverage } from './run-bun-portability.mts'

const lambda = 'lambdas/dev-server.mts'
const worker = 'cloudflare-worker/scripts/wrangler/runtime.mts'
const lines = new Map([
  [lambda, new Set(['4', '5'])],
  [worker, new Set(['3'])],
])

describe('portabilityCoverage', () => {
  it('keeps only the portability entry points and counts absent statements as misses', () => {
    using dir = mkdtempDisposableSync(join(tmpdir(), 'portability-test-'))
    const a = join(dir.path, 'lambda.info')
    const b = join(dir.path, 'worker.info')
    writeFileSync(
      a,
      `SF:${lambda}\nDA:1,0\nDA:4,2\nLF:2\nLH:1\nend_of_record\nSF:ts-shared/helper.mts\nDA:6,1\nend_of_record\n`,
    )
    writeFileSync(b, `SF:${worker}\nDA:3,1\nLF:1\nLH:1\nend_of_record\n`)
    expect(() => portabilityCoverage([a], lines)).toThrow(`Missing Bun coverage for ${worker}`)
    expect(() => portabilityCoverage([a, b], new Map())).toThrow('Missing executable lines')
    expect(portabilityCoverage([a, b], lines)).toBe(
      `SF:${lambda}\nDA:5,0\nDA:4,2\nLF:2\nLH:1\nend_of_record\nSF:${worker}\nDA:3,1\nLF:1\nLH:1\nend_of_record\n`,
    )
  })
})
