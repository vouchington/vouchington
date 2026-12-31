import { describe, expect, it, vi } from 'vitest'
import { trackBunSocketOwnership } from './bun-test/socket-history.mts'

describe('Bun socket checkpoint history', () => {
  it('reports drained clients without changing the checkpoint history', async () => {
    const client = {}
    const other = {}
    const history = trackBunSocketOwnership(
      vi
        .fn()
        .mockReturnValueOnce({ active: new Set([client, other]), owned: new Set([client]) })
        .mockReturnValueOnce({ active: new Set([other]), owned: new Set() }),
    )
    history.sample()
    history.checkpoint(2, null)
    const before = history.describe()
    const followUp = await history.followUp(() => ({
      write: { total: 0, idle: 0, nonIdleOrConnecting: 0, waiting: 0 },
    }))
    expect(followUp).toContain('pg +0/-1 other +0/-0')
    expect(followUp).toContain('waiting: 1/0/0/0')
    expect(history.describe()).toBe(before)
  })

  it('preserves evidence if the follow-up fails', async () => {
    const history = trackBunSocketOwnership(() => {
      throw new Error('sample failed')
    })
    await expect(history.followUp(() => null)).resolves.toBe('Bun TCP follow-up unavailable')
  })

  it('keeps only the last sample per test and expires old counts', () => {
    const client = {}
    const handles = { active: new Set([client, {}]), owned: new Set([client]) }
    const read = vi.fn<() => typeof handles | null>().mockReturnValue(handles)
    const history = trackBunSocketOwnership(read)
    history.sample()
    history.checkpoint(99, null)
    for (let index = 0; index < 7; index++) {
      read.mockReturnValueOnce(null)
      history.sample()
      expect(history.sample()).toBe(handles)
      history.checkpoint(2, null)
    }
    read.mockReturnValueOnce(null)
    history.sample()
    history.checkpoint(3, null)
    expect(history.describe()).toContain(`${'2/unknown, '.repeat(7)}3/unknown`)
    expect(history.describe()).not.toContain('99/unknown')
    expect(history.describe()).toContain(`${'1/2 -> '.repeat(7)}unknown`)
    expect(history.describe().split(' -> ')).toHaveLength(8)
    expect(history.describe().split(' | ')).toHaveLength(8)
    expect(read).toHaveBeenCalledTimes(16)
  })

  it('keeps detector pool counts separate from the final handshake sample', () => {
    const client = {}
    const history = trackBunSocketOwnership(() => ({
      active: new Set([client]),
      owned: new Set([client]),
    }))
    history.sample()
    history.checkpoint(5, {
      read: { total: 1, idle: 1, nonIdleOrConnecting: 0, waiting: 0 },
      write: { total: 3, idle: 1, nonIdleOrConnecting: 2, waiting: 1 },
    })
    expect(history.describe()).toContain('oldest first): 1/1')
    expect(history.describe()).toContain('oldest first): 5/2/2/1')
  })

  it('distinguishes replacement at equal counts from late pool ownership and resets on gaps', () => {
    const [pool, other] = [{}, {}] as const
    const [newPool, replacement] = [{}, {}] as const
    const snapshots = [
      { active: new Set([pool, other]), owned: new Set([pool]) },
      { active: new Set([newPool, replacement]), owned: new Set([newPool]) },
      { active: new Set([newPool, replacement]), owned: new Set([replacement]) },
      null,
      { active: new Set([pool, other]), owned: new Set([pool]) },
    ]
    const history = trackBunSocketOwnership(() => snapshots.shift() ?? null)
    while (snapshots.length) {
      history.sample()
      history.checkpoint(2, null)
    }
    const report = history.describe()
    expect(report).toContain('1/2 -> 1/2 -> 1/2 -> unknown -> 1/2')
    expect(report).toMatch(/\d+ms pg \+1\/-1 other \+1\/-1 reclassified \+0\/-0/)
    expect(report).toContain('pg +0/-0 other +0/-0 reclassified +1/-1 | n/a | n/a')
  })
})
