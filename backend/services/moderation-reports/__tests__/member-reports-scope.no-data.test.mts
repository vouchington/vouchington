import { describe, expect, it } from 'vitest'
import { buildListModerationReportsQuery } from '../list-query-sql.mts'
import { redactModerationReportRows } from '../redaction-rows.mts'
import { parseReportCursor, reportCursorScope } from '../cursor.mts'
import { buildReportPageInfo } from '../pagination.mts'
import type { PendingModerationReport } from '../pending-moderation-report.mts'

const OWNER_ID = '01950000-0000-7000-8000-000000000001'
const OTHER_USER_ID = '01950000-0000-7000-8000-000000000002'

function makeRow(overrides: Partial<PendingModerationReport> = {}): PendingModerationReport {
  return {
    id: '01950000-0000-7000-8000-000000000101',
    case_id: '01950000-0000-7000-8000-000000000201',
    created_at: new Date('2026-06-01T12:00:00.000Z'),
    cursor_created_at: '2026-06-01T12:00:00.000000Z',
    reviewed_at: new Date('2026-06-02T12:00:00.000Z'),
    reporter_user_id: OWNER_ID,
    reporter_username: 'reporter',
    reporter_display_name: null,
    reporter_is_deleted: false,
    entity_type: 'post',
    entity_id: '01950000-0000-7000-8000-000000000301',
    target_label: 'Reported community post',
    target_content: {
      kind: 'post',
      text: 'Reported community post',
      declared_language: null,
      lingua_rs_detected_language: null,
    },
    target_path: null,
    admin_action_path: '/discussion/reported-community-post',
    target_user_id: OTHER_USER_ID,
    target_available: true,
    reason: 'spam',
    note: 'spam note',
    status: 'reviewed',
    resolved_by_id: OTHER_USER_ID,
    resolver_username: 'mod',
    resolver_display_name: null,
    resolver_is_deleted: false,
    report_count: 1,
    cursor_report_count: 1,
    cursor_severity_rank: 0,
    is_system_generated: false,
    automatic_judgement_enabled: false,
    target_is_restricted: false,
    judgement: null,
    post_moderation_context: null,
    ...overrides,
  }
}

describe('member moderation reports scoping, status=all, and unpublished community post labels', () => {
  it('scopes list queries to reporter_user_id and supports status=all without pending/resolution predicates', () => {
    const query = buildListModerationReportsQuery({
      limit: 50,
      status: 'all',
      sort: 'created_at_desc',
      excludeSystemGenerated: true,
      reporterUserId: OWNER_ID,
      allowUnpublishedCommunityPosts: true,
    })

    const whereClause = query.text.slice(query.text.lastIndexOf('WHERE '))
    expect(whereClause).toContain('r.reporter_user_id = $')
    expect(query.values).toContain(OWNER_ID)
    expect(whereClause).not.toContain('r.reviewed_at IS NULL')
    expect(whereClause).not.toContain('r.resolution_action =')
  })

  it('drops reports from other reporters during defense-in-depth redaction while preserving resolved outcomes', () => {
    const redacted = redactModerationReportRows(
      [
        makeRow({
          id: '01950000-0000-7000-8000-000000000101',
          status: 'pending',
          reviewed_at: null,
        }),
        makeRow({
          id: '01950000-0000-7000-8000-000000000102',
          status: 'reviewed',
          target_label: 'Unpublished community post',
          target_path: null,
        }),
        makeRow({
          id: '01950000-0000-7000-8000-000000000103',
          reporter_user_id: OTHER_USER_ID,
          status: 'dismissed',
        }),
      ],
      {
        reporterUserId: OWNER_ID,
        downgradePostModerationContext: ctx => ctx,
      },
    )

    expect(redacted.map(row => row.id)).toEqual([
      '01950000-0000-7000-8000-000000000101',
      '01950000-0000-7000-8000-000000000102',
    ])
    expect(redacted.map(row => row.status)).toEqual(['pending', 'reviewed'])
    expect(redacted[1]!.target_label).toBe('Unpublished community post')
    expect(redacted[1]!.target_path).toBeNull()
  })

  it('allows approved-then-unpublished public community post titles in member target_is_restricted SQL while hiding dead target_path', () => {
    const query = buildListModerationReportsQuery({
      limit: 25,
      status: 'reviewed',
      sort: 'created_at_desc',
      excludeSystemGenerated: true,
      reporterUserId: OWNER_ID,
      allowUnpublishedCommunityPosts: true,
    })

    const restrictedSql = query.text.slice(
      query.text.indexOf('AS automatic_judgement_enabled,'),
      query.text.indexOf('AS target_is_restricted'),
    )
    expect(restrictedSql).toContain(
      'cpr_vis.approved_at IS NOT NULL AND cpr_vis.rejected_at IS NULL',
    )
    expect(restrictedSql).not.toContain('cpr_vis.unpublished_at IS NULL')
    expect(restrictedSql).toContain("c.visibility = 'private'")

    const targetPathSql = query.text.slice(
      query.text.indexOf('AS target_content,'),
      query.text.indexOf('AS target_path,'),
    )
    expect(targetPathSql).toContain('cpr_vis.unpublished_at IS NULL')
  })

  it('round-trips status=all in flat report cursors', () => {
    const pageInfo = buildReportPageInfo(
      [{ id: '01950000-0000-7000-8000-000000000101' }],
      true,
      false,
      {
        sort: 'created_at_desc',
        status: 'all',
        scope: reportCursorScope('member', OWNER_ID),
      },
    )
    expect(parseReportCursor(pageInfo.end_cursor!)).toMatchObject({
      cluster: false,
      status: 'all',
      sort: 'created_at_desc',
    })
  })
})
