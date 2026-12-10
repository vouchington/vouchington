import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { createRetentionMinimalCase } from './services/copyright-notices/retention-minimal-case.mts'
import { positionCopyrightOperationalCursor } from './copyright-operational-retention.mts'
import { seedUnusedCopyrightGuestCapability } from './copyright-operational-guest-capabilities.mts'

const DAY_MS = 86_400_000

/** Two eligible pages with an excluded capability between their UUIDs. */
export async function createCopyrightRetentionContinuationFixture() {
  const { noticeId } = await createRetentionMinimalCase()
  const [firstId, outsideId, secondId] = [
    await seedUnusedCopyrightGuestCapability(noticeId),
    await seedUnusedCopyrightGuestCapability(noticeId),
    await seedUnusedCopyrightGuestCapability(noticeId),
  ]
  await positionCopyrightOperationalCursor('guest_capabilities', firstId, secondId)
  return {
    firstId,
    secondId,
    outsideId,
    now: new Date(Date.now() + 181 * DAY_MS),
    async readOutsideState() {
      const { rows } = await read(sql`/* copyrightRetentionContinuationOutsideState */
        SELECT id, expires_at FROM copyright_notice_guest_capabilities
        WHERE id = ${outsideId}`)
      return rows
    },
  }
}

export async function createCopyrightInactiveRetentionFixture() {
  const { noticeId } = await createRetentionMinimalCase()
  const outsideId = await seedUnusedCopyrightGuestCapability(noticeId)
  await positionCopyrightOperationalCursor('guest_capabilities', outsideId)
  return { outsideId, now: new Date(Date.now() + 181 * DAY_MS) }
}
