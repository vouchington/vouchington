import { describe, expect, it } from 'vitest'
import { consumeCappedWalkPage } from './capped-walk-page.mts'

describe('consumeCappedWalkPage', () => {
  it('advances cursor only to the last row consumed when rows are read past batchLimit', () => {
    const rows = [
      { id: 'r0', eligible: false },
      { id: 'r1', eligible: true },
      { id: 'r2', eligible: false },
      { id: 'r3', eligible: true },
      { id: 'r4', eligible: true },
      { id: 'r5', eligible: true },
    ]
    const page = consumeCappedWalkPage(rows, 2, 6)
    expect(page.dispatched.map(r => r.id)).toEqual(['r1', 'r3'])
    expect(page.lastConsumed?.id).toBe('r3')
    expect(page.rawRowsRead).toBe(6)
    expect(page.laneHasMore).toBe(true)
  })

  it('advances cursor to the last visible skipped row when all rows in the page are ineligible', () => {
    const rows = [
      { id: 'r0', eligible: false },
      { id: 'r1', eligible: false },
      { id: 'r2', eligible: false },
    ]
    const page = consumeCappedWalkPage(rows, 2, 2)
    expect(page.dispatched).toEqual([])
    expect(page.lastConsumed?.id).toBe('r1')
    expect(page.rawRowsRead).toBe(2)
    expect(page.laneHasMore).toBe(true)
  })

  it('ends the lane cleanly when all visible rows are consumed and no lookahead row exists', () => {
    const rows = [
      { id: 'r0', eligible: false },
      { id: 'r1', eligible: true },
    ]
    const page = consumeCappedWalkPage(rows, 1, 4)
    expect(page.dispatched.map(r => r.id)).toEqual(['r1'])
    expect(page.lastConsumed?.id).toBe('r1')
    expect(page.rawRowsRead).toBe(2)
    expect(page.laneHasMore).toBe(false)
  })
})
