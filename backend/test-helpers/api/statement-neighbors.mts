import { deleteTestModerationReports } from '../entities/moderation-report-clusters.mts'
import { insertTestSystemModerationReport } from '../entities/moderation-report-status.mts'
import {
  deleteTestModeratorActions,
  insertTestModeratorActions,
} from '../entities/moderator-actions.mts'
import { createTestUsersDirect } from '../entities/users-direct-batches.mts'
import { softDeleteUser } from '../entities/users-lifecycle.mts'

// Eleven actors outrank a single approval, and the busiest of them has no public
// profile. System user reports exercise ban-evasion hydration.
//
// Each actor also has a future-dated approval, which every read without an upper bound counts and
// sorts first, and one report is older than any fixture, so it heads an ascending queue. These
// extreme keys are safe only because CI gives this project its own database and shard.
export async function seedStatementNeighbors() {
  const actors = await createTestUsersDirect(11)
  const occurredAt = new Date()
  const futureAt = new Date('3003-01-01T00:00:00Z')
  const actions: string[] = []
  const reports: string[] = []
  async function cleanup() {
    await deleteTestModeratorActions(actions)
    if (reports.length) await deleteTestModerationReports(reports)
  }
  try {
    for (const [index, actor] of actors.entries()) {
      const rows = await insertTestModeratorActions({
        actorId: actor.id,
        actionTypes: index === 0 ? ['approve', 'approve', 'approve'] : ['approve', 'approve'],
        occurredAt,
        occurredAtSequenceStart: index * 3,
      })
      actions.push(...rows.map(row => row.id))
      const future = await insertTestModeratorActions({
        actorId: actor.id,
        actionTypes: ['approve'],
        occurredAt: futureAt,
        occurredAtSequenceStart: index,
      })
      actions.push(...future.map(row => row.id))
    }
    await softDeleteUser(actors[0]!.id)
    for (const actor of actors.slice(1, 3)) {
      reports.push(await insertTestSystemModerationReport('user', actor.id))
    }
    reports.push(
      await insertTestSystemModerationReport(
        'user',
        actors[3]!.id,
        undefined,
        new Date('2000-01-01T00:00:00Z'),
      ),
    )
    return cleanup
  } catch (err) {
    await cleanup()
    throw err
  }
}
