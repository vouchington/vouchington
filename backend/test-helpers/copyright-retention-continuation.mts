import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { createCopyrightNoticeSchemaFixture } from './data-stores/psql/copyright-notice-schema.mts'
import { createRetentionSignedInForm } from './services/copyright-notices/retention-signed-in-form.mts'
import {
  positionCopyrightOperationalCursor,
  seedCopyrightFormScreeningAttemptPair,
} from './copyright-operational-retention.mts'

const DAY_MS = 86_400_000

/** Two eligible pages with an excluded attempt between their UUIDs. */
export async function createCopyrightRetentionContinuationFixture() {
  const notice = await createCopyrightNoticeSchemaFixture()
  const intake = await createRetentionSignedInForm(notice.actorUserId)
  const priorTerminalAt = new Date()
  const first = await seedCopyrightFormScreeningAttemptPair(intake.id, { priorTerminalAt })
  const outside = await seedCopyrightFormScreeningAttemptPair(intake.id, { priorTerminalAt })
  const second = await seedCopyrightFormScreeningAttemptPair(intake.id, { priorTerminalAt })
  await positionCopyrightOperationalCursor('form_screening_attempts', first.priorId, second.priorId)
  return {
    firstId: first.priorId,
    secondId: second.priorId,
    outsideId: outside.priorId,
    latestId: second.latestId,
    now: new Date(priorTerminalAt.getTime() + 181 * DAY_MS),
    async readOutsideState() {
      const { rows } = await read(sql`/* copyrightRetentionContinuationOutsideState */
        SELECT id, state, failed_at FROM copyright_notice_form_screening_attempts
        WHERE id = ${outside.priorId}`)
      return rows
    },
  }
}

/** An old superseded screening attempt for proving an inactive family performs no cleanup. */
export async function createCopyrightInactiveRetentionFixture() {
  const notice = await createCopyrightNoticeSchemaFixture()
  const intake = await createRetentionSignedInForm(notice.actorUserId)
  const priorTerminalAt = new Date()
  const outside = await seedCopyrightFormScreeningAttemptPair(intake.id, { priorTerminalAt })
  await positionCopyrightOperationalCursor('form_screening_attempts', outside.priorId)
  return {
    outsideId: outside.priorId,
    now: new Date(priorTerminalAt.getTime() + 181 * DAY_MS),
  }
}
