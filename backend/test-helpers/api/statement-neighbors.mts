import { deleteTestModerationReports } from '../entities/moderation-report-clusters.mts'
import { insertTestSystemModerationReport } from '../entities/moderation-report-status.mts'
import {
  deleteTestModeratorActions,
  insertTestModeratorActions,
} from '../entities/moderator-actions.mts'
import { createTestUsersDirect } from '../entities/users-direct-batches.mts'
import { softDeleteUser } from '../entities/users-lifecycle.mts'

// Register once per persona. The workload ranks actors by action count, including
// future actions. Eleven actors outrank a single approval and the highest-ranked
// actor has no public profile. System user reports exercise ban-evasion hydration.
export async function seedStatementNeighbors() {
  const actors = await createTestUsersDirect(11)
  const occurredAt = new Date('3003-01-01T00:00:00Z')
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
    }
    await softDeleteUser(actors[0]!.id)
    for (const actor of actors.slice(1, 3)) {
      reports.push(await insertTestSystemModerationReport('user', actor.id))
    }
    return cleanup
  } catch (err) {
    await cleanup()
    throw err
  }
}
