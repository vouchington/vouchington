import { describe, expect, it } from 'vitest'

import { parseFreshTimings } from './shard-timings.mts'

const now = new Date('2026-11-29T12:00:00Z')

describe('parseFreshTimings', () => {
  const fresh = (generatedAt: string) =>
    JSON.stringify({ generatedAt, seconds: { 'playwright/tests/a.spec.mts': 3 } })

  it('returns the seconds of a recent file', () => {
    expect(parseFreshTimings(fresh('2026-11-28T12:00:00Z'), now)).toEqual({
      'playwright/tests/a.spec.mts': 3,
    })
  })

  it.each([
    ['missing', undefined],
    ['not JSON', '{'],
    ['not an object', '[]'],
    ['no seconds', JSON.stringify({ generatedAt: '2026-11-28T12:00:00Z' })],
    ['stale', fresh('2026-11-01T12:00:00Z')],
    ['no timestamp date', fresh('yesterday')],
    ['empty', JSON.stringify({ generatedAt: '2026-11-28T12:00:00Z', seconds: {} })],
    [
      'negative seconds',
      JSON.stringify({ generatedAt: '2026-11-28T12:00:00Z', seconds: { 'a.spec.mts': -1 } }),
    ],
    [
      'string seconds',
      JSON.stringify({ generatedAt: '2026-11-28T12:00:00Z', seconds: { 'a.spec.mts': '3' } }),
    ],
  ])('rejects %s timings so callers fall back', (_name, text) => {
    expect(parseFreshTimings(text, now)).toBeUndefined()
  })
})
