import { mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { coverageSources, filterBunCoverage } from './filter-bun-coverage.mts'

describe('Bun coverage records', () => {
  it('matches only SF fields and leaves unmapped Bun records intact', () => {
    using dir = mkdtempDisposableSync(join(tmpdir(), 'bun-coverage-'))
    const file = join(dir.path, 'lcov.info')
    const bun = 'TN:SF:other.mts\nSF:src/a b.mts\nDA:1,1\nDA:2,0\nLF:2\nLH:1\nend_of_record\n'
    const unmapped = 'SF:other.mts\nDA:3,1\nend_of_record\n'
    const noSource = 'TN:SF:other.mts\nDA:4,1\nend_of_record\n'
    const vitest = 'SF:src/a b.mts\nDA:1,0\nBRF:0\nend_of_record\n'
    writeFileSync(file, bun + unmapped + noSource + vitest)

    const { bunOnly, vitestLines } = coverageSources([file])
    expect(bunOnly).toEqual(new Set(['other.mts']))
    expect(vitestLines).toEqual(new Map([['src/a b.mts', new Set(['1'])]]))
    filterBunCoverage([file], vitestLines)
    const filtered = 'TN:SF:other.mts\nSF:src/a b.mts\nDA:1,1\nLF:1\nLH:1\nend_of_record\n'
    expect(readFileSync(file, 'utf8')).toBe(filtered + unmapped + noSource + vitest)
  })
})
