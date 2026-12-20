import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { parsed } from './workflow-cache-pnpm-parsing.mts'

const workflow = readFileSync(
  new URL('../.github/workflows/tests-lambdas.yml', import.meta.url),
  'utf8',
)
const restore = readFileSync(
  new URL('../.github/actions/restore-aws-emulator/action.yml', import.meta.url),
  'utf8',
)
const backend = readFileSync(
  new URL('../.github/actions/setup-backend/action.yml', import.meta.url),
  'utf8',
)

function parseSource(source: string) {
  return parsed(new Map([['source.yml', source]]), 'source.yml')
}

function restoresBeforeVitest(source: string) {
  const steps = parseSource(source).jobs?.['lambdas-tests']?.steps ?? []
  const restoreIndex = steps.findIndex(
    step => step.uses === './.github/actions/restore-aws-emulator',
  )
  const vitestIndex = steps.findIndex(step => /\bvitest\s+run\b/.test(step.run ?? ''))
  return restoreIndex >= 0 && restoreIndex < vitestIndex
}

function emulatorKey(source: string, operation: 'restore' | 'save') {
  const action = parseSource(source)
  const cache = action.runs?.steps?.find(
    step =>
      step.uses?.startsWith(`actions/cache/${operation}@`) &&
      step.with?.path === '.cache/aws-emulator',
  )
  const key = cache?.with?.key
  if (typeof key !== 'string' || !key.trim()) throw new Error(`Missing emulator ${operation} key`)
  return key
}

describe('Lambda AWS emulator cache', () => {
  it('restores the shared binary before running Vitest', () => {
    expect(restoresBeforeVitest(workflow)).toBe(true)
  })

  it.each(['', '      - uses: ./.github/actions/restore-aws-emulator'])(
    'rejects a job with no restore before Vitest (later step: %s)',
    laterStep => {
      const fixture = `jobs:
  lambdas-tests:
    steps:
      - run: pnpm exec vitest run
${laterStep}`
      expect(restoresBeforeVitest(fixture)).toBe(false)
    },
  )

  it('restores the key saved by setup-backend', () => {
    expect(emulatorKey(restore, 'restore')).toBe(emulatorKey(backend, 'save'))
  })

  it('detects a different restore key', () => {
    const drifted = restore.replace(emulatorKey(restore, 'restore'), 'unrelated-key')
    expect(emulatorKey(drifted, 'restore')).not.toBe(emulatorKey(backend, 'save'))
  })
})
