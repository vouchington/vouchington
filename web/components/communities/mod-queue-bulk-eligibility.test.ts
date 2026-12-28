import { describe, expect, it } from 'vitest'
import type { CommunityModerationReport } from '@/types/api-responses'
import { getModQueueBulkToolbarState } from './mod-queue-bulk-eligibility'
import type { ModQueueSelectionKey } from './mod-queue-state'

function makeReport(overrides: Partial<CommunityModerationReport> = {}): CommunityModerationReport {
  return {
    id: 'report-1',
    created_at: '2026-05-31T00:00:00.000Z',
    reviewed_at: null,
    entity_type: 'post',
    entity_id: 'post-1',
    admin_action_path: '/discussion/reported-post',
    target_label: 'Reported post',
    target_path: '/discussion/reported-post',
    target_pending_community_review: false,
    reason: 'spam',
    note: null,
    status: 'pending',
    report_count: 1,
    resolved_by_id: null,
    target_content: null,
    ...overrides,
  }
}

describe('getModQueueBulkToolbarState', () => {
  it('excludes reported comments from removableCount when canRemoveReportedComments is false', () => {
    const reports = [
      makeReport({ id: 'post-report', entity_type: 'post', entity_id: 'post-2' }),
      makeReport({ id: 'comment-report', entity_type: 'comment', entity_id: 'comment-1' }),
    ]

    expect(
      getModQueueBulkToolbarState(
        { isStaff: false, posts: [], reports },
        new Set<ModQueueSelectionKey>(['report:comment-report']),
        false,
      ),
    ).toEqual({
      authorVisibility: 'none',
      commentsDropPrivateNote: false,
      publishedContentDropsReason: true,
      removableCount: 0,
    })

    expect(
      getModQueueBulkToolbarState(
        { isStaff: false, posts: [], reports },
        new Set<ModQueueSelectionKey>(['report:post-report', 'report:comment-report']),
        false,
      ),
    ).toEqual({
      authorVisibility: 'none',
      commentsDropPrivateNote: false,
      publishedContentDropsReason: true,
      removableCount: 1,
    })

    expect(
      getModQueueBulkToolbarState(
        { isStaff: true, posts: [], reports },
        new Set<ModQueueSelectionKey>(['report:post-report', 'report:comment-report']),
        true,
      ),
    ).toEqual({
      authorVisibility: 'none',
      commentsDropPrivateNote: true,
      publishedContentDropsReason: false,
      removableCount: 2,
    })
  })

  it('counts pending posts and ignores non-actionable or missing entries', () => {
    const reports = [
      makeReport({ id: 'pending', entity_type: 'post' }),
      makeReport({ id: 'dismissed', entity_type: 'post', status: 'dismissed' }),
      makeReport({
        id: 'evasion',
        entity_type: 'post',
        community_ban_evasion: {
          community_id: 'community-1',
          community_slug: 'test-community',
          source_user_id: 'source-user-1',
          source_username: 'banned-user',
          source_display_name: null,
          score: 0.82,
          flagged_at: '2026-05-31T06:30:00.000Z',
        },
      }),
    ]

    expect(
      getModQueueBulkToolbarState(
        { isStaff: false, posts: [{ id: 'pending-post', clearance_status: 'approved' }], reports },
        new Set<ModQueueSelectionKey>([
          'post:pending-post',
          'post:missing-post',
          'report:pending',
          'report:dismissed',
          'report:evasion',
          'report:missing-report',
        ]),
        false,
      ),
    ).toEqual({
      authorVisibility: 'waiting-only',
      commentsDropPrivateNote: false,
      publishedContentDropsReason: true,
      removableCount: 2,
    })
  })
})
