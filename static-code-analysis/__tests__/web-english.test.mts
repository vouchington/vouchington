import { describe, expect, it } from 'vitest'
import { checkEnglish } from '../web-english.mts'

const hit = { file: 'web/app/page.tsx', text: 'Sign in', range: { start: { line: 9 } } }
const row = 'web/app/page.tsx Sign in\n'

describe('web English baseline', () => {
  it('ignores line moves and JSX whitespace while retaining duplicate occurrences', () => {
    expect(checkEnglish([hit, { ...hit, text: ' Sign\n in ' }], row + row)).toEqual([])
    expect(checkEnglish([hit, hit], row)).toEqual(['web/app/page.tsx:10 Translate Sign in'])
    expect(checkEnglish([hit], row + row)).toEqual([expect.stringContaining('Remove stale row')])
  })

  it('rejects replacement copy even when the number of hits is unchanged', () => {
    expect(checkEnglish([{ ...hit, text: 'Join' }], row)).toEqual([
      'web/app/page.tsx:10 Translate Join',
      expect.stringContaining('Remove stale row'),
    ])
  })
})
