import { describe, expect, it } from 'vitest'
import { toStorableBodyText } from './page-content.mts'

describe('toStorableBodyText', () => {
  it.each([
    ['keeps text at the limit', 'abcd', 4, 'abcd'],
    ['cuts text past the limit', 'abcde', 4, 'abcd'],
    ['never splits a two-byte character', 'abc\u00E9', 4, 'abc'],
    ['never splits a four-byte character', 'ab\u{1F600}', 5, 'ab'],
    ['counts the bytes a replaced NUL adds', 'ab\0', 4, 'ab'],
  ])('%s', (_case, text, maxBytes, expected) => {
    expect(toStorableBodyText(text, maxBytes)).toBe(expected)
  })
})
