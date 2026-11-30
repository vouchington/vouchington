import { randomInt } from 'node:crypto'
import { advisoryLockPool, type PoolClient } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@vouchington/uuid-v7'

const DAY_MS = 24 * 60 * 60 * 1000
const FUTURE_WINDOW_START_MS = Date.UTC(2200, 0, 1)
/** Enough for a 30-day read window plus the day it starts on and the day it ends on. */
export const TEST_FUTURE_WINDOW_DAYS = 36
export const TEST_FUTURE_WINDOW_COUNT = 10

export type TestFutureDateWindow = {
  /** UTC midnight of the first day the caller owns. */
  start: Date
  /** Exclusive end: UTC midnight after the last owned day. */
  end: Date
  release(): Promise<void>
}

/**
 * Reserve a 36-day window in year 2200 that no other test holds, so rollup and growth reads over a
 * date range count only the rows the owner wrote. Reservations are PostgreSQL advisory locks, so
 * they exclude other forks and shards on the same database; a window that already holds a post
 * (left by a crashed run) is skipped. The caller cleans the rows it wrote before releasing.
 */
export async function acquireTestFutureDateWindow(): Promise<TestFutureDateWindow> {
  const client = await advisoryLockPool.connect()
  try {
    const first = randomInt(TEST_FUTURE_WINDOW_COUNT)
    for (let attempt = 0; attempt < TEST_FUTURE_WINDOW_COUNT; attempt++) {
      const index = (first + attempt) % TEST_FUTURE_WINDOW_COUNT
      if (!(await tryAcquire(client, index))) continue
      if (await windowHasNoPosts(client, index)) return createWindow(client, index)
      await unlock(client, index)
    }
    throw new Error(`No free future date window in ${TEST_FUTURE_WINDOW_COUNT} windows`)
  } catch (err) {
    client.release(toError(err))
    throw err
  }
}

function getWindowBounds(index: number): { start: Date; end: Date } {
  const startMs = FUTURE_WINDOW_START_MS + index * TEST_FUTURE_WINDOW_DAYS * DAY_MS
  return { start: new Date(startMs), end: new Date(startMs + TEST_FUTURE_WINDOW_DAYS * DAY_MS) }
}

async function tryAcquire(client: PoolClient, index: number): Promise<boolean> {
  const { rows } = await client.query<{ acquired: boolean }>(
    '/* acquireTestFutureDateWindow */ SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired',
    [lockName(index)],
  )
  return rows[0]?.acquired ?? false
}

async function windowHasNoPosts(client: PoolClient, index: number): Promise<boolean> {
  const { start, end } = getWindowBounds(index)
  const { rows } = await client.query<{ empty: boolean }>(
    '/* acquireTestFutureDateWindow:empty */ SELECT NOT EXISTS (SELECT 1 FROM posts WHERE id >= $1 AND id < $2) AS empty',
    [getMinUuidv7ForDate(start), getMinUuidv7ForDate(end)],
  )
  return rows[0]?.empty ?? false
}

function createWindow(client: PoolClient, index: number): TestFutureDateWindow {
  let releasePromise: Promise<void> | undefined
  return {
    ...getWindowBounds(index),
    release(): Promise<void> {
      releasePromise ??= releaseWindow(client, index)
      return releasePromise
    },
  }
}

async function releaseWindow(client: PoolClient, index: number): Promise<void> {
  try {
    await unlock(client, index)
    client.release()
  } catch (err) {
    client.release(toError(err))
    throw err
  }
}

async function unlock(client: PoolClient, index: number): Promise<void> {
  const { rows } = await client.query<{ unlocked: boolean }>(
    '/* releaseTestFutureDateWindow */ SELECT pg_advisory_unlock(hashtextextended($1, 0)) AS unlocked',
    [lockName(index)],
  )
  if (!rows[0]?.unlocked) throw new Error('PostgreSQL did not release the future date window')
}

function lockName(index: number): string {
  return `future-date-test-window-${index}`
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}
