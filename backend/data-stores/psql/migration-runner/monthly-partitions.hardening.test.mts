import { describe, expect, it } from 'vitest'
import { readTestDecisionHistoryPartitions } from '@voucha/test-helpers/partition-monthly-decision-history'
import { listTestMonthlyDropCandidates } from '@voucha/test-helpers/monthly-partition-candidates'

describe('copyright history tables', () => {
  it('keeps copyright history tables unpartitioned and excludes them from monthly retirement', async () => {
    const tables = [
      'copyright_notice_email_correspondence_reviews',
      'copyright_notice_email_intake_reviews',
      'copyright_notice_lifecycle_changes',
      'copyright_notice_submission_assessments',
      'copyright_repeat_infringer_dispositions',
      'copyright_repeat_infringer_reviews',
      'copyright_restriction_administrator_lifts',
      'copyright_territorial_decisions',
      'copyright_territorial_redress_decisions',
    ]
    const rows = await readTestDecisionHistoryPartitions(tables)
    expect(rows).toEqual([])
    const candidates = await listTestMonthlyDropCandidates()
    expect(candidates.filter(candidate => tables.includes(candidate.table))).toEqual([])
  })
})
