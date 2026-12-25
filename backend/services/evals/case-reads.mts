import { write, type QueryExecutor } from '@data-stores/psql'
import assert from 'http-assert'
import { authorizeEvalSet, type EvalActor } from './authorization.mts'
import { EVAL_CASE_SKIP_REASON_SQL, type EvalCaseSkipReason } from './case-eligibility.mts'
import { getEvalConfig } from './config.mts'
import { evalPage, evalPageSize } from './pagination.mts'
import type { PlannedCase } from './run-types.mts'
import type { FrozenCandidateSnapshot } from './freeze-candidates.mts'

type Snapshot = { title: string; body: string }
type EvalCase = PlannedCase & {
  input_snapshot: Snapshot & {
    rss_media_type?: string
    moderation_texts?: string[]
    rss_feed_title?: string
    published_at?: string
  }
  grader_kind?: string
  candidate_snapshot: FrozenCandidateSnapshot
  expected_labels: string[]
  source_visibility: 'public' | 'restricted' | 'private' | 'custom'
}

// This projection is also the export boundary. Check live deletion on the primary in case
// admission overlapped the delete transaction and missed its UPDATE of existing cases.
export async function listEvalCases(
  actor: EvalActor,
  evalSetId: string,
  options: { before?: string; limit?: number } = {},
) {
  const { community_id } = await authorizeEvalSet(actor, evalSetId)
  const limit = evalPageSize(options.limit)
  const { rows } = await write<
    EvalCase & {
      source_deleted_at: Date | null
      pilot_available: boolean
      skip_reason: EvalCaseSkipReason | null
    }
  >(
    `/* listEvalCases */
     SELECT c.id, c.priority, c.is_required AS required, c.expected_labels, c.source_visibility,
       ($4::uuid IS NULL OR (SELECT count(*) FROM (
         SELECT 1 FROM eval_quota_charges q WHERE q.community_id=$4 AND q.eval_case_id=c.id
         LIMIT $5::integer
       ) used) < $5::integer) AS pilot_available,
       ${EVAL_CASE_SKIP_REASON_SQL} AS skip_reason,
       COALESCE(c.source_deleted_at, LEAST(p.deleted_at, item.deleted_at, story.deleted_at)) AS source_deleted_at,
       CASE WHEN COALESCE(c.source_deleted_at, LEAST(p.deleted_at, item.deleted_at, story.deleted_at)) IS NULL
         THEN c.input_snapshot
         ELSE jsonb_build_object('title', '[source deleted]', 'body', '[source deleted]')
       END AS input_snapshot,
       CASE WHEN COALESCE(c.source_deleted_at, LEAST(p.deleted_at, item.deleted_at, story.deleted_at)) IS NULL
         THEN c.candidate_snapshot ELSE '[]'::jsonb END AS candidate_snapshot
     FROM eval_cases c
     LEFT JOIN posts p ON p.id = c.source_post_id
     LEFT JOIN rss_feed_items item ON item.id = c.source_rss_feed_item_id
     LEFT JOIN stories story ON story.id=c.source_story_id
     WHERE c.eval_set_id = $1 AND c.archived_at IS NULL AND c.id < $2
     ORDER BY c.id DESC LIMIT $3`,
    [
      evalSetId,
      options.before ?? 'ffffffff-ffff-ffff-ffff-ffffffffffff',
      limit + 1,
      community_id,
      getEvalConfig().pilotsPerCase,
    ],
  )
  return evalPage(rows, limit)
}

type CaseRow = { id: string; snapshot: Omit<EvalCase, 'id'> | null }

async function readCasePages(
  evalSetId: string,
  caseIds: readonly string[],
  keySource: 'platform' | 'byo',
  purpose: 'run' | 'settlement',
  query: QueryExecutor = write,
) {
  const ids = [...new Set(caseIds)].toSorted()
  const cases: CaseRow[] = []
  // A queued suite can outlive a reduction in the admission limit. Advance by
  // requested keys so a missing or ineligible page cannot hide later cases.
  const { maxCases } = getEvalConfig()
  for (let start = 0; start < ids.length; start += maxCases) {
    const page = ids.slice(start, start + maxCases)
    const { globalEnabled, moderatorEnabled } = getEvalConfig()
    // oxlint-disable-next-line no-await-in-loop -- keep one bounded page in flight
    const { rows } = await query<CaseRow>( // no-mistakes-disable-line query-reached-per-item: one query per requested key page bounded by evals.max_cases (hard max 1000)
      `/* readEvalCasePage */
       SELECT e.id, CASE WHEN $7::boolean THEN NULL ELSE jsonb_build_object(
         'grader_kind', s.grader_kind, 'input_snapshot', e.input_snapshot,
         'candidate_snapshot', e.candidate_snapshot, 'expected_labels', e.expected_labels,
         'priority', e.priority, 'required', e.is_required, 'source_visibility', e.source_visibility
       ) END AS snapshot
       FROM eval_cases e JOIN eval_sets s ON s.id = e.eval_set_id
       LEFT JOIN posts p ON p.id = e.source_post_id
       LEFT JOIN rss_feed_items item ON item.id = e.source_rss_feed_item_id
       LEFT JOIN stories story ON story.id=e.source_story_id
       WHERE e.eval_set_id = $1 AND e.id = ANY($2::uuid[]) AND e.id >= $3
         AND ($4 = 'platform' OR e.source_visibility IN ('public', 'custom'))
         AND ($7::boolean OR COALESCE(e.source_deleted_at, LEAST(p.deleted_at, item.deleted_at, story.deleted_at), 'infinity'::timestamptz)
              > CURRENT_TIMESTAMP - INTERVAL '90 days')
         AND ($7::boolean OR CASE WHEN s.community_id IS NULL THEN $5::boolean ELSE $6::boolean END)
       ORDER BY e.id LIMIT $8`,
      [
        evalSetId,
        page,
        page[0],
        keySource,
        globalEnabled,
        moderatorEnabled,
        purpose === 'settlement',
        page.length,
      ],
    )
    cases.push(...rows)
  }
  return cases
}

// Settlement must retain billed attempts during a rollout pause. Never load inputs here.
export async function getEvalCaseIdsForSettlement(
  evalSetId: string,
  caseIds: readonly string[],
  keySource: 'platform' | 'byo',
) {
  const rows = await readCasePages(evalSetId, caseIds, keySource, 'settlement')
  return rows.map(({ id }) => ({ id }))
}

/** Trusted runner only. Never use this projection for a display or export. */
export async function getEvalCasesForRun(
  evalSetId: string,
  caseIds: readonly string[],
  keySource: 'platform' | 'byo',
  query: QueryExecutor = write,
) {
  const rows = await readCasePages(evalSetId, caseIds, keySource, 'run', query)
  return rows.map(({ id, snapshot }) => {
    assert(snapshot, 403, 'Case unavailable for this run')
    return { id, ...snapshot }
  })
}

export async function getEvalCaseForRun(
  evalSetId: string,
  caseId: string,
  keySource: 'platform' | 'byo',
) {
  const rows = await getEvalCasesForRun(evalSetId, [caseId], keySource)
  assert(rows[0], 403, 'Case unavailable for this run')
  return rows[0]
}
