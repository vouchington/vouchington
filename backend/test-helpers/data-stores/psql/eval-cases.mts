import {
  isEveryCaseLeftOutByRuleAction,
  readAdmissionCases,
} from '../../../services/evals/admission-cases.mts'
import sql, { type SQLStatement } from 'sql-template-strings'
import {
  beginTransaction,
  write,
  type OwnedTransaction,
  type QueryExecutor,
  type TransactionQuery,
} from '@data-stores/psql'

export async function withEvalCaseTransaction(run: (query: OwnedTransaction) => Promise<void>) {
  await using query = await beginTransaction()
  await run(query)
}

export async function readStoredEvalCase(caseId: string, query: QueryExecutor = write) {
  const { rows } = await query<{ suite: unknown; fixture: unknown }>(
    `/* readStoredEvalCase */
     SELECT to_jsonb(s) AS suite, to_jsonb(e) AS fixture
     FROM eval_cases e JOIN eval_sets s ON s.id = e.eval_set_id WHERE e.id = $1`,
    [caseId],
  )
  return rows[0]
}

export async function readEvalCaseSourceProjection(source: SQLStatement) {
  const { rows } = await write(
    sql`/* readEvalCaseSourceProjection */ SELECT title, body, context FROM (`
      .append(source)
      .append(sql`) AS source(title, body, visibility, post_id, item_id, community_id, context)`),
  )
  return rows
}

export async function setEvalRssSource(itemId: string, data: Record<string, string>) {
  await write('/* setEvalRssSource */ UPDATE rss_feed_items SET data = $2 WHERE id = $1', [
    itemId,
    JSON.stringify(data),
  ])
}

export async function setEvalCaseCandidates(caseId: string, candidates: unknown[]) {
  await write(
    '/* setEvalCaseCandidates */ UPDATE eval_cases SET candidate_snapshot = $2::jsonb WHERE id = $1',
    [caseId, JSON.stringify(candidates)],
  )
}

export async function readGoldenCases(setId: string) {
  const { rows } = await write<{
    slug: string
    grader_kind: string
    input_snapshot: { body: string; rss_media_type?: string }
    expected_labels: string[]
    priority: string
    candidate_snapshot: { key: string; title: string }[]
  }>(
    `/* readGoldenCases */
    SELECT c.slug, s.grader_kind, e.input_snapshot, e.expected_labels, e.priority, e.candidate_snapshot
    FROM eval_sets s JOIN classifiers c ON c.id = s.classifier_id
    JOIN eval_cases e ON e.eval_set_id = s.id
    WHERE s.id = $1 AND s.community_id IS NULL AND e.source_visibility = 'custom'
    LIMIT 100`,
    [setId],
  )
  return rows
}

export async function removeEvalCaseFixture(id: string) {
  await write('/* removeEvalCaseFixture */ DELETE FROM eval_cases WHERE id = $1', [id])
}

// Put the repair page boundary just above one case so a one-row page selects exactly that case.
export async function positionEvalRepairAbove(query: TransactionQuery, caseId: string) {
  const next = (BigInt(`0x${caseId.replaceAll('-', '')}`) + 1n).toString(16).padStart(32, '0')
  await query(
    `/* positionEvalRepairAbove */ UPDATE eval_case_repair_cursors
    SET cursor_case_id = $1::uuid WHERE is_singleton`,
    [next],
  )
}

export async function ageDeletedEvalCase(query: TransactionQuery, id: string, days: number) {
  await query(
    `/* ageDeletedEvalCase */ UPDATE eval_cases SET source_deleted_at = CURRENT_TIMESTAMP - make_interval(days => $2)
     WHERE id = $1 AND source_visibility <> 'custom'`,
    [id, days],
  )
}

export async function deletePostBeforeEvalCapture(postId: string, query: QueryExecutor = write) {
  const {
    rows: [source],
  } = await query<{ deleted_at: Date }>(
    `/* deleteBeforeEvalCapture */ UPDATE posts SET deleted_at = CURRENT_TIMESTAMP - INTERVAL '91 days'
      WHERE id = $1 RETURNING deleted_at`,
    [postId],
  )
  return source!.deleted_at
}

// Reproduce the commit order when the capture read a live source before deletion,
// but inserted its frozen case after soft deletion committed.
export async function insertLateEvalCase(query: TransactionQuery, setId: string, postId: string) {
  const deletedAt = await deletePostBeforeEvalCapture(postId, query)
  const { rows: captures } = await query<{ id: string }>(
    `/* insertLateEvalCase */
      INSERT INTO eval_cases (id, eval_set_id, source_post_id, input_snapshot, source_visibility,
        expected_labels, priority, is_required)
      SELECT uuidv7(age_offset), $1, $2, '{"title":"Frozen","body":"Original"}', 'private', '{}', 'medium', false
      FROM (VALUES (INTERVAL '-50 years'), (INTERVAL '-49 years'), (INTERVAL '-47 years')) AS ages(age_offset)
      RETURNING id`,
    [setId, postId],
  )
  // Keep the entire test page below the IDs created by concurrent suites.
  await query(`/* positionEvalRepair */ UPDATE eval_case_repair_cursors
    SET cursor_case_id = uuidv7(INTERVAL '-48 years') WHERE is_singleton`)
  const [first, second, newer] = captures.map(row => row.id).toSorted()
  return { id: second!, older: first!, newer: newer!, deletedAt }
}

export async function softDeleteEvalSources(post: string, item: string) {
  const { rows } = await write<{ deleted_at: Date }>(
    `/* softDeleteEvalSources */
     WITH deleted AS (
       UPDATE posts SET deleted_at = CURRENT_TIMESTAMP - INTERVAL '30 days'
       WHERE id = $1 RETURNING deleted_at
     )
     UPDATE rss_feed_items SET deleted_at = deleted.deleted_at FROM deleted
     WHERE id = $2 RETURNING rss_feed_items.deleted_at`,
    [post, item],
  )
  return rows[0]!.deleted_at
}

export async function setEvalSourceDeletedDaysAgo(
  source: { kind: 'post' | 'rss' | 'story'; id: string },
  days: number,
) {
  const statement =
    source.kind === 'post'
      ? '/* deleteEvalPostSource */ UPDATE posts SET deleted_at = CURRENT_TIMESTAMP - make_interval(days => $2) WHERE id = $1'
      : source.kind === 'rss'
        ? '/* deleteEvalRssSource */ UPDATE rss_feed_items SET deleted_at = CURRENT_TIMESTAMP - make_interval(days => $2) WHERE id = $1'
        : '/* deleteEvalStorySource */ UPDATE stories SET deleted_at = CURRENT_TIMESTAMP - make_interval(days => $2) WHERE id = $1'
  await write(statement, [source.id, days])
}

/** What run admission reads for a set: the cases that run, and why none would. */
export async function readEvalAdmission(evalSetId: string) {
  const suite = { evalSetId, pilotCaseId: undefined, maxCases: 10 }
  const rows = await readAdmissionCases(write, suite)
  return {
    ids: rows.map(row => row.id),
    leftOutByRuleAction: await isEveryCaseLeftOutByRuleAction(write, suite),
  }
}
