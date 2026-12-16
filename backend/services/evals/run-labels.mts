import { write, type QueryExecutor } from '@data-stores/psql'
import assert from 'http-assert'

// Repeated attempts and competing arms share a single admission answer.
export async function withRunLabels<
  T extends { eval_case_id: string; expected_label_count: number },
>(runId: string, observations: T[], { query = write }: { query?: QueryExecutor } = {}) {
  const counts = new Map(observations.map(row => [row.eval_case_id, row.expected_label_count]))
  const total = Array.from(counts.values()).reduce((sum, count) => sum + count, 0)
  const answers = new Map<string, string[]>()
  if (total) {
    const { rows } = await query<{ eval_case_id: string; expected_label: string }>(
      `/* evalRunLabels */
       SELECT eval_case_id, expected_label FROM eval_run_case_labels
       WHERE eval_run_id = $1 AND eval_case_id = ANY($2::uuid[])
       ORDER BY eval_case_id, position LIMIT $3`,
      [runId, Array.from(counts.keys()), total],
    )
    assert(rows.length === total, 404, 'Eval answers unavailable')
    for (const row of rows) {
      const labels = answers.get(row.eval_case_id) ?? []
      labels.push(row.expected_label)
      answers.set(row.eval_case_id, labels)
    }
  }
  return observations.map(row => ({ ...row, expected_labels: answers.get(row.eval_case_id) ?? [] }))
}
