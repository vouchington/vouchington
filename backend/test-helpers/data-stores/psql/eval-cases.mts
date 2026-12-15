import { write } from '@data-stores/psql'

export async function readStoredEvalCase(caseId: string) {
  const { rows } = await write<{ suite: unknown; fixture: unknown }>(
    `/* readStoredEvalCase */
     SELECT to_jsonb(s) AS suite, to_jsonb(e) AS fixture
     FROM eval_cases e JOIN eval_sets s ON s.id = e.eval_set_id WHERE e.id = $1`,
    [caseId],
  )
  return rows[0]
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
