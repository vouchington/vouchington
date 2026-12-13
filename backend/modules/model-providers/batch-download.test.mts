import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BatchDownload } from './batch-download.mts'

async function collect<T>(stream: AsyncIterable<T>) {
  const rows: T[] = []
  for await (const row of stream) rows.push(row)
  return rows
}

describe('batch result download deadlines', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('accepts a progressing download that outlasts the SDK header timeout', async () => {
    using download = new BatchDownload()
    async function* stream() {
      vi.advanceTimersByTime(45_000)
      yield 'first'
      vi.advanceTimersByTime(45_000)
      yield 'last'
    }
    expect(await collect(download.rows(stream()))).toEqual(['first', 'last'])
    expect(download.signal.aborted).toBe(false)
  })

  it('rejects partial results when the SDK ends silently after a stall', async () => {
    using download = new BatchDownload()
    async function* stream() {
      yield 'first'
      vi.advanceTimersByTime(60_000)
    }
    await expect(collect(download.rows(stream()))).rejects.toMatchObject({
      name: 'TimeoutError',
    })
    expect(download.signal.aborted).toBe(true)
  })

  it('keeps the total deadline even when rows continue to arrive', async () => {
    using download = new BatchDownload()
    async function* stream() {
      for (let i = 0; i < 6; i++) {
        vi.advanceTimersByTime(40_000)
        yield i
      }
    }
    await expect(collect(download.rows(stream()))).rejects.toMatchObject({
      name: 'TimeoutError',
    })
  })
})
