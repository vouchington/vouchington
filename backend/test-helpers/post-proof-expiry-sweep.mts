import { write } from '@data-stores/psql'
import { createTestUser } from './entities/users.mts'
import { insertTestPost } from './entities/posts.mts'
import { insertTestModerationReport } from './entities/moderation-reports.mts'

/** Unique, narrow deadline window for a sweep which otherwise reads all due reports. */
export async function createPostProofExpirySweepFixture() {
  const [author, reporter, actor] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser({ administrator: true }),
  ])
  const deadline = new Date(Date.now() - 60_000 - Math.floor(Math.random() * 86_400_000))
  const before = new Date(deadline.getTime() - 1).toISOString()
  const after = new Date(deadline.getTime() + 1).toISOString()
  const items: { postId: string; reportId: string }[] = []
  for (let index = 0; index < 3; index++) {
    const postId = await insertTestPost({
      createdById: author.id,
      slug: `proof-sweep-${crypto.randomUUID()}`,
      postType: 'discussion',
      title: 'Proof expiry sweep',
      markdown: 'Review evidence',
      clearanceStatus: 'approved',
    })
    const reportId = await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: postId,
      reason: 'proof',
    })
    await write(
      '/* setSweepDeadline */ UPDATE moderation_reports SET proof_deadline_at = $2 WHERE id = $1',
      [reportId, deadline],
    )
    items.push({ postId, reportId })
  }
  items.sort((a, b) => a.reportId.localeCompare(b.reportId))
  const { rows: holds } = await write<{ id: string }>(
    "/* holdSweepPost */ INSERT INTO post_proof_legal_holds (post_id, placed_by_id, case_reference) VALUES ($1, $2, 'test case') RETURNING id",
    [items[0]!.postId, actor.id],
  )
  return {
    items,
    before,
    evaluatedAt: after,
    cleanup: async () => {
      await write('/* removeSweepHold */ DELETE FROM post_proof_legal_holds WHERE id = $1', [
        holds[0]!.id,
      ])
      await write(
        '/* clearSweepDeadlines */ UPDATE moderation_reports SET proof_deadline_at = NULL WHERE id = ANY($1::uuid[]) AND reviewed_at IS NULL',
        [items.map(item => item.reportId)],
      )
    },
  }
}
