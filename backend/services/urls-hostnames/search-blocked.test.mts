import { randomUUID } from 'node:crypto'
import { encodeCursor } from '@modules/pagination'
import { insertTestUrlHostname } from '@voucha/test-helpers'
import { describe, expect, it } from 'vitest'
import { searchBlockedHostnames } from './search.mts'

describe('searchBlockedHostnames', () => {
  it('continues after the last returned blocked hostname, before the lookahead row', async () => {
    const prefix = randomUUID()
    await insertTestUrlHostname({ hostname: `${prefix}-b.example.com`, is_blocked: true })
    await insertTestUrlHostname({ hostname: `${prefix}-a.example.com`, is_blocked: true })

    const first = await searchBlockedHostnames({ limit: 1 })
    expect(first.results).toHaveLength(1)
    const row = first.results[0]!
    expect(row.is_blocked).toBe(true)
    expect(first.page_info.has_next_page).toBe(true)
    expect(first.page_info.end_cursor).toBe(encodeCursor({ name: row.hostname, id: row.id }))

    const next = await searchBlockedHostnames({ limit: 1, after: first.page_info.end_cursor! })
    expect(next.results).toHaveLength(1)
    expect(next.results[0]!.is_blocked).toBe(true)
    const names = [row.hostname, next.results[0]!.hostname]
    expect(names).toEqual(names.toSorted())
    expect(next.results[0]!.id).not.toBe(row.id)
  })
})
