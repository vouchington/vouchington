import { describe, expect, it } from 'vitest'
import { acquireReportPaginationTestLock } from '@voucha/test-helpers/report-pagination-lock'
import {
  createTestUser,
  insertTestPost,
  insertTestModerationReport,
  setPostDeclaredLanguage,
} from '@voucha/test-helpers'
import { listRedactedModerationReports } from '../redaction.mts'
import { listModerationReports } from '../get.mts'
import crypto from 'node:crypto'

describe('comment report previews', () => {
  it('keeps comment language separate from the title and omits the preview from reporter history', async ({
    onTestFinished,
  }) => {
    const lock = await acquireReportPaginationTestLock()
    onTestFinished(() => lock.release())
    const [author, reporter] = await Promise.all([createTestUser(), createTestUser()])
    const suffix = crypto.randomUUID().slice(0, 8)
    const rootPostId = await insertTestPost({
      createdById: author.id,
      slug: `comment-root-${suffix}`,
      title: `Root title ${suffix}`,
      markdown: 'root',
    })
    await setPostDeclaredLanguage(rootPostId, 'ar')
    const commentId = await insertTestPost({
      createdById: author.id,
      slug: `comment-child-${suffix}`,
      title: 'Comment title',
      markdown: `${'🍐'.repeat(500)}hidden tail`,
      postType: 'comment',
      rootId: rootPostId,
      parentId: rootPostId,
    })
    await setPostDeclaredLanguage(commentId, 'fr')
    await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'comment',
      entityId: commentId,
      reason: 'spam',
    })

    const { reports } = await listModerationReports({ limit: 1000, sort: 'created_at_desc' })
    expect(reports.find(report => report.entity_id === commentId)?.target_content).toEqual({
      kind: 'comment',
      preview: {
        declared_language: 'fr',
        lingua_rs_detected_language: null,
        text: '🍐'.repeat(500),
        truncated: true,
      },
      text: `Root title ${suffix}`,
      declared_language: 'ar',
      lingua_rs_detected_language: null,
    })
    const report = reports.find(row => row.entity_id === commentId)
    expect(report?.target_label).toBe(`Root title ${suffix}`)
    expect(report?.reporter_username).toBe(reporter.username)

    const history = await listRedactedModerationReports({ reporterUserId: reporter.id, limit: 10 })
    expect(history.reports.find(row => row.entity_id === commentId)?.target_content).toEqual({
      kind: 'comment',
      text: `Root title ${suffix}`,
      declared_language: 'ar',
      lingua_rs_detected_language: null,
    })
  })
})
