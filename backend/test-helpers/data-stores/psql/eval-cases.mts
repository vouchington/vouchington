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

export async function ageDeletedEvalCase(query: TransactionQuery, id: string, days: number) {
  await query(
    `/* ageDeletedEvalCase */ UPDATE eval_cases SET source_deleted_at = CURRENT_TIMESTAMP - make_interval(days => $2)
     WHERE id = $1 AND source_deleted_at IS NOT NULL`,
    [id, days],
  )
}

// Reproduce the commit order when the capture read a live source before deletion,
// but inserted its frozen case after the deletion trigger finished.
export async function insertLateEvalCase(query: TransactionQuery, setId: string, postId: string) {
  const {
    rows: [source],
  } = await query<{ deleted_at: Date }>(
    `/* deleteBeforeEvalCapture */ UPDATE posts SET deleted_at = CURRENT_TIMESTAMP - INTERVAL '91 days'
      WHERE id = $1 RETURNING deleted_at`,
    [postId],
  )
  const {
    rows: [late],
  } = await query<{ id: string; before: string }>(
    `/* insertLateEvalCase */
      INSERT INTO eval_cases (eval_set_id, source_post_id, input_snapshot, source_visibility,
        expected_labels, priority, is_required)
      VALUES ($1, $2, '{"title":"Frozen","body":"Original"}', 'private', '{}', 'medium', false)
      RETURNING id, uuidv7() AS before`,
    [setId, postId],
  )
  return { ...late!, deletedAt: source!.deleted_at }
}
