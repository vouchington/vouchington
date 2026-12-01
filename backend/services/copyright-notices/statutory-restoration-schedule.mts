import { read } from '@data-stores/psql'
import sql, { type SQLStatement } from 'sql-template-strings'
import { createEligibleCopyrightRestoreIntent } from './restoration.mts'
import {
  queryCopyrightSweepIdPage,
  type CopyrightSweepIdPage,
  type CopyrightSweepPageOptions,
} from './sweep-id-pages.mts'

type RestoreCandidate = {
  notice_id: string
  target_id: string
  restriction_id: string
  deadline_id: string
  placement_revision: number
}

type DueRestorationPage = CopyrightSweepIdPage & {
  candidates: Record<string, RestoreCandidate[]>
}

/** Pages the deadlines whose day-ten US-DMCA restoration is due at `now` and not yet materialized. */
export function searchDueStatutoryCopyrightRestorationDeadlineIds(
  options: CopyrightSweepPageOptions & { now: Date },
): Promise<DueRestorationPage> {
  // The page reads deadlines in id order and probes each one for an eligible target, so the
  // LIMIT stops the scan. A DISTINCT or a plain EXISTS lets the planner join every due deadline
  // to its targets and sort the result, and which shape wins flips with table statistics. The
  // scalar subquery with LIMIT 1 stays a per-deadline probe: PostgreSQL drops the LIMIT from
  // EXISTS and flattens it into a semi-join.
  const query = sql`/* searchDueStatutoryCopyrightRestorationDeadlineIds */
    WITH page AS MATERIALIZED (
      SELECT deadline.id
      FROM copyright_notice_deadlines deadline
      WHERE deadline.earliest_restoration_at <= ${options.now}
        AND deadline.resolved_at IS NULL AND deadline.cancelled_at IS NULL
        AND (
          SELECT true
          FROM copyright_notice_submission_assessment_identities assessment`
  appendRestorableTargetJoins(query)
  query.append(sql`
          WHERE assessment.id = deadline.qualifying_counter_notice_assessment_identity_id`)
  appendRestorableTargetPredicates(query)
  query.append(sql`
          LIMIT 1
        )`)
  let candidateRows: Array<{ id: string; candidates: RestoreCandidate[] }> = []
  return queryCopyrightSweepIdPage(
    options,
    'Invalid copyright restoration deadline cursor',
    'searchDueStatutoryCopyrightRestorationDeadlineIds',
    'restorationDeadline',
    query,
    async statement => {
      statement.append(sql`
      )
      SELECT page.id, candidate_set.candidates
      FROM page
      CROSS JOIN LATERAL (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'notice_id', notice.id, 'target_id', target.id,
          'restriction_id', restriction.id, 'deadline_id', deadline.id,
          'placement_revision', target.placement_revision
        )), '[]'::jsonb) AS candidates`)
      appendDueStatutoryRestorationCandidates(statement, options.now)
      statement.append(sql`
          AND deadline.id = page.id
      ) candidate_set
      ORDER BY page.id`)
      // Eligibility gained after this page read waits for the next scheduled sweep;
      // each selected target still takes its locks and revalidates before an intent is created.
      const result = await read<{ id: string; candidates: RestoreCandidate[] }>(statement)
      candidateRows = result.rows
      return result
    },
  ).then(page => ({
    ...page,
    candidates: Object.fromEntries(
      candidateRows.slice(0, page.results.length).map(row => [row.id, row.candidates]),
    ),
  }))
}

/** Materializes one deadline's day-ten US-DMCA restoration intents from durable deadline state.
 * This is the primary statutory dispatcher; queue reconciliation only recovers an already-created
 * intent. */
export async function createDueStatutoryCopyrightRestoreIntentsForDeadline(
  candidates: readonly RestoreCandidate[],
  now: Date,
): Promise<number> {
  const outcomes = await Promise.allSettled(
    candidates.map(row =>
      createEligibleCopyrightRestoreIntent({
        noticeId: row.notice_id,
        targetId: row.target_id,
        restrictionId: row.restriction_id,
        deadlineId: row.deadline_id,
        expectedPlacementRevision: row.placement_revision,
        now,
      }),
    ),
  )
  const failures = outcomes.filter(
    (outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected',
  )
  if (failures.length > 0) {
    throw new AggregateError(
      failures.map(failure => {
        const reason: unknown = failure.reason
        return reason
      }),
      'Failed to materialize one or more due copyright restoration intents',
    )
  }
  return outcomes.filter(outcome => outcome.status === 'fulfilled').length
}

function appendDueStatutoryRestorationCandidates(query: SQLStatement, now: Date): void {
  query.append(sql`
    FROM copyright_notice_deadlines deadline
    JOIN copyright_notices notice ON notice.id = deadline.copyright_notice_id
    JOIN copyright_notice_submission_assessment_identities assessment
      ON assessment.id = deadline.qualifying_counter_notice_assessment_identity_id`)
  appendRestorableTargetJoins(query)
  query.append(sql`
    WHERE deadline.earliest_restoration_at <= ${now}
      AND deadline.resolved_at IS NULL AND deadline.cancelled_at IS NULL`)
  appendRestorableTargetPredicates(query)
}

function appendRestorableTargetJoins(query: SQLStatement): void {
  query.append(sql`
    JOIN copyright_notice_submissions submission
      ON submission.id = assessment.copyright_notice_submission_id
      AND submission.current_assessment_identity_id = assessment.id
      AND submission.current_assessment_is_substantially_compliant
    JOIN copyright_notice_counter_notice_assessment_targets assessment_target
      ON assessment_target.copyright_notice_submission_assessment_identity_id = assessment.id
    JOIN copyright_notice_targets target ON target.id = assessment_target.copyright_notice_target_id
    JOIN copyright_restrictions restriction ON restriction.copyright_notice_target_id = target.id`)
}

function appendRestorableTargetPredicates(query: SQLStatement): void {
  query.append(sql`
      AND restriction.lifted_at IS NULL AND restriction.human_reviewed_at IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM copyright_notice_action_work_items intent
        WHERE intent.copyright_restriction_id = restriction.id
          AND intent.copyright_notice_deadline_id = deadline.id
          AND intent.action = 'restore'
          AND intent.state IN ('pending', 'claimed', 'completed')
      )`)
}
