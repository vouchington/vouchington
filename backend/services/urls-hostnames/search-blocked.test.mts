import { randomUUID } from 'node:crypto'
import { encodeCursor } from '@modules/pagination'
import { insertTestUrlHostname } from '@voucha/test-helpers'
import { describe, expect, it } from 'vitest'
import { searchBlockedHostnames } from './search.mts'

describe('searchBlockedHostnames', () => {
  it('continues after the last returned blocked hostname, before the lookahead row', async () => {
    const prefix = randomUUID()
    const a = `${prefix}-a.example.com`
    const b = `${prefix}-b.example.com`
    const bId = await insertTestUrlHostname({ hostname: b, is_blocked: true })
    const aId = await insertTestUrlHostname({ hostname: a, is_blocked: true })

    const after = encodeCursor({ name: `${prefix}-0.example.com`, id: randomUUID() })
    const first = await searchBlockedHostnames({ limit: 1, after })
    expect(first.results).toMatchObject([{ id: aId, hostname: a, is_blocked: true }])
    expect(first.page_info.has_next_page).toBe(true)

    const next = await searchBlockedHostnames({ limit: 1, after: first.page_info.end_cursor! })
    expect(next.results).toMatchObject([{ id: bId, hostname: b, is_blocked: true }])
    expect(first.page_info.end_cursor).toBe(encodeCursor({ name: a, id: aId }))
  })
})
