import { v7 } from 'uuid'

/**
 * Adjacent randomized UUIDv7 keys isolate cursor pages from concurrent fixtures.
 *
 * Pass `msecs` when a row the database creates later must sort after these ids: without it, `v7()`
 * keeps the latest time it has seen, which an earlier test's fake clock can leave in the future.
 */
export function createTestUuidWindow(msecs?: number) {
  const prefix = v7(msecs === undefined ? undefined : { msecs }).slice(0, -1)
  return {
    firstId: `${prefix}1`,
    secondId: `${prefix}2`,
    thirdId: `${prefix}3`,
  }
}
