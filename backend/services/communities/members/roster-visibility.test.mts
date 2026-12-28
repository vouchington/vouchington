import { describe, expect, it } from 'vitest'
import type { SQLStatement } from 'sql-template-strings'
import { appendMemberRosterVisibilityFilter } from './roster-visibility.mts'

function createStatementBuffer() {
  let text = ''
  const statement = {
    get text() {
      return text
    },
    append(chunk: SQLStatement | string) {
      text += typeof chunk === 'string' ? chunk : chunk.text
      return statement
    },
  }
  return statement as unknown as SQLStatement
}

describe('appendMemberRosterVisibilityFilter', () => {
  it.each(['all', 'moderators'] as const)(
    'leaves the query unchanged when roster is %s',
    roster => {
      const query = createStatementBuffer()

      appendMemberRosterVisibilityFilter(query, roster, null)

      expect(query.text).toBe('')
    },
  )

  it('appends the owner/moderator or privacy filter when roster is privacy', () => {
    const query = createStatementBuffer()

    appendMemberRosterVisibilityFilter(query, 'privacy', null)

    expect(query.text).toContain("cm.role IN ('owner', 'moderator') OR ")
  })

  it('throws on an unexpected roster value', () => {
    const query = createStatementBuffer()

    expect(() => appendMemberRosterVisibilityFilter(query, 'unknown' as never, null)).toThrow(
      'Unexpected member roster unknown',
    )
  })
})
