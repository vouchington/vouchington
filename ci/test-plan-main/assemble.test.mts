import { describe, expect, it } from 'vitest'

import { assemble, framework, hasUsableBefore } from './assemble.mts'

const sha = 'a'.repeat(40)
const before = 'b'.repeat(40)

describe('test-plan-main assemble', () => {
  it('lists a selected plan as sorted unique repo-relative files', () => {
    const text = JSON.stringify({
      fallback_triggered: false,
      selected_tests: ['./b.test.mts', { test_file: 'a.test.mts' }, 'b.test.mts'],
    })
    expect(framework(text)).toEqual({ fallback: false, files: ['a.test.mts', 'b.test.mts'] })
  })

  it('means every file for a fallback, a missing plan, or unparseable output', () => {
    const every = { fallback: true, files: [] }
    expect(framework(JSON.stringify({ fallback_triggered: true, selected_tests: ['a'] }))).toEqual(
      every,
    )
    expect(framework(undefined)).toEqual(every)
    expect(framework('not json')).toEqual(every)
    expect(framework('{}')).toEqual(every)
  })

  it('treats a missing or all-zero before as a fallback for both frameworks', () => {
    expect(hasUsableBefore('0'.repeat(40))).toBe(false)
    expect(hasUsableBefore('')).toBe(false)
    expect(hasUsableBefore(before)).toBe(true)
    const plan = JSON.stringify({ fallback_triggered: false, selected_tests: ['a'] })
    expect(assemble(sha, '0'.repeat(40), () => plan).frameworks).toEqual({
      vitest: { fallback: true, files: [] },
      playwright: { fallback: true, files: [] },
    })
  })

  it('keeps the documented shape', () => {
    const plan = assemble(sha, before, name =>
      name === 'vitest'
        ? JSON.stringify({ fallback_triggered: false, selected_tests: ['a.test.mts'] })
        : undefined,
    )
    expect(plan).toEqual({
      sha,
      before,
      frameworks: {
        vitest: { fallback: false, files: ['a.test.mts'] },
        playwright: { fallback: true, files: [] },
      },
    })
  })
})
