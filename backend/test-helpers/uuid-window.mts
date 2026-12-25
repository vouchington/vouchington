import { v7 } from 'uuid'

/**
 * Adjacent randomized UUIDv7 keys isolate cursor pages from concurrent fixtures. Pass `ageMs` when
 * PostgreSQL will generate a child id that must sort after these: its clock can be behind Node's.
 */
export function createTestUuidWindow({ ageMs = 0 }: { ageMs?: number } = {}) {
  const prefix = v7({ msecs: Date.now() - ageMs }).slice(0, -1)
  return {
    firstId: `${prefix}1`,
    secondId: `${prefix}2`,
    thirdId: `${prefix}3`,
  }
}
