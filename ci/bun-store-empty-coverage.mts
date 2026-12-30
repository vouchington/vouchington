import { appendFileSync, readFileSync } from 'node:fs'
import { coverageConfigForScope } from '../test-helpers/vitest-config/coverage-config.mts'
import { withV8Report } from './filter-bun-coverage.mts'

// The full store trial has no Vitest shard to report unimported files. Carry
// over only explicit zero-line records. Missing executable files must still fail.
const report = 'coverage/lcov.info'
if (!readFileSync(report, 'utf8').includes('\nDA:'))
  throw new Error('Expected measured backend coverage')

const empty = await withV8Report(
  ['backend/**/*.{mts,ts,tsx}'],
  file =>
    readFileSync(file, 'utf8')
      .split('end_of_record')
      .filter(
        record =>
          record.includes('\nLF:0\n') &&
          record.includes('\nFNF:0\n') &&
          record.includes('\nBRF:0\n') &&
          !record.includes('\nDA:'),
      ),
  [...(coverageConfigForScope(undefined).exclude ?? []), 'backend/scripts/**'],
)
if (empty.length) appendFileSync(report, `${empty.join('end_of_record')}end_of_record\n`)
